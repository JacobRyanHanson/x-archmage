package archmage.bridge;

import io.javalin.websocket.WsContext;
import org.apache.log4j.Logger;

import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Fans bridge events out to every connected UI socket. A single sender thread keeps
 * events in exactly the order the server produced them.
 */
public final class EventHub {

    private static final Logger LOGGER = Logger.getLogger(EventHub.class);

    private final Set<WsContext> sockets = ConcurrentHashMap.newKeySet();
    private final ExecutorService sender = Executors.newSingleThreadExecutor(Threads.daemon("archmage-event-sender"));

    void add(WsContext ctx) {
        sockets.add(ctx);
        AppLifecycle.activityChanged();
    }

    void remove(WsContext ctx) {
        sockets.remove(ctx);
        AppLifecycle.activityChanged();
    }

    /** Whether any UI socket is connected (the app-mode idle exit). */
    boolean hasSockets() {
        return !sockets.isEmpty();
    }

    public void emit(String event, Object payload) {
        Map<String, Object> frame = new LinkedHashMap<>();
        frame.put("event", event);
        frame.put("payload", payload);
        // serialize on the caller thread: engine views must not change while being written
        String json = Json.GSON.toJson(frame);
        sender.execute(() -> broadcast(json));
    }

    void reply(WsContext ctx, Object frame) {
        String json = Json.GSON.toJson(frame);
        sender.execute(() -> send(ctx, json));
    }

    /** An already serialized frame for some sockets only (UI socket contexts), in order with every other frame. */
    void sendTo(Collection<?> targets, String json) {
        List<?> copy = List.copyOf(targets);
        sender.execute(() -> copy.forEach(ctx -> send((WsContext) ctx, json)));
    }

    private void broadcast(String json) {
        for (WsContext ctx : sockets) {
            send(ctx, json);
        }
    }

    private void send(WsContext ctx, String json) {
        try {
            if (ctx.session.isOpen()) {
                ctx.send(json);
            }
        } catch (Exception e) {
            LOGGER.warn("Failed to deliver frame to UI socket: " + e.getMessage());
        }
    }
}
