package mage.server.game;

import mage.server.ArchmageFeeds;
import mage.view.MatchView;
import mage.view.RoomUsersView;
import mage.view.RoundView;
import mage.view.TableView;
import mage.view.TournamentGameView;
import mage.view.TournamentPlayerView;
import mage.view.TournamentView;
import org.junit.jupiter.api.Test;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.ObjectOutputStream;
import java.lang.reflect.Field;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Date;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Archmage: the lobby's change notifications (LobbyNotifier) name exactly the topics whose data changed.
 */
class LobbyNotifierTest {

    private static final UUID ROOM = UUID.fromString("00000000-0000-0000-0000-00000000000a");
    private static final UUID T1 = UUID.fromString("00000000-0000-0000-0000-000000000001");
    private static final UUID T2 = UUID.fromString("00000000-0000-0000-0000-000000000002");

    private final List<String> told = new ArrayList<>();
    private boolean watched = true;
    private final ArchmageFeeds feeds = new ArchmageFeeds(null) {
        @Override
        public boolean isWatched() {
            return watched;
        }

        @Override
        public void changed(String topic) {
            told.add(topic);
        }
    };
    private final LobbyNotifier notifier = new LobbyNotifier(feeds, ROOM);

    @Test
    void namesTheTablesThatChanged() throws Exception {
        TableView one = table(T1, "one");
        TableView two = table(T2, "two");
        update(list(one, two), null, null);
        assertThat(told).containsExactlyInAnyOrder("table:" + ROOM + ":" + T1, "table:" + ROOM + ":" + T2, "tables:" + ROOM);

        // rebuilt, the same: nothing to tell
        told.clear();
        update(list(table(T1, "one"), table(T2, "two")), null, null);
        assertThat(told).isEmpty();

        // one table changed
        told.clear();
        update(list(table(T1, "one"), table(T2, "two (1/2)")), null, null);
        assertThat(told).containsExactlyInAnyOrder("table:" + ROOM + ":" + T2, "tables:" + ROOM);

        // only the order changed: the list, not a table
        told.clear();
        update(list(table(T2, "two (1/2)"), table(T1, "one")), null, null);
        assertThat(told).containsExactly("tables:" + ROOM);

        // one finished (gone from the open tables)
        told.clear();
        update(list(table(T1, "one")), null, null);
        assertThat(told).containsExactlyInAnyOrder("table:" + ROOM + ":" + T2, "tables:" + ROOM);

        // the users and finished lists are told only when rebuilt and changed
        told.clear();
        update(null, Collections.emptyList(), Collections.emptyList());
        assertThat(told).containsExactlyInAnyOrder("finished:" + ROOM, "users:" + ROOM);
        told.clear();
        update(null, Collections.emptyList(), Collections.emptyList());
        assertThat(told).isEmpty();
    }

    @Test
    void nobodyWatchingIsToldNothingAndTheNextWatcherHearsOfEverything() throws Exception {
        update(list(table(T1, "one")), null, null);
        told.clear();
        watched = false;
        update(list(table(T1, "one")), Collections.emptyList(), Collections.emptyList());
        assertThat(told).isEmpty();
        watched = true;
        update(list(table(T1, "one")), null, null);
        assertThat(told).containsExactlyInAnyOrder("table:" + ROOM + ":" + T1, "tables:" + ROOM);
    }

    @Test
    void aTournamentsClocksAreNoChange() throws Exception {
        TournamentView before = tournament(1000, "Dueling (discon. 5 secs)", 3, "Dueling (0:00:05)");
        TournamentView later = tournament(9000, "Dueling (discon. 12 secs)", 3, "Dueling (0:00:12)");
        assertThat(bytes(LobbyNotifier.tournamentKey(later))).isEqualTo(bytes(LobbyNotifier.tournamentKey(before)));

        TournamentView scored = tournament(9000, "Dueling (discon. 12 secs)", 6, "Finished (0:10:00)");
        assertThat(bytes(LobbyNotifier.tournamentKey(scored))).isNotEqualTo(bytes(LobbyNotifier.tournamentKey(before)));
        TournamentView sideboarding = tournament(1000, "Dueling (sideboarding)", 3, "Dueling (0:00:05)");
        assertThat(bytes(LobbyNotifier.tournamentKey(sideboarding))).isNotEqualTo(bytes(LobbyNotifier.tournamentKey(before)));
    }

    private void update(List<TableView> tables, List<MatchView> finished, List<RoomUsersView> users) {
        notifier.update(tables, finished, users, Collections.emptyList(), null);
    }

    private static List<TableView> list(TableView... views) {
        List<TableView> list = new ArrayList<>();
        Collections.addAll(list, views);
        return list;
    }

    private static TableView table(UUID id, String name) throws Exception {
        TableView view = allocate(TableView.class);
        set(view, "tableId", id);
        set(view, "tableName", name);
        return view;
    }

    private static TournamentView tournament(long serverTime, String playerState, int points, String gameState) throws Exception {
        TournamentView view = allocate(TournamentView.class);
        set(view, "tournamentState", "Dueling");
        set(view, "serverTime", new Date(serverTime));
        set(view, "startTime", new Date(500));
        TournamentPlayerView player = allocate(TournamentPlayerView.class);
        set(player, "name", "Ann");
        set(player, "state", playerState);
        set(player, "points", points);
        List<TournamentPlayerView> players = new ArrayList<>();
        players.add(player);
        set(view, "players", players);
        TournamentGameView game = allocate(TournamentGameView.class);
        set(game, "state", gameState);
        RoundView round = allocate(RoundView.class);
        List<TournamentGameView> games = new ArrayList<>();
        games.add(game);
        set(round, "games", games);
        List<RoundView> rounds = new ArrayList<>();
        rounds.add(round);
        set(view, "rounds", rounds);
        return view;
    }

    private static byte[] bytes(Object value) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (ObjectOutputStream stream = new ObjectOutputStream(out)) {
            stream.writeObject(value);
        }
        return out.toByteArray();
    }

    @SuppressWarnings("unchecked")
    private static <T> T allocate(Class<T> type) throws Exception {
        // views have no empty constructor: made bare, then filled in (sun.misc isn't visible to Java 8 code)
        Class<?> unsafeType = Class.forName("sun.misc.Unsafe");
        Field unsafe = unsafeType.getDeclaredField("theUnsafe");
        unsafe.setAccessible(true);
        return (T) unsafeType.getMethod("allocateInstance", Class.class).invoke(unsafe.get(null), type);
    }

    private static void set(Object target, String name, Object value) throws Exception {
        Field field = target.getClass().getDeclaredField(name);
        field.setAccessible(true);
        field.set(target, value);
    }
}
