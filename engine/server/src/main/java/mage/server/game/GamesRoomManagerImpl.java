package mage.server.game;

import mage.game.ArchmageLobbySignal;
import mage.server.ArchmageFeeds;
import mage.server.managers.GamesRoomManager;
import mage.server.managers.ManagerFactory;
import mage.server.util.ServerMessagesUtil;
import org.apache.log4j.Logger;

import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * @author BetaSteward_at_googlemail.com
 */
public class GamesRoomManagerImpl implements GamesRoomManager {

    private final ManagerFactory managerFactory;
    private final ConcurrentHashMap<UUID, GamesRoom> rooms = new ConcurrentHashMap<>();
    private UUID mainRoomId;
    private UUID mainChatId;
    private static final Logger logger = Logger.getLogger(GamesRoomManagerImpl.class);


    public GamesRoomManagerImpl(ManagerFactory managerFactory) {
        this.managerFactory = managerFactory;
    }

    public void init() {
        GamesRoom mainRoom = new GamesRoomImpl(managerFactory);
        mainRoomId = mainRoom.getRoomId();
        mainChatId = mainRoom.getChatId();
        rooms.put(mainRoomId, mainRoom);
        // Archmage: tables, matches and tournaments say when they change (the lobby was rebuilt every 2 seconds),
        // and so does the server messages file
        ArchmageLobbySignal.setListener(this::lobbyChanged);
        ServerMessagesUtil.instance.setChangeListener(this::serverMessagesChanged);
    }

    @Override
    public UUID createRoom() {
        GamesRoom room = new GamesRoomImpl(managerFactory);
        rooms.put(room.getRoomId(), room);
        return room.getRoomId();
    }

    @Override
    public UUID getMainRoomId() {
        return mainRoomId;
    }

    @Override
    public UUID getMainChatId() {
        return mainChatId;
    }

    @Override
    public Optional<GamesRoom> getRoom(UUID roomId) {
        if (rooms.containsKey(roomId)) {
            return Optional.of(rooms.get(roomId));
        }
        logger.warn("room not found : " + roomId); // after server restart users try to use old rooms on reconnect
        return Optional.empty();

    }

    @Override
    public void removeTable(UUID tableId) {
        for (GamesRoom room : rooms.values()) {
            room.removeTable(tableId);
        }
    }

    @Override
    public void lobbyChanged() {
        rooms.values().forEach(GamesRoom::lobbyChanged);
    }

    @Override
    public void usersChanged() {
        rooms.values().forEach(GamesRoom::usersChanged);
    }

    /** Archmage: the server messages file changed: the clients that watch a room's messages are told */
    private void serverMessagesChanged() {
        for (UUID roomId : rooms.keySet()) {
            managerFactory.archmageFeeds().changed(ArchmageFeeds.serverMessages(roomId));
        }
    }

}
