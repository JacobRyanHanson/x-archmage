package mage.server.game;

import mage.constants.TableState;
import mage.game.Table;
import mage.server.ArchmageFeeds;
import mage.server.managers.ManagerFactory;
import mage.view.MatchView;
import mage.view.RoomUsersView;
import mage.view.RoundView;
import mage.view.TableView;
import mage.view.TournamentGameView;
import mage.view.TournamentPlayerView;
import mage.view.TournamentView;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.ObjectOutputStream;
import java.io.Serializable;
import java.io.UncheckedIOException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * Archmage: after each lobby rebuild, finds what changed since the last one and tells the clients that watch the
 * lobby (ArchmageFeeds), one notification per topic that changed. The views are compared in their serialized form,
 * as the clients receive them. Only used on the lobby update thread.
 * <p>
 * Clocks are not changes: a running game's duration and a disconnected player's seconds away in a tournament view
 * change every second, so a tournament is compared without them.
 */
final class LobbyNotifier {

    /** a player's state's disconnection timer, which counts on by itself */
    private static final Pattern DISCONNECTED_FOR = Pattern.compile("\\(discon\\. \\d+ secs\\)");

    private final ArchmageFeeds feeds;
    private final UUID roomId;

    /** the open tables, in order, and each one's view, as last compared; null when nobody watched */
    private List<UUID> tableOrder;
    private Map<UUID, byte[]> tableKeys = new HashMap<>();
    private byte[] finishedKey;
    private byte[] usersKey;
    private Map<UUID, byte[]> tournamentKeys = new HashMap<>();

    LobbyNotifier(ArchmageFeeds feeds, UUID roomId) {
        this.feeds = feeds;
        this.roomId = roomId;
    }

    /**
     * @param tables     the open tables, when rebuilt
     * @param finished   the finished matches, when rebuilt
     * @param users      the users list, when rebuilt
     * @param roomTables all the room's tables (their tournaments are compared)
     */
    void update(List<TableView> tables, List<MatchView> finished, List<RoomUsersView> users,
                Collection<Table> roomTables, ManagerFactory managerFactory) {
        if (!feeds.isWatched()) {
            forget();
            return;
        }
        if (tables != null) {
            compareTables(tables);
        }
        if (finished != null) {
            byte[] key = bytes(new ArrayList<>(finished));
            if (!Arrays.equals(key, finishedKey)) {
                finishedKey = key;
                feeds.changed(ArchmageFeeds.finished(roomId));
            }
        }
        if (users != null) {
            byte[] key = bytes(new ArrayList<>(users));
            if (!Arrays.equals(key, usersKey)) {
                usersKey = key;
                feeds.changed(ArchmageFeeds.users(roomId));
            }
        }
        compareTournaments(roomTables, managerFactory, tables != null);
    }

    /** nobody watches: the next watcher's first comparisons report everything as changed (harmless) */
    private void forget() {
        tableOrder = null;
        tableKeys = new HashMap<>();
        finishedKey = null;
        usersKey = null;
        tournamentKeys = new HashMap<>();
    }

    private void compareTables(List<TableView> tables) {
        List<UUID> order = new ArrayList<>();
        Map<UUID, byte[]> keys = new HashMap<>();
        boolean listChanged = false;
        for (TableView view : tables) {
            byte[] key = bytes(view);
            order.add(view.getTableId());
            keys.put(view.getTableId(), key);
            if (!Arrays.equals(key, tableKeys.get(view.getTableId()))) {
                listChanged = true;
                feeds.changed(ArchmageFeeds.table(roomId, view.getTableId()));
            }
        }
        for (UUID gone : tableKeys.keySet()) {
            if (!keys.containsKey(gone)) {
                // finished or removed: its view is the finished one, or none
                listChanged = true;
                feeds.changed(ArchmageFeeds.table(roomId, gone));
            }
        }
        if (listChanged || !order.equals(tableOrder)) {
            feeds.changed(ArchmageFeeds.tables(roomId));
        }
        tableOrder = order;
        tableKeys = keys;
    }

    /**
     * Running tournaments are compared after every rebuild (the users list's rebuild sets their players'
     * disconnection info); finished ones, while their table is still listed, only when the tables were rebuilt.
     */
    private void compareTournaments(Collection<Table> roomTables, ManagerFactory managerFactory, boolean tablesRebuilt) {
        Map<UUID, byte[]> keys = new HashMap<>();
        for (Table table : roomTables) {
            if (!table.isTournament() || table.getTournament() == null) {
                continue;
            }
            UUID tournamentId = table.getTournament().getId();
            byte[] last = tournamentKeys.get(tournamentId);
            if (table.getState() == TableState.FINISHED && !tablesRebuilt) {
                if (last != null) {
                    keys.put(tournamentId, last);
                }
                continue;
            }
            TournamentView view = managerFactory.tournamentManager().getTournamentView(tournamentId);
            if (view == null) {
                continue; // not started: the client keeps what it has
            }
            byte[] key = bytes(tournamentKey(view));
            keys.put(tournamentId, key);
            if (!Arrays.equals(key, last)) {
                feeds.changed(ArchmageFeeds.tournament(tournamentId));
            }
        }
        tournamentKeys = keys;
    }

    /** the tournament view without its clocks (the server time, running durations, seconds away) */
    static ArrayList<Serializable> tournamentKey(TournamentView view) {
        ArrayList<Serializable> key = new ArrayList<>();
        key.add(view.getTournamentName());
        key.add(view.getTournamentType());
        key.add(view.getTournamentState());
        key.add(view.getStartTime());
        key.add(view.getEndTime());
        key.add(view.getStepStartTime());
        key.add(view.getConstructionTime());
        key.add(view.isWatchingAllowed());
        key.add(view.getRunningInfo());
        for (TournamentPlayerView player : view.getPlayers()) {
            key.add(player.getName());
            key.add(player.getState() == null ? null
                    : DISCONNECTED_FOR.matcher(player.getState()).replaceAll("(discon.)"));
            key.add(player.getPoints());
            key.add(player.getResults());
            key.add(player.hasQuit());
            key.add(player.getFlagName());
            key.add(player.getHistory());
        }
        for (RoundView round : view.getRounds()) {
            key.add("round");
            for (TournamentGameView game : round.getGames()) {
                key.add(game.getRoundNum());
                key.add(game.getMatchId());
                key.add(game.getGameId());
                key.add(game.getState() != null && game.getState().startsWith("Dueling") ? "Dueling" : game.getState());
                key.add(game.getResult());
                key.add(game.getPlayers());
                key.add(game.getTableId());
            }
        }
        return key;
    }

    private static byte[] bytes(Object value) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (ObjectOutputStream stream = new ObjectOutputStream(out)) {
            stream.writeObject(value);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        return out.toByteArray();
    }
}
