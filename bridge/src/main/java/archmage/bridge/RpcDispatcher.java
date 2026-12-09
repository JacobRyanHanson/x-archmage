package archmage.bridge;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import org.apache.log4j.Logger;

import java.lang.annotation.Annotation;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.lang.reflect.Type;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;
import java.util.function.Function;

/**
 * Routes UI calls of the form {@code {"id": 1, "target": "session", "method": "joinTable", "args": [...]}}
 * to public methods of registered targets. The "session" target is the unmodified mage-common SessionImpl,
 * so every action the UI performs is the exact engine call the former Swing client made.
 * <p>
 * The session calls in {@link #ORDERED_SESSION_METHODS} change state and run on one ordered thread (the Swing client
 * issued them from its single UI thread); every other call (read-only queries, connection management, the bridge's
 * own services) runs on a pool so connecting and slow queries never block game actions. Per-socket targets run at
 * once on the socket's own thread, in the order that socket sent them.
 */
public final class RpcDispatcher {

    private static final Logger LOGGER = Logger.getLogger(RpcDispatcher.class);

    /**
     * The SessionImpl methods that run in order on one thread: everything but the queries ({@code get*}, {@code is*})
     * and connection management (connectStart, connectAbort, connectStop and the sendAuth* calls).
     * RpcDispatcherTest checks this against SessionImpl, so a new engine method gets a deliberate place.
     */
    static final Set<String> ORDERED_SESSION_METHODS = Set.of(
            "appendJsonLog", "cheatShow", "connectReconnect", "createTable", "createTournamentTable",
            "joinChat", "joinDraft", "joinGame", "joinTable", "joinTournament", "joinTournamentTable",
            "leaveChat", "leaveTable", "nextPlay", "ping", "previousPlay",
            "quitDraft", "quitMatch", "quitTournament", "removeTable", "replayGame",
            "sendAdminActivateUser", "sendAdminDisconnectUser", "sendAdminEndUserSession", "sendAdminLockUser",
            "sendAdminMuteUserChat", "sendAdminToggleActivateUser", "sendBroadcastMessage",
            "sendCardMark", "sendCardPick", "sendChatMessage", "sendFeedback", "sendPlayerAction",
            "sendPlayerBoolean", "sendPlayerInteger", "sendPlayerManaType", "sendPlayerString", "sendPlayerUUID",
            "setBoosterLoaded", "setJsonLogActive", "setRestoreSessionId", "skipForward",
            "startMatch", "startReplay", "startTournament", "stopReplay", "stopWatching",
            "submitDeck", "swapSeats", "updateDeck", "updatePreferencesForServer",
            "watchGame", "watchTable", "watchTournamentTable");

    private final Map<String, Object> targets = new HashMap<>();
    private final Map<String, Map<String, Method[]>> methods = new HashMap<>();
    private final Set<String> perSocket = new HashSet<>();
    private final Map<Class<? extends Annotation>, Runnable> preconditions = new HashMap<>();
    private final Map<Type, Function<JsonElement, ?>> readers = new HashMap<>();
    private final ExecutorService ordered = Executors.newSingleThreadExecutor(Threads.daemon("archmage-rpc-ordered"));
    private final ExecutorService parallel = Executors.newCachedThreadPool(Threads.daemon("archmage-rpc"));

    /** Registers the public methods declared by {@code api} (and its super-interfaces) on {@code target}. */
    public <T> void register(String name, Class<? super T> api, T target) {
        Map<String, Method[]> byName = new HashMap<>();
        Arrays.stream(api.getMethods())
                .filter(m -> !Modifier.isStatic(m.getModifiers()) && m.getDeclaringClass() != Object.class)
                .forEach(m -> byName.merge(m.getName(), new Method[]{m}, RpcDispatcher::concat));
        targets.put(name, target);
        methods.put(name, byName);
    }

    /**
     * Registers a target whose methods take the calling socket first (before the UI's arguments). Its calls run at
     * once on the socket's thread, so they must be quick.
     */
    public <T> void registerPerSocket(String name, Class<? super T> api, T target) {
        register(name, api, target);
        perSocket.add(name);
    }

    /** Runs {@code check} before every method annotated with {@code marker} (e.g. waiting for the card database). */
    public void require(Class<? extends Annotation> marker, Runnable check) {
        preconditions.put(marker, check);
    }

    /** Reads arguments of {@code type} with {@code reader} instead of the JSON codec. */
    public <T> void readArgument(Class<T> type, Function<JsonElement, T> reader) {
        readers.put(type, reader);
    }

    /** Executes one request from {@code socket} and hands the response frame to {@code reply}. */
    public void dispatch(Object socket, JsonObject request, Consumer<Map<String, Object>> reply) {
        long id = request.get("id").getAsLong();
        String targetName = request.has("target") ? request.get("target").getAsString() : "session";
        String methodName = request.get("method").getAsString();
        JsonArray args = request.has("args") ? request.getAsJsonArray("args") : new JsonArray();

        if (perSocket.contains(targetName)) {
            reply.accept(invoke(id, targetName, methodName, socket, args));
            return;
        }
        ExecutorService executor = "session".equals(targetName) && ORDERED_SESSION_METHODS.contains(methodName)
                ? ordered : parallel;
        executor.execute(() -> reply.accept(invoke(id, targetName, methodName, null, args)));
    }

    private Map<String, Object> invoke(long id, String targetName, String methodName, Object socket, JsonArray args) {
        Map<String, Object> response = new HashMap<>();
        response.put("id", id);
        try {
            boolean withSocket = socket != null;
            Method method = resolve(targetName, methodName, args.size() + (withSocket ? 1 : 0));
            Object[] values = convertArgs(method, args, withSocket ? socket : null);
            for (Map.Entry<Class<? extends Annotation>, Runnable> precondition : preconditions.entrySet()) {
                if (method.isAnnotationPresent(precondition.getKey())) {
                    precondition.getValue().run();
                }
            }
            Object result = method.invoke(targets.get(targetName), values);
            response.put("ok", true);
            response.put("result", unwrapOptional(result));
        } catch (InvocationTargetException e) {
            Throwable cause = e.getCause() == null ? e : e.getCause();
            LOGGER.warn("RPC " + targetName + "." + methodName + " failed", cause);
            response.put("ok", false);
            response.put("error", describe(cause));
        } catch (Exception e) {
            LOGGER.warn("RPC " + targetName + "." + methodName + " rejected", e);
            response.put("ok", false);
            response.put("error", describe(e));
        }
        return response;
    }

    private Method resolve(String targetName, String methodName, int arity) {
        Map<String, Method[]> byName = methods.get(targetName);
        if (byName == null) {
            throw new IllegalArgumentException("Unknown RPC target: " + targetName);
        }
        Method[] candidates = byName.getOrDefault(methodName, new Method[0]);
        return Arrays.stream(candidates)
                .filter(m -> m.getParameterCount() == arity)
                .findFirst()
                .orElseThrow(() -> new IllegalArgumentException(
                        "Unknown RPC method: " + targetName + "." + methodName + "/" + arity));
    }

    private Object[] convertArgs(Method method, JsonArray args, Object socket) {
        Type[] types = method.getGenericParameterTypes();
        Object[] values = new Object[types.length];
        int offset = 0;
        if (socket != null) {
            values[0] = socket;
            offset = 1;
        }
        for (int i = offset; i < types.length; i++) {
            values[i] = convert(args.get(i - offset), types[i]);
        }
        return values;
    }

    /**
     * Plain JSON is converted to the declared parameter type (by a registered reader, else the codec). Parameters
     * declared as {@code Object} (e.g. sendPlayerAction data) accept a tagged value such as {@code {"$uuid": "..."}}
     * so the engine receives the same Java type the Swing client sent.
     */
    Object convert(JsonElement value, Type type) {
        if (value == null || value.isJsonNull()) {
            return null;
        }
        if (type == Object.class && value.isJsonObject()) {
            JsonObject tagged = value.getAsJsonObject();
            if (tagged.has("$uuid")) {
                return UUID.fromString(tagged.get("$uuid").getAsString());
            }
            if (tagged.has("$int")) {
                return tagged.get("$int").getAsInt();
            }
            if (tagged.has("$string")) {
                return tagged.get("$string").getAsString();
            }
            if (tagged.has("$boolean")) {
                return tagged.get("$boolean").getAsBoolean();
            }
        }
        Function<JsonElement, ?> reader = readers.get(type);
        return reader != null ? reader.apply(value) : Json.GSON.fromJson(value, type);
    }

    private static Object unwrapOptional(Object result) {
        return result instanceof Optional ? ((Optional<?>) result).orElse(null) : result;
    }

    private static String describe(Throwable t) {
        return t.getMessage() == null || t.getMessage().isEmpty() ? t.getClass().getSimpleName() : t.getMessage();
    }

    private static Method[] concat(Method[] a, Method[] b) {
        Method[] all = Arrays.copyOf(a, a.length + b.length);
        System.arraycopy(b, 0, all, a.length, b.length);
        return all;
    }
}
