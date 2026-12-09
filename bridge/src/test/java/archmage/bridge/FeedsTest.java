package archmage.bridge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.lang.reflect.Field;
import java.lang.reflect.Proxy;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Date;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;
import mage.remote.Session;
import mage.view.TournamentView;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import sun.misc.Unsafe;

class FeedsTest {

    private static final UUID ROOM = UUID.fromString("00000000-0000-0000-0000-00000000000a");
    private static final UUID ID = UUID.fromString("00000000-0000-0000-0000-00000000000b");

    private final ScheduledExecutorService executor = Executors.newSingleThreadScheduledExecutor();
    private final Map<String, Supplier<Object>> answers = new ConcurrentHashMap<>();
    private final Map<String, Semaphore> asked = new ConcurrentHashMap<>();
    private final List<String> pushed = new ArrayList<>();
    private final Session session = (Session) Proxy.newProxyInstance(Session.class.getClassLoader(),
            new Class<?>[]{Session.class}, (proxy, method, args) -> {
                Supplier<Object> answer = answers.get(method.getName());
                Object value = answer == null ? null : answer.get();
                asked.computeIfAbsent(method.getName(), k -> new Semaphore(0)).release();
                return value;
            });
    private final Feeds feeds = new Feeds(session, this::push, executor);

    private synchronized void push(Collection<Object> sockets, String json) {
        for (Object socket : sockets) {
            pushed.add(socket + " " + json);
        }
    }

    private synchronized List<String> pushed() {
        return new ArrayList<>(pushed);
    }

    @AfterEach
    void stop() {
        executor.shutdownNow();
    }

    /** waits for the query to be asked, then for the executor to finish that run */
    private void awaitRun(String method) throws Exception {
        assertThat(asked.computeIfAbsent(method, k -> new Semaphore(0)).tryAcquire(5, TimeUnit.SECONDS)).isTrue();
        executor.submit(() -> null).get(5, TimeUnit.SECONDS);
        executor.submit(() -> null).get(5, TimeUnit.SECONDS);
    }

    @Test
    void pushesOnlyChangesAndGivesNewWatchersTheLatest() throws Exception {
        TournamentView view = tournament("Dueling", 1000);
        answers.put("getTournament", () -> view);
        String topic = "tournament:" + ID;
        feeds.watch("a", topic);
        awaitRun("getTournament");
        assertThat(pushed()).hasSize(1);
        assertThat(pushed().get(0)).startsWith("a {\"event\":\"feed\",\"payload\":{\"topic\":\"" + topic + "\",\"data\":{");

        // the server clock alone moving is no change, but a new watcher gets the latest clock
        set(view, "serverTime", new Date(5000));
        feeds.refresh("a", topic);
        awaitRun("getTournament");
        assertThat(pushed()).hasSize(1);
        feeds.watch("b", topic);
        assertThat(pushed()).hasSize(2);
        assertThat(pushed().get(1)).startsWith("b ").contains("1970-01-01T00:00:05Z");

        // a null answer keeps the last data
        answers.put("getTournament", () -> null);
        feeds.refresh("a", topic);
        awaitRun("getTournament");
        assertThat(pushed()).hasSize(2);

        TournamentView finished = tournament("Finished", 6000);
        answers.put("getTournament", () -> finished);
        feeds.refresh("a", topic);
        awaitRun("getTournament");
        assertThat(pushed()).hasSize(4).last().asString().contains("Finished");
    }

    @Test
    void theLastUnwatchStopsTheQueries() throws Exception {
        answers.put("getTable", java.util.Optional::empty);
        String topic = "table:" + ROOM + ":" + ID;
        feeds.watch("a", topic);
        feeds.watch("a", topic);
        awaitRun("getTable");
        // a table that is gone goes out as null
        assertThat(pushed()).containsExactly("a {\"event\":\"feed\",\"payload\":{\"topic\":\"" + topic + "\",\"data\":null}}");
        feeds.unwatch("a", topic);
        feeds.refresh("a", topic); // still watched once
        awaitRun("getTable");
        feeds.unwatch("a", topic);
        feeds.refresh("a", topic); // no longer watched: nothing runs
        executor.submit(() -> null).get(5, TimeUnit.SECONDS);
        assertThat(asked.get("getTable").availablePermits()).isZero();
    }

    @Test
    void aClosedSocketsWatchesEnd() throws Exception {
        answers.put("getRoomUsers", List::of);
        String topic = "users:" + ROOM;
        feeds.watch("a", topic);
        awaitRun("getRoomUsers");
        feeds.drop("a");
        feeds.refresh("a", topic);
        executor.submit(() -> null).get(5, TimeUnit.SECONDS);
        assertThat(asked.get("getRoomUsers").availablePermits()).isZero();
    }

    @Test
    void tablesBringTheServerMessagesOnTheFirstRun() throws Exception {
        answers.put("getTables", List::of);
        answers.put("getServerMessages", () -> List.of("Welcome"));
        feeds.watch("a", "tables:" + ROOM);
        awaitRun("getServerMessages");
        assertThat(pushed()).containsExactly(
                "a {\"event\":\"feed\",\"payload\":{\"topic\":\"tables:" + ROOM + "\",\"data\":[]}}",
                "a {\"event\":\"feed\",\"payload\":{\"topic\":\"serverMessages:" + ROOM + "\",\"data\":[\"Welcome\"]}}");
        feeds.refresh("a", "tables:" + ROOM);
        awaitRun("getTables");
        assertThat(asked.get("getServerMessages").availablePermits()).isZero();
    }

    @Test
    void unknownTopicsAreRefused() {
        assertThatThrownBy(() -> feeds.watch("a", "nonsense:1")).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> feeds.watch("a", "table:" + ROOM)).isInstanceOf(IllegalArgumentException.class);
    }

    private static TournamentView tournament(String state, long serverTime) throws Exception {
        Field unsafe = Unsafe.class.getDeclaredField("theUnsafe");
        unsafe.setAccessible(true);
        TournamentView view = (TournamentView) ((Unsafe) unsafe.get(null)).allocateInstance(TournamentView.class);
        set(view, "tournamentState", state);
        set(view, "serverTime", new Date(serverTime));
        return view;
    }

    private static void set(Object target, String name, Object value) throws Exception {
        Field field = target.getClass().getDeclaredField(name);
        field.setAccessible(true);
        field.set(target, value);
    }
}
