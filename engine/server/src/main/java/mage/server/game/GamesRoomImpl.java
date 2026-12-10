package mage.server.game;

import mage.MageException;
import mage.cards.decks.DeckCardLists;
import mage.constants.TableState;
import mage.game.GameException;
import mage.game.Table;
import mage.game.match.MatchOptions;
import mage.game.tournament.TournamentOptions;
import mage.players.PlayerType;
import mage.server.RoomImpl;
import mage.server.User;
import mage.server.managers.ManagerFactory;
import mage.util.ThreadUtils;
import mage.util.XmageThreadFactory;
import mage.view.MatchView;
import mage.view.RoomUsersView;
import mage.view.TableView;
import mage.view.UsersView;
import org.apache.log4j.Logger;

import java.io.Serializable;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * @author BetaSteward_at_googlemail.com, JayDi85
 */
public class GamesRoomImpl extends RoomImpl implements GamesRoom, Serializable {

    private static final Logger LOGGER = Logger.getLogger(GamesRoomImpl.class);

    private static final int MAX_FINISHED_TABLES = 25;
    /** Archmage: rebuilds that fail in a row are retried this many times at once, then wait for the next change */
    private static final int MAX_UPDATE_RETRIES = 3;

    // server's lobby
    private static volatile List<TableView> lobbyTables = new ArrayList<>();
    private static volatile List<MatchView> lobbyMatches = new ArrayList<>();
    private static volatile List<RoomUsersView> lobbyUsers = new ArrayList<>();
    // Archmage: the lobby is rebuilt when something it shows changes (lobbyChanged, usersChanged), one rebuild at a
    // time and one more queued at most, and every 10 seconds instead of every 2: for what changes without a signal
    // (the users' pings), and for a change a signal missed. The clients are only told what differs.
    private static final long REBUILD_EVERY_SECS = 10;
    private static final ScheduledExecutorService UPDATE_LOBBY_EXECUTOR = Executors.newSingleThreadScheduledExecutor(
            new XmageThreadFactory(ThreadUtils.THREAD_PREFIX_SERVICE_LOBBY_REFRESH)
    );

    private final ManagerFactory managerFactory;
    private final ConcurrentHashMap<UUID, Table> tables = new ConcurrentHashMap<>();

    // Archmage: what the next rebuild must redo, and whether one is queued already
    private final AtomicBoolean tablesOutdated = new AtomicBoolean();
    private final AtomicBoolean usersOutdated = new AtomicBoolean();
    private final AtomicBoolean updateQueued = new AtomicBoolean();
    private int failedUpdates; // only on the update thread
    /** Archmage: what the clients that watch the lobby were last told about; only on the update thread */
    private final LobbyNotifier notifier;

    public GamesRoomImpl(ManagerFactory managerFactory) {
        super(managerFactory.chatManager());
        this.managerFactory = managerFactory;
        this.notifier = new LobbyNotifier(managerFactory.archmageFeeds(), getRoomId());

        // update lobby's data
        lobbyChanged();
        UPDATE_LOBBY_EXECUTOR.scheduleWithFixedDelay(this::lobbyChanged, REBUILD_EVERY_SECS, REBUILD_EVERY_SECS,
                TimeUnit.SECONDS);
    }

    /** Archmage: something the lobby shows may have changed (tables, matches, tournaments, and so users too) */
    @Override
    public void lobbyChanged() {
        tablesOutdated.set(true);
        usersOutdated.set(true);
        queueUpdate();
    }

    /** Archmage: something the users list shows may have changed (a user came or went, a game count) */
    @Override
    public void usersChanged() {
        usersOutdated.set(true);
        queueUpdate();
    }

    private void queueUpdate() {
        if (updateQueued.compareAndSet(false, true)) {
            UPDATE_LOBBY_EXECUTOR.execute(this::update);
        }
    }

    private void update() {
        updateQueued.set(false); // a change from now on queues one more rebuild
        boolean tablesChanged = tablesOutdated.getAndSet(false);
        boolean usersChanged = usersOutdated.getAndSet(false);
        try {
            if (tablesChanged) {
                updateLobby();
            }
            if (usersChanged) {
                updateUsers();
            }
            notifier.update(tablesChanged ? lobbyTables : null, tablesChanged ? lobbyMatches : null,
                    usersChanged ? lobbyUsers : null, tables.values(), managerFactory);
            failedUpdates = 0;
        } catch (Exception e) {
            // e.g. a table changed while it was read: the data stays out of date until rebuilt
            LOGGER.fatal("Games room update error: " + e.getMessage(), e);
            if (tablesChanged) {
                tablesOutdated.set(true);
            }
            if (usersChanged) {
                usersOutdated.set(true);
            }
            if (++failedUpdates <= MAX_UPDATE_RETRIES) {
                queueUpdate();
            }
        }
    }

    @Override
    public List<TableView> getTables() {
        return lobbyTables;
    }

    private void updateLobby() {
        // tables and matches
        List<Table> allTables = new ArrayList<>(tables.values());
        allTables.sort(new TableListSorter());
        List<MatchView> matchList = new ArrayList<>();
        List<TableView> tableList = new ArrayList<>();
        for (Table table : allTables) {
            if (table.getState() != TableState.FINISHED) {
                tableList.add(new TableView(table));
            } else if (matchList.size() < MAX_FINISHED_TABLES) {
                matchList.add(new MatchView(table));
            } else {
                // more since 50 matches finished since this match so removeUserFromAllTablesAndChat it
                if (table.isTournament()) {
                    managerFactory.tournamentManager().removeTournament(table.getTournament().getId());
                }
                managerFactory.tableManager().removeTable(table.getId());
                this.removeTable(table.getId());
            }
        }
        lobbyTables = tableList;
        lobbyMatches = matchList;
    }

    // Archmage: apart from the tables, so a ping or a user coming or going rebuilds only this
    private void updateUsers() {
        // users
        List<UsersView> users = new ArrayList<>();
        for (User user : managerFactory.userManager().getUsers()) {
            if (user.isOnlineUser()) {
                try {
                    users.add(new UsersView(user.getUserData().getFlagName(), user.getName(),
                            user.getMatchHistory(), user.getMatchQuitRatio(), user.getTourneyHistory(),
                            user.getTourneyQuitRatio(), user.getGameInfo(), user.getPingInfo(),
                            user.getUserData().getGeneralRating(), user.getUserData().getConstructedRating(),
                            user.getUserData().getLimitedRating()));
                } catch (Exception ex) {
                    LOGGER.fatal("User update exception: " + user.getName() + " - " + ex.toString(), ex);
                    users.add(new UsersView(
                            (user.getUserData() != null && user.getUserData().getFlagName() != null) ? user.getUserData().getFlagName() : "world",
                            user.getName() != null ? user.getName() : "<no name>",
                            user.getMatchHistory() != null ? user.getMatchHistory() : "<no match history>",
                            user.getMatchQuitRatio(),
                            user.getTourneyHistory() != null ? user.getTourneyHistory() : "<no tourney history>",
                            user.getTourneyQuitRatio(),
                            "[exception]",
                            user.getPingInfo() != null ? user.getPingInfo() : "<no ping>",
                            user.getUserData() != null ? user.getUserData().getGeneralRating() : 0,
                            user.getUserData() != null ? user.getUserData().getConstructedRating() : 0,
                            user.getUserData() != null ? user.getUserData().getLimitedRating() : 0));
                }
            }
        }
        users.sort((one, two) -> one.getUserName().compareToIgnoreCase(two.getUserName()));
        List<RoomUsersView> roomUserInfo = new ArrayList<>();
        roomUserInfo.add(new RoomUsersView(users,
                managerFactory.gameManager().getNumberActiveGames(),
                managerFactory.threadExecutor().getActiveThreads(managerFactory.threadExecutor().getGameExecutor()),
                managerFactory.configSettings().getMaxGameThreads()
        ));
        lobbyUsers = roomUserInfo;
    }

    @Override
    public List<MatchView> getFinished() {
        return lobbyMatches;
    }

    @Override
    public boolean joinTable(UUID userId, UUID tableId, String name, PlayerType playerType, int skill, DeckCardLists deckList, String password) throws MageException {
        if (tables.containsKey(tableId)) {
            return managerFactory.tableManager().joinTable(userId, tableId, name, playerType, skill, deckList, password);
        } else {
            return false;
        }
    }

    @Override
    public TableView createTable(UUID userId, MatchOptions options) {
        Table table = managerFactory.tableManager().createTable(this.getRoomId(), userId, options);
        tables.put(table.getId(), table);
        lobbyChanged(); // Archmage: a new table
        return new TableView(table);
    }

    @Override
    public boolean joinTournamentTable(UUID userId, UUID tableId, String name, PlayerType playerType, int skill, DeckCardLists deckList, String password) throws GameException {
        if (tables.containsKey(tableId)) {
            return managerFactory.tableManager().joinTournament(userId, tableId, name, playerType, skill, deckList, password);
        } else {
            return false;
        }
    }

    @Override
    public TableView createTournamentTable(UUID userId, TournamentOptions options) {
        Table table = managerFactory.tableManager().createTournamentTable(this.getRoomId(), userId, options);
        tables.put(table.getId(), table);
        lobbyChanged(); // Archmage: a new table
        return new TableView(table);
    }

    @Override
    public Optional<TableView> getTable(UUID tableId) {
        if (tables.containsKey(tableId)) {
            return Optional.of(new TableView(tables.get(tableId)));
        }
        return Optional.empty();
    }

    @Override
    public void removeTable(UUID userId, UUID tableId) {
        if (tables.remove(tableId) != null) {
            lobbyChanged(); // Archmage: a table gone
        }
    }

    @Override
    public void removeTable(UUID tableId) {
        Table table = tables.get(tableId);
        if (table != null) {
            table.cleanUp();
            tables.remove(tableId);
            lobbyChanged(); // Archmage: a table gone
            if (LOGGER.isDebugEnabled()) {
                LOGGER.debug("Table removed: " + tableId);
            }
        }
    }

    @Override
    public void leaveTable(UUID userId, UUID tableId) {
        managerFactory.tableManager().leaveTable(userId, tableId);
    }

    @Override
    public boolean watchTable(UUID userId, UUID tableId) throws MageException {
        return managerFactory.tableManager().watchTable(userId, tableId);
    }

    @Override
    public List<RoomUsersView> getRoomUsersInfo() {
        return lobbyUsers;
    }

}

/**
 * Sorts the tables for table and match view of the client room
 *
 * @author LevelX2
 */
class TableListSorter implements Comparator<Table> {

    @Override
    public int compare(Table one, Table two) {
        if (one.getState() != null && two.getState() != null) {
            if (TableState.SIDEBOARDING != one.getState() && TableState.DUELING != one.getState()) {
                if (one.getState().compareTo(two.getState()) != 0) {
                    return one.getState().compareTo(two.getState());
                }
            } else if (TableState.SIDEBOARDING != two.getState() && TableState.DUELING != two.getState()) {
                if (one.getState().compareTo(two.getState()) != 0) {
                    return one.getState().compareTo(two.getState());
                }
            }
        }
        if (two.getEndTime() != null) {
            if (one.getEndTime() == null) {
                return 1;
            } else {
                return two.getEndTime().compareTo(one.getEndTime());
            }
        } else if (one.getEndTime() != null) {
            return -1;
        }

        if (two.getStartTime() != null) {
            if (one.getStartTime() == null) {
                return 1;
            } else {
                return two.getStartTime().compareTo(one.getStartTime());
            }
        } else if (one.getStartTime() != null) {
            return -1;
        }

        if (two.getCreateTime() != null) {
            if (one.getCreateTime() == null) {
                return 1;
            } else {
                return two.getCreateTime().compareTo(one.getCreateTime());
            }
        } else if (one.getCreateTime() != null) {
            return -1;
        }
        return 0;
    }
}