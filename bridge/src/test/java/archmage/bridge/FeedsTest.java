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
    void aServerThatCantNotifyIsPolled() throws Exception {
        // a stock server: the opt-in fails (here: no answer), so the table is read again every second
        answers.put("getTable", java.util.Optional::empty);
        feeds.connected();
        awaitRun("archmageWatchFeeds");
        feeds.watch("a", "table:" + ROOM + ":" + ID);
        awaitRun("getTable");
        awaitRun("getTable");
    }

    @Test
    void aNotifyingServerIsNotPolledButEachChangeIsReadOnce() throws Exception {
        answers.put("archmageWatchFeeds", () -> true);
        answers.put("getTable", java.util.Optional::empty);
        String topic = "table:" + ROOM + ":" + ID;
        feeds.watch("a", topic); // polled until the server answers
        awaitRun("getTable");
        feeds.connected();
        awaitRun("archmageWatchFeeds"); // and the new connection's run
        assertThat(asked.get("getTable").drainPermits()).isPositive();
        assertNoQuery("getTable", 1500);
        assertThat(pushed()).hasSize(1); // the same data is no change

        feeds.changed(topic);
        awaitRun("getTable");
        assertNoQuery("getTable", 1200);

        // other topics' changes don't concern it
        feeds.changed("table:" + ROOM + ":" + ROOM);
        feeds.changed("users:" + ROOM);
        assertNoQuery("getTable", 300);
    }

    @Test
    void changesDuringARunReadOnceMoreAfterIt() throws Exception {
        answers.put("archmageWatchFeeds", () -> true);
        feeds.connected();
        awaitRun("archmageWatchFeeds");
        Semaphore reading = new Semaphore(0);
        Semaphore gate = new Semaphore(0);
        answers.put("getRoomUsers", () -> {
            reading.release();
            gate.acquireUninterruptibly();
            return List.of();
        });
        String topic = "users:" + ROOM;
        feeds.watch("a", topic);
        assertThat(reading.tryAcquire(5, TimeUnit.SECONDS)).isTrue();
        // three changes while the first run reads: one more run
        feeds.changed(topic);
        feeds.changed(topic);
        feeds.changed(topic);
        gate.release(10);
        awaitRun("getRoomUsers");
        awaitRun("getRoomUsers");
        assertNoQuery("getRoomUsers", 300);

        // changes while a run waits to start: that run reads them
        Semaphore busy = new Semaphore(0);
        executor.execute(busy::acquireUninterruptibly);
        feeds.changed(topic);
        feeds.changed(topic);
        feeds.changed(topic);
        busy.release();
        awaitRun("getRoomUsers");
        assertNoQuery("getRoomUsers", 300);
    }

    @Test
    void theServerMessagesComeWithTheTablesWhenTheyChange() throws Exception {
        answers.put("archmageWatchFeeds", () -> true);
        answers.put("getTables", List::of);
        answers.put("getServerMessages", () -> List.of("Welcome"));
        feeds.connected();
        awaitRun("archmageWatchFeeds");
        feeds.watch("a", "tables:" + ROOM);
        awaitRun("getServerMessages");
        assertThat(asked.get("getTables").drainPermits()).isEqualTo(1);

        feeds.changed("tables:" + ROOM);
        awaitRun("getTables");
        assertThat(asked.get("getServerMessages").availablePermits()).isZero();

        answers.put("getServerMessages", () -> List.of("Welcome", "News"));
        feeds.changed("serverMessages:" + ROOM);
        awaitRun("getServerMessages");
        assertThat(pushed()).last().asString().contains("News");
    }

    @Test
    void aDisconnectionGoesBackToPolling() throws Exception {
        answers.put("archmageWatchFeeds", () -> true);
        answers.put("getTable", java.util.Optional::empty);
        feeds.connected();
        awaitRun("archmageWatchFeeds");
        feeds.watch("a", "table:" + ROOM + ":" + ID);
        awaitRun("getTable");
        assertNoQuery("getTable", 1200);
        feeds.disconnected();
        awaitRun("getTable"); // a second later
        awaitRun("getTable");
    }

    @Test
    void aLateAnswerForAnOldConnectionIsIgnored() throws Exception {
        Semaphore gate = new Semaphore(0);
        answers.put("archmageWatchFeeds", () -> {
            gate.acquireUninterruptibly();
            return true;
        });
        answers.put("getTable", java.util.Optional::empty);
        feeds.connected();
        feeds.disconnected(); // before the server answered
        gate.release();
        awaitRun("archmageWatchFeeds");
        feeds.watch("a", "table:" + ROOM + ":" + ID);
        awaitRun("getTable");
        awaitRun("getTable"); // still polled
    }

    @Test
    void aTournamentWithARunningGameIsReadOnlyOnChanges() throws Exception {
        answers.put("archmageWatchFeeds", () -> true);
        feeds.connected();
        awaitRun("archmageWatchFeeds");
        TournamentView view = tournament("Dueling", 1000);
        java.util.ArrayList<mage.view.RoundView> rounds = new java.util.ArrayList<>();
        rounds.add(round("Dueling (0:01:05)"));
        set(view, "rounds", rounds);
        answers.put("getTournament", () -> view);
        feeds.watch("a", "tournament:" + ID);
        awaitRun("getTournament");
        // the game's duration runs on in the UI: no 2-second reads
        assertNoQuery("getTournament", 2500);

        rounds.set(0, round("Finished (0:02:00)"));
        feeds.changed("tournament:" + ID);
        awaitRun("getTournament");
        assertNoQuery("getTournament", 2500);
    }

    @Test
    void unknownTopicsAreRefused() {
        assertThatThrownBy(() -> feeds.watch("a", "nonsense:1")).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> feeds.watch("a", "table:" + ROOM)).isInstanceOf(IllegalArgumentException.class);
    }

    /** no query for {@code millis} (the executor is idle then) */
    private void assertNoQuery(String method, long millis) throws Exception {
        assertThat(asked.computeIfAbsent(method, k -> new Semaphore(0)).tryAcquire(millis, TimeUnit.MILLISECONDS)).isFalse();
    }

    private static mage.view.RoundView round(String gameState) throws Exception {
        Field unsafe = Unsafe.class.getDeclaredField("theUnsafe");
        unsafe.setAccessible(true);
        Unsafe instances = (Unsafe) unsafe.get(null);
        mage.view.RoundView round = (mage.view.RoundView) instances.allocateInstance(mage.view.RoundView.class);
        mage.view.TournamentGameView game = (mage.view.TournamentGameView) instances.allocateInstance(mage.view.TournamentGameView.class);
        set(game, "state", gameState);
        java.util.ArrayList<mage.view.TournamentGameView> games = new java.util.ArrayList<>();
        games.add(game);
        set(round, "games", games);
        return round;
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
