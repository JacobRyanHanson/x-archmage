package mage.server.game;

import mage.game.ArchmageLobbySignal;
import mage.game.Table;
import mage.game.match.MatchImpl;
import mage.game.match.MatchOptions;
import mage.players.Player;
import mage.players.PlayerType;
import mage.server.ArchmageFeeds;
import mage.server.managers.ManagerFactory;
import mage.view.TableView;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import java.lang.reflect.Proxy;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Archmage: the lobby is rebuilt when a table changes (no timer), stock clients' queries see it at once, and the
 * clients that watch are told which topics changed.
 */
class GamesRoomLobbyTest {

    private final BlockingQueue<String> told = new LinkedBlockingQueue<>();
    private final List<Table> created = new ArrayList<>();
    private ManagerFactory managerFactory;
    private final ArchmageFeeds feeds = new ArchmageFeeds(null) {
        @Override
        public boolean isWatched() {
            return true;
        }

        @Override
        public void changed(String topic) {
            told.add(topic);
        }
    };

    @AfterEach
    void stop() {
        ArchmageLobbySignal.setListener(null);
    }

    @Test
    void aTakenSeatIsInTheLobbyAtOnceAndTold() throws Exception {
        managerFactory = managerFactory();
        GamesRoomImpl room = new GamesRoomImpl(managerFactory);
        ArchmageLobbySignal.setListener(room::lobbyChanged);
        UUID roomId = room.getRoomId();
        // the first rebuild: empty lists
        assertThat(drain()).contains("tables:" + roomId, "finished:" + roomId, "users:" + roomId);

        room.createTable(UUID.randomUUID(), new MatchOptions("Test", "Two Player Duel", false));
        Table table = created.get(0);
        String tableTopic = "table:" + roomId + ':' + table.getId();
        assertThat(drain()).containsExactlyInAnyOrder("tables:" + roomId, tableTopic);
        assertThat(room.getTables()).extracting(TableView::getTableId).containsExactly(table.getId());

        // a player sits down: the core signals it, the lobby is rebuilt and the table and the list are told
        table.getSeats()[0].setPlayer(player("Ann"));
        assertThat(drain()).containsExactlyInAnyOrder("tables:" + roomId, tableTopic);
        assertThat(room.getTables().get(0).getSeats().get(0).getPlayerName()).isEqualTo("Ann");

        // a change the lobby doesn't show (the same state again) is no notification
        room.lobbyChanged();
        assertThat(drain()).isEmpty();

        // no timer: nothing more comes by itself
        assertThat(told.poll(2500, TimeUnit.MILLISECONDS)).isNull();

        room.removeTable(table.getId());
        assertThat(drain()).containsExactlyInAnyOrder("tables:" + roomId, tableTopic);
        assertThat(room.getTables()).isEmpty();
    }

    /** the notifications of the next rebuild(s): waits for the first, then for quiet */
    private List<String> drain() throws InterruptedException {
        List<String> topics = new ArrayList<>();
        String first = told.poll(500, TimeUnit.MILLISECONDS);
        while (first != null) {
            topics.add(first);
            first = told.poll(300, TimeUnit.MILLISECONDS);
        }
        return topics;
    }

    private ManagerFactory managerFactory() {
        Object tableManager = stub(mage.server.managers.TableManager.class, (name, args) -> {
            if (name.equals("createTable")) {
                Table table = table((UUID) args[0], (MatchOptions) args[args.length - 1]);
                created.add(table);
                return table;
            }
            return null;
        });
        Object chatManager = stub(mage.server.managers.ChatManager.class, (name, args) -> UUID.randomUUID());
        Object userManager = stub(mage.server.managers.UserManager.class, (name, args) -> Collections.emptyList());
        Object gameManager = stub(mage.server.managers.GameManager.class, (name, args) -> 0);
        Object threadExecutor = stub(mage.server.managers.ThreadExecutor.class, (name, args) -> name.equals("getActiveThreads") ? 0 : null);
        Object configSettings = stub(mage.server.managers.ConfigSettings.class, (name, args) -> 0);
        Object tournamentManager = stub(mage.server.managers.TournamentManager.class, (name, args) -> null);
        return stub(ManagerFactory.class, (name, args) -> {
            switch (name) {
                case "archmageFeeds":
                    return feeds;
                case "tableManager":
                    return tableManager;
                case "chatManager":
                    return chatManager;
                case "userManager":
                    return userManager;
                case "gameManager":
                    return gameManager;
                case "threadExecutor":
                    return threadExecutor;
                case "configSettings":
                    return configSettings;
                case "tournamentManager":
                    return tournamentManager;
                default:
                    return null;
            }
        });
    }

    private static Table table(UUID roomId, MatchOptions options) {
        MatchImpl match = new MatchImpl(options) {
            @Override
            public void startGame() {
            }
        };
        return new Table(roomId, "Two Player Duel", "Test", "Bob", null,
                Arrays.asList(PlayerType.HUMAN, PlayerType.HUMAN), table -> {
        }, match, new HashSet<>(), false);
    }

    private static Player player(String name) {
        UUID id = UUID.randomUUID();
        return stub(Player.class, (method, args) -> {
            switch (method) {
                case "getId":
                    return id;
                case "getName":
                    return name;
                default:
                    return null;
            }
        });
    }

    private interface Answer {
        Object answer(String method, Object[] args);
    }

    @SuppressWarnings("unchecked")
    private static <T> T stub(Class<T> type, Answer answer) {
        return (T) Proxy.newProxyInstance(type.getClassLoader(), new Class<?>[]{type}, (proxy, method, args) -> {
            if (method.getName().equals("hashCode")) {
                return System.identityHashCode(proxy);
            }
            if (method.getName().equals("equals")) {
                return proxy == args[0];
            }
            return answer.answer(method.getName(), args == null ? new Object[0] : args);
        });
    }
}
