package mage.server;

import mage.interfaces.callback.ClientCallback;
import mage.interfaces.callback.ClientCallbackMethod;
import mage.server.managers.ManagerFactory;

import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Archmage: lobby change notifications for the clients that ask for them (MageServer.archmageWatchFeeds), so they
 * don't have to poll. A notification only names what changed, as the Archmage bridge's feed topic; the client then
 * reads the data with the usual queries (roomGetAllTables and the rest), which every client, stock ones too, keeps
 * using unchanged. Sessions that didn't ask never get one: a stock client can't read the callback.
 * <p>
 * Topics: {@code tables:<room>}, {@code finished:<room>}, {@code users:<room>}, {@code table:<room>:<table>},
 * {@code tournament:<tournament>}, {@code serverMessages:<room>}.
 */
public class ArchmageFeeds {

    private final ManagerFactory managerFactory;
    /** sessions that asked; one that has gone is dropped at the next notification */
    private final Set<String> sessionIds = ConcurrentHashMap.newKeySet();

    public ArchmageFeeds(ManagerFactory managerFactory) {
        this.managerFactory = managerFactory;
    }

    /** the session wants notifications; true */
    public boolean watch(String sessionId) {
        if (managerFactory.sessionManager().isValidSession(sessionId)) {
            sessionIds.add(sessionId);
            return true;
        }
        return false;
    }

    /** someone may want notifications (when not, the lobby needn't look for what changed) */
    public boolean isWatched() {
        return !sessionIds.isEmpty();
    }

    /**
     * Tells every session that asked that the topic's data changed. Only queues the message (the session's own
     * sending runs on the call executor), so a slow client never holds up the caller.
     */
    public void changed(String topic) {
        for (String sessionId : sessionIds) {
            Optional<Session> session = managerFactory.sessionManager().getSession(sessionId);
            if (!session.isPresent()) {
                sessionIds.remove(sessionId);
                continue;
            }
            session.get().addCallback(new ClientCallback(ClientCallbackMethod.ARCHMAGE_FEED_CHANGED, null, topic, false));
            session.get().flushCallbacksQueue();
        }
    }

    public static String tables(UUID roomId) {
        return "tables:" + roomId;
    }

    public static String finished(UUID roomId) {
        return "finished:" + roomId;
    }

    public static String users(UUID roomId) {
        return "users:" + roomId;
    }

    public static String table(UUID roomId, UUID tableId) {
        return "table:" + roomId + ':' + tableId;
    }

    public static String tournament(UUID tournamentId) {
        return "tournament:" + tournamentId;
    }

    public static String serverMessages(UUID roomId) {
        return "serverMessages:" + roomId;
    }
}
