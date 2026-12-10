package archmage.bridge;

import mage.interfaces.MageClient;
import mage.interfaces.callback.ClientCallback;
import mage.interfaces.callback.ClientCallbackMethod;
import mage.interfaces.callback.ClientCallbackType;
import mage.utils.MageVersion;
import mage.view.AbilityPickerView;
import mage.view.GameClientMessage;
import mage.view.GameView;
import org.apache.log4j.Logger;

import java.util.EnumMap;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Receives server callbacks through the unmodified mage-common session and forwards them to the UI.
 * <p>
 * Ordering and reconnect rules are ported 1:1 from the former Swing client (CallbackClientImpl):
 * outdated UPDATE messages are dropped, game events for games the UI has not opened are dropped (this is the only
 * place they are filtered), and the first game data of each game is kept for the reconnect fix
 * ({@link #resendFirstGameData}) until the UI closes the game.
 */
public final class BridgeClient implements MageClient {

    private static final Logger LOGGER = Logger.getLogger(BridgeClient.class);
    private static final MageVersion VERSION = new MageVersion(BridgeClient.class);

    private final EventHub hub;
    private final Map<ClientCallbackType, Integer> lastMessages = new EnumMap<>(ClientCallbackType.class);
    private final Map<UUID, GameClientMessage> firstGameData = new HashMap<>();
    /** games with an open game screen (the Swing client's MageFrame.getGame(id) != null) */
    private final Set<UUID> openGames = ConcurrentHashMap.newKeySet();
    /** the START_GAME message that opened each game screen */
    private final Map<UUID, Integer> startMessageIds = new HashMap<>();
    /** open game screens that were sent game data with players (GamePanel.isMissGameData() is false) */
    private final Set<UUID> gamesWithData = new HashSet<>();
    private final Set<UUID> openDrafts = ConcurrentHashMap.newKeySet();
    /** told of connections and of the server's lobby change notifications */
    private volatile Feeds feeds;

    public BridgeClient(EventHub hub) {
        this.hub = hub;
    }

    /** The live data the UI watches: it learns here when the session connects and what the server says changed. */
    public void setFeeds(Feeds feeds) {
        this.feeds = feeds;
    }

    @Override
    public MageVersion getVersion() {
        return VERSION;
    }

    @Override
    public void connected(String message) {
        Feeds current = feeds;
        if (current != null) {
            current.connected();
        }
        hub.emit("connected", Map.of("message", message));
    }

    @Override
    public void disconnected(boolean askToReconnect, boolean keepMySessionActive) {
        Feeds current = feeds;
        if (current != null) {
            current.disconnected();
        }
        hub.emit("disconnected", Map.of("askToReconnect", askToReconnect, "keepMySessionActive", keepMySessionActive));
    }

    @Override
    public void showMessage(String message) {
        hub.emit("message", Map.of("title", "Message", "message", message));
    }

    @Override
    public void showError(String message) {
        hub.emit("message", Map.of("title", "Error", "message", message));
    }

    @Override
    public synchronized void onNewConnection() {
        // must clean temp data for each new connection
        lastMessages.clear();
        firstGameData.clear();
    }

    @Override
    public synchronized void onCallback(ClientCallback callback) {
        callback.decompressData();
        UUID objectId = callback.getObjectId();
        ClientCallbackMethod method = callback.getMethod();

        if (method == ClientCallbackMethod.ARCHMAGE_FEED_CHANGED) {
            // lobby data changed on the server (only sent after Feeds asked for it): the feed reads it again
            Feeds current = feeds;
            if (current != null && callback.getData() instanceof String) {
                current.changed((String) callback.getData());
            }
            return;
        }

        if (callback.getData() instanceof GameClientMessage) {
            firstGameData.putIfAbsent(objectId, (GameClientMessage) callback.getData());
        }

        if (isOutdated(callback)) {
            LOGGER.warn(String.format("ignore un-synced message %d - %s - %s, possible reason: slow connection/performance",
                    callback.getMessageId(), method.getType(), method));
            return;
        }

        switch (method) {
            case START_GAME: {
                // reconnect fix (CallbackClientImpl part 2 of 2): START_GAME can arrive after the first game data.
                // The UI joins the game first, then calls resendFirstGameData and asks the server to resend
                // (sendPlayerUUID).
                openGameScreen(objectId);
                startMessageIds.put(objectId, callback.getMessageId());
                forward(callback);
                return;
            }
            case WATCHGAME:
            case REPLAY_GAME:
                openGameScreen(objectId);
                forward(callback);
                return;
            case START_DRAFT:
                openDrafts.add(objectId);
                forward(callback);
                return;
            case DRAFT_OVER:
                openDrafts.remove(objectId);
                forward(callback);
                return;
            case DRAFT_INIT:
            case DRAFT_PICK:
            case DRAFT_UPDATE:
                if (openDrafts.contains(objectId)) {
                    forward(callback);
                }
                return;
            default:
                break;
        }

        if (isGameScreenEvent(method)) {
            if (!openGames.contains(objectId)) {
                return; // no game screen for it, same as the Swing client
            }
            if (method != ClientCallbackMethod.GAME_INFORM_PERSONAL && hasPlayers(callback.getData())) {
                gamesWithData.add(objectId); // the screen keeps this data (GAME_INFORM_PERSONAL's is ignored)
            }
        }
        forward(callback);
    }

    /** UI closed a game screen (game, watch or replay): its events are dropped again and its first data is let go. */
    public synchronized void closeGame(UUID gameId) {
        openGames.remove(gameId);
        firstGameData.remove(gameId);
        startMessageIds.remove(gameId);
        gamesWithData.remove(gameId);
    }

    /**
     * Reconnect fix, called once the UI has joined a started game (where the old client checked isMissGameData after
     * showGame's joinGame returned): when the game screen has no game data yet, the first game data that arrived
     * (CallbackClientImpl.firstGameData) is sent to it as GAME_INIT under the START_GAME message id
     * (gamePanel.init(messageId, firstGameView, true)). True only then (both conditions, as in
     * CallbackClientImpl:126-133), so the UI then asks the server to resend the pending request (sendPlayerUUID).
     */
    public synchronized boolean resendFirstGameData(UUID gameId) {
        GameClientMessage first = firstGameData.get(gameId);
        if (first == null) {
            return false;
        }
        if (!openGames.contains(gameId) || gamesWithData.contains(gameId)) {
            return false;
        }
        GameView view = first.getGameView();
        if (hasPlayers(view)) {
            gamesWithData.add(gameId);
        }
        hub.emit("callback", callbackEnvelope(ClientCallbackMethod.GAME_INIT.name(),
                startMessageIds.getOrDefault(gameId, 0), gameId, view));
        return true;
    }

    private void openGameScreen(UUID gameId) {
        // a new game screen each time (MageFrame.showGame), with no game data yet
        openGames.add(gameId);
        gamesWithData.remove(gameId);
    }

    /** the game data a game screen keeps (a GameView, or the one in a GameClientMessage) has players */
    private static boolean hasPlayers(Object data) {
        GameView view = data instanceof GameClientMessage ? ((GameClientMessage) data).getGameView()
                : data instanceof AbilityPickerView ? ((AbilityPickerView) data).getGameView()
                : data instanceof GameView ? (GameView) data : null;
        return view != null && view.getPlayers() != null && !view.getPlayers().isEmpty();
    }

    /** UI closed a draft screen. */
    public void closeDraft(UUID draftId) {
        openDrafts.remove(draftId);
    }

    private boolean isOutdated(ClientCallback callback) {
        ClientCallbackType type = callback.getMethod().getType();
        if (type == ClientCallbackType.CLIENT_SIDE_EVENT) {
            return false;
        }
        int lastAnyMessageId = lastMessages.values().stream().mapToInt(x -> x).max().orElse(0);
        if (lastAnyMessageId > callback.getMessageId() && type.mustIgnoreOnOutdated()) {
            return true;
        }
        if (!type.canComeInAnyOrder()) {
            lastMessages.put(type, callback.getMessageId());
        }
        return false;
    }

    private static boolean isGameScreenEvent(ClientCallbackMethod method) {
        String name = method.name();
        return (name.startsWith("GAME_") && method != ClientCallbackMethod.GAME_ERROR)
                || method == ClientCallbackMethod.REPLAY_INIT
                || method == ClientCallbackMethod.REPLAY_UPDATE
                || method == ClientCallbackMethod.REPLAY_DONE;
    }

    private void forward(ClientCallback callback) {
        hub.emit("callback",
                callbackEnvelope(callback.getMethod().name(), callback.getMessageId(), callback.getObjectId(), callback.getData()));
    }

    private static Map<String, Object> callbackEnvelope(String method, int messageId, UUID objectId, Object data) {
        Map<String, Object> event = new LinkedHashMap<>();
        event.put("method", method);
        event.put("messageId", messageId);
        event.put("objectId", objectId);
        event.put("data", data);
        return event;
    }
}
