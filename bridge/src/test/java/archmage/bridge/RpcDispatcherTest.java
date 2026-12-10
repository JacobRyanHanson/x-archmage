package archmage.bridge;

import static org.assertj.core.api.Assertions.assertThat;

import com.google.gson.JsonParser;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import mage.remote.SessionImpl;
import org.junit.jupiter.api.Test;

class RpcDispatcherTest {

    /**
     * connection management ran on the pool alongside the queries (they must not wait behind game actions);
     * archmageWatchFeeds (the bridge's own lobby notifications request, made by Feeds on connecting) is one too
     */
    private static final Set<String> CONNECTION_METHODS = Set.of(
            "connectStart", "connectAbort", "connectStop", "sendAuthRegister", "sendAuthSendTokenToEmail", "sendAuthResetPassword",
            "archmageWatchFeeds");

    @Test
    void exactlyTheStateChangingSessionCallsRunInOrder() {
        List<String> differing = new ArrayList<>();
        for (Method method : SessionImpl.class.getMethods()) {
            if (Modifier.isStatic(method.getModifiers()) || method.getDeclaringClass() == Object.class) {
                continue;
            }
            String name = method.getName();
            // the former rule: everything but get*, is* and connection management
            boolean ordered = !name.startsWith("get") && !name.startsWith("is") && !CONNECTION_METHODS.contains(name);
            if (ordered != RpcDispatcher.ORDERED_SESSION_METHODS.contains(name)) {
                differing.add(name);
            }
        }
        assertThat(differing).as("SessionImpl methods to place in or out of ORDERED_SESSION_METHODS").isEmpty();
    }

    public static final class Service {
        final AtomicInteger checks = new AtomicInteger();

        @NeedsCardDatabase
        public int needs() {
            return checks.get();
        }

        public int free() {
            return checks.get();
        }

        public String echo(Object socket, String text) {
            return socket + ":" + text;
        }
    }

    @Test
    void annotatedMethodsWaitForTheirPrecondition() throws Exception {
        Service service = new Service();
        RpcDispatcher rpc = new RpcDispatcher();
        rpc.register("svc", Service.class, service);
        rpc.require(NeedsCardDatabase.class, service.checks::incrementAndGet);
        assertThat(call(rpc, null, "{\"id\":1,\"target\":\"svc\",\"method\":\"needs\"}").get("result")).isEqualTo(1);
        assertThat(call(rpc, null, "{\"id\":2,\"target\":\"svc\",\"method\":\"free\"}").get("result")).isEqualTo(1);
    }

    @Test
    void perSocketTargetsGetTheSocketFirst() throws Exception {
        RpcDispatcher rpc = new RpcDispatcher();
        rpc.registerPerSocket("svc", Service.class, new Service());
        Map<String, Object> reply = call(rpc, "sock", "{\"id\":3,\"target\":\"svc\",\"method\":\"echo\",\"args\":[\"hi\"]}");
        assertThat(reply.get("result")).isEqualTo("sock:hi");
    }

    private static Map<String, Object> call(RpcDispatcher rpc, Object socket, String request) throws Exception {
        CompletableFuture<Map<String, Object>> reply = new CompletableFuture<>();
        rpc.dispatch(socket, JsonParser.parseString(request).getAsJsonObject(), reply::complete);
        return reply.get(5, TimeUnit.SECONDS);
    }
}
