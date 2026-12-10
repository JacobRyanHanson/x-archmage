package archmage.bridge;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import mage.remote.Session;
import org.apache.log4j.Logger;

import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ThreadLocalRandom;
import java.util.concurrent.TimeUnit;
import java.util.function.BiConsumer;
import java.util.function.LongSupplier;

/**
 * The data the UI shows live, read from the server by the bridge instead of by UI timers. While at least one UI
 * socket watches a topic, the bridge runs the server query at the Swing client's own cadence and pushes
 * {@code {"event": "feed", "payload": {"topic": ..., "data": ...}}} to the sockets watching it, only when the data
 * changed. A socket that starts watching gets the latest data at once. Watches are per socket and end with it.
 * <ul>
 * <li>{@code tables:<room>}: getTables every 5–9 s (TablesPanel.UpdateTablesTask), plus the server messages
 *     (getServerMessages) on the first run and every 61st, pushed as {@code serverMessages:<room>};</li>
 * <li>{@code users:<room>}: getRoomUsers every 10–17 s (UpdatePlayersTask);</li>
 * <li>{@code finished:<room>}: getFinishedMatches every 30–53 s (UpdateMatchesTask);</li>
 * <li>{@code table:<room>:<table>}: getTable every second (TableWaitingDialog.UpdateSeatsTask), null once gone;</li>
 * <li>{@code tournament:<id>}: getTournament every 2 s (TournamentPanel.UpdateTournamentTask). The server clock
 *     alone changing is no change: the UI runs the clock on from when the data arrived.</li>
 * </ul>
 * Each run starts its delay when the previous one has finished, as the old timers did. A failed query (and a
 * tournament's null) keeps the last data.
 * <p>
 * On an Archmage server the bridge doesn't poll: once connected it asks to be told what changes
 * ({@code archmageWatchFeeds}); the server then names each topic whose data changed (ARCHMAGE_FEED_CHANGED, see
 * {@link #changed}), and the topic's query runs once more. A topic still runs once when first watched (and on
 * refresh), and a change that comes while its query runs makes it run once more after it, so bursts coalesce. A
 * server that can't (stock XMage) gets the polling above. A running game's duration in a tournament's data moves on
 * in the UI between changes (runOnDuration), so no topic needs a cadence in push mode.
 */
public final class Feeds {

    private static final Logger LOGGER = Logger.getLogger(Feeds.class);
    private static final int SERVER_MESSAGES_EVERY = 61;

    private final Session session;
    private final BiConsumer<Collection<Object>, String> send;
    private final ScheduledExecutorService executor;
    /** active topics by name; guarded by this */
    private final Map<String, Topic> topics = new HashMap<>();
    /** the server tells what changes, so topics run on its notifications instead of a cadence; guarded by this */
    private boolean push;
    /** counts connections and disconnections, so a late answer to an old connection's request is ignored */
    private int connection;

    public Feeds(Session session, EventHub hub) {
        this(session, hub::sendTo, Executors.newScheduledThreadPool(4, Threads.daemon("archmage-feeds")));
    }

    Feeds(Session session, BiConsumer<Collection<Object>, String> send, ScheduledExecutorService executor) {
        this.session = session;
        this.send = send;
        this.executor = executor;
    }

    /** {@code socket} starts watching {@code topic}; the first watcher starts the queries. */
    public synchronized void watch(Object socket, String topic) {
        Topic feed = topics.get(topic);
        if (feed == null) {
            feed = create(topic);
            topics.put(topic, feed);
            feed.watchers.put(socket, 1);
            start(feed);
            return;
        }
        int count = feed.watchers.merge(socket, 1, Integer::sum);
        if (count == 1) {
            for (Map.Entry<String, Cached> cached : feed.cache.entrySet()) {
                send.accept(List.of(socket), frame(cached.getKey(), cached.getValue().json));
            }
        }
    }

    /** {@code socket} stops watching {@code topic} (once per watch); the last one stops the queries. */
    public synchronized void unwatch(Object socket, String topic) {
        Topic feed = topics.get(topic);
        if (feed == null) {
            return;
        }
        Integer count = feed.watchers.get(socket);
        if (count == null) {
            return;
        }
        if (count > 1) {
            feed.watchers.put(socket, count - 1);
        } else {
            feed.watchers.remove(socket);
            stopIfUnwatched(feed);
        }
    }

    /**
     * The session has connected (again): asks the server to tell what changes. Where it will, topics run on its
     * notifications from now on (each runs once now, as the connection is new); elsewhere they are polled.
     */
    void connected() {
        int current;
        synchronized (this) {
            current = ++connection;
        }
        executor.execute(() -> {
            boolean notified;
            try {
                notified = session.archmageWatchFeeds();
            } catch (RuntimeException e) {
                notified = false;
            }
            synchronized (this) {
                if (current != connection) {
                    return;
                }
                boolean wasPush = push;
                push = notified;
                LOGGER.info(notified ? "Server tells the lobby's changes: feeds are not polled" : "Feeds are polled");
                if (notified || wasPush) {
                    for (Topic feed : topics.values()) {
                        feed.messagesWanted = true;
                        start(feed);
                    }
                }
            }
        });
    }

    /** The session is gone: no more notifications, so topics are polled again (from their next turn). */
    synchronized void disconnected() {
        connection++;
        if (!push) {
            return;
        }
        push = false;
        for (Topic feed : topics.values()) {
            if (!feed.queued && !feed.running) {
                int generation = ++feed.generation;
                feed.next = executor.schedule(() -> run(feed, generation), feed.delayMs.getAsLong(), TimeUnit.MILLISECONDS);
            }
        }
    }

    /**
     * The server says a topic's data changed: its query runs once more, now, or right after the run in progress.
     * {@code serverMessages:<room>} runs the room's tables topic with the server messages.
     */
    synchronized void changed(String topic) {
        Topic feed = topics.get(topic);
        if (feed == null && topic.startsWith("serverMessages:")) {
            feed = topics.get("tables:" + topic.substring("serverMessages:".length()));
            if (feed != null) {
                feed.messagesWanted = true;
            }
        }
        if (feed == null) {
            return; // nobody watches it
        }
        if (feed.queued) {
            return; // the run that is about to start reads the new data
        }
        if (feed.running) {
            feed.again = true;
            return;
        }
        start(feed);
    }

    /** Runs a watched topic's query now and restarts its cadence from there (the lobby's Finished toggle). */
    public synchronized void refresh(Object socket, String topic) {
        Topic feed = topics.get(topic);
        if (feed != null) {
            start(feed);
        }
    }

    /** The socket is gone: all its watches end. */
    public synchronized void drop(Object socket) {
        for (Topic feed : new ArrayList<>(topics.values())) {
            if (feed.watchers.remove(socket) != null) {
                stopIfUnwatched(feed);
            }
        }
    }

    private void stopIfUnwatched(Topic feed) {
        if (feed.watchers.isEmpty()) {
            feed.generation++;
            if (feed.next != null) {
                feed.next.cancel(false);
            }
            topics.remove(feed.name);
        }
    }

    private void start(Topic feed) {
        int generation = ++feed.generation;
        if (feed.next != null) {
            feed.next.cancel(false);
        }
        feed.queued = true;
        feed.running = false;
        feed.again = false;
        feed.next = executor.schedule(() -> run(feed, generation), 0, TimeUnit.MILLISECONDS);
    }

    private synchronized boolean isCurrent(Topic feed, int generation) {
        return topics.get(feed.name) == feed && feed.generation == generation;
    }

    private void run(Topic feed, int generation) {
        boolean withMessages;
        synchronized (this) {
            if (!isCurrent(feed, generation)) {
                return;
            }
            feed.queued = false;
            feed.running = true;
            withMessages = feed.messagesTopic != null
                    && (feed.runs++ % SERVER_MESSAGES_EVERY == 0 || feed.messagesWanted);
            feed.messagesWanted = false;
        }
        Object value = null;
        boolean answered;
        try {
            value = feed.query.call();
            answered = value != null || !feed.nullKeepsLast;
        } catch (Exception e) {
            LOGGER.debug("Feed " + feed.name + ": " + e.getMessage());
            answered = false;
        }
        Object messages = null;
        if (withMessages) {
            messages = session.getServerMessages();
        }
        synchronized (this) {
            if (!isCurrent(feed, generation)) {
                return;
            }
            try {
                if (answered) {
                    publish(feed, feed.name, value);
                }
                if (withMessages && messages != null) {
                    publish(feed, feed.messagesTopic, messages);
                }
            } catch (RuntimeException e) {
                // the data stays as it was; the topic keeps running
                LOGGER.warn("Feed " + feed.name + " not pushed: " + e, e);
            }
            feed.running = false;
            if (feed.again) {
                start(feed); // a change came while this run read the data
            } else if (!push) {
                feed.next = executor.schedule(() -> run(feed, generation), feed.delayMs.getAsLong(), TimeUnit.MILLISECONDS);
            } else {
                feed.next = null; // until the server says it changed
            }
        }
    }

    /** Serializes the value once; pushes it to the topic's watchers when it differs from the last one. */
    private void publish(Topic feed, String name, Object value) {
        JsonElement tree = Json.GSON.toJsonTree(value);
        String json = Json.GSON.toJson(tree);
        String key = json;
        if (feed.ignoredField != null && tree.isJsonObject()) {
            JsonObject compared = tree.getAsJsonObject().deepCopy();
            compared.remove(feed.ignoredField);
            key = Json.GSON.toJson(compared);
        }
        Cached last = feed.cache.get(name);
        // the latest data is what a new watcher gets, even when unchanged for the current ones
        feed.cache.put(name, new Cached(json, key));
        if (last == null || !last.key.equals(key)) {
            send.accept(new ArrayList<>(feed.watchers.keySet()), frame(name, json));
        }
    }

    private static String frame(String topic, String dataJson) {
        return "{\"event\":\"feed\",\"payload\":{\"topic\":" + Json.GSON.toJson(topic) + ",\"data\":" + dataJson + "}}";
    }

    private Topic create(String topic) {
        String[] parts = topic.split(":", -1);
        switch (parts[0]) {
            case "tables": {
                UUID room = uuid(topic, parts, 2, 1);
                Topic feed = new Topic(topic, () -> session.getTables(room), randomized(5), false);
                feed.messagesTopic = "serverMessages:" + room;
                return feed;
            }
            case "users": {
                UUID room = uuid(topic, parts, 2, 1);
                return new Topic(topic, () -> session.getRoomUsers(room), randomized(10), false);
            }
            case "finished": {
                UUID room = uuid(topic, parts, 2, 1);
                return new Topic(topic, () -> session.getFinishedMatches(room), randomized(30), false);
            }
            case "table": {
                UUID room = uuid(topic, parts, 3, 1);
                UUID table = uuid(topic, parts, 3, 2);
                return new Topic(topic, () -> session.getTable(room, table).orElse(null), () -> 1000, false);
            }
            case "tournament": {
                UUID tournament = uuid(topic, parts, 2, 1);
                Topic feed = new Topic(topic, () -> session.getTournament(tournament), () -> 2000, true);
                feed.ignoredField = "serverTime";
                return feed;
            }
            default:
                throw new IllegalArgumentException("Unknown feed topic: " + topic);
        }
    }

    private static UUID uuid(String topic, String[] parts, int size, int index) {
        if (parts.length != size) {
            throw new IllegalArgumentException("Malformed feed topic: " + topic);
        }
        return UUID.fromString(parts[index]);
    }

    /** base + random[0, 0.8·base) seconds (TablesPanel.randomizeTimout) */
    private static LongSupplier randomized(int baseSeconds) {
        return () -> Math.round((baseSeconds + ThreadLocalRandom.current().nextDouble() * 0.8 * baseSeconds) * 1000);
    }

    private record Cached(String json, String key) {
    }

    private static final class Topic {
        final String name;
        final Callable<Object> query;
        final LongSupplier delayMs;
        /** a null answer is no answer (keeps the last data) */
        final boolean nullKeepsLast;
        /** sockets watching, with how many watches each */
        final Map<Object, Integer> watchers = new LinkedHashMap<>();
        /** the latest data per pushed topic */
        final Map<String, Cached> cache = new LinkedHashMap<>();
        /** a field left out when looking for a change */
        String ignoredField;
        /** where the server messages read with this topic go */
        String messagesTopic;
        /** the next run reads the server messages too (the server said they changed) */
        boolean messagesWanted;
        /** data that changes by itself on the server (a clock in it): it is read at the cadence even when notified */
        int runs;
        int generation;
        ScheduledFuture<?> next;
        /** a run is about to start */
        boolean queued;
        /** a run is reading the data */
        boolean running;
        /** run once more when the current run is done (a change came during it) */
        boolean again;

        Topic(String name, Callable<Object> query, LongSupplier delayMs, boolean nullKeepsLast) {
            this.name = name;
            this.query = query;
            this.delayMs = delayMs;
            this.nullKeepsLast = nullKeepsLast;
        }
    }
}
