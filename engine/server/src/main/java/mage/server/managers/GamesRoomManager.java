package mage.server.managers;

import mage.server.game.GamesRoom;

import java.util.Optional;
import java.util.UUID;

public interface GamesRoomManager {
    UUID createRoom();

    UUID getMainRoomId();

    UUID getMainChatId();

    Optional<GamesRoom> getRoom(UUID roomId);

    void removeTable(UUID tableId);

    /** Archmage: something the lobby shows may have changed: every room rebuilds its lobby (once, soon) */
    void lobbyChanged();

    /** Archmage: something the users list shows may have changed: every room rebuilds it (once, soon) */
    void usersChanged();
}
