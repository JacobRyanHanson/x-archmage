package archmage.bridge;

import mage.players.net.SkipPrioritySteps;
import mage.players.net.UserData;
import mage.players.net.UserGroup;
import mage.players.net.UserSkipPrioritySteps;
import mage.remote.Connection;

import java.net.SocketException;

/**
 * Builds the {@link Connection} and {@link UserData} exactly as the former Swing client did
 * (ConnectDialog#btnConnectActionPerformed and PreferencesDialog#getUserData / #getUserSkipPrioritySteps).
 * Field defaults are the old client's effective defaults (docs/spec/game-client-behavior.md §7), which differ
 * from the engine's class defaults, so every value is always sent explicitly.
 */
public final class ClientSettings {

    /** Server-relevant game preferences edited in the UI. Field names mirror the old preference keys. */
    public static final class GamePrefs {
        /** selectedId: 10..32, the old client sent 10 until one was chosen */
        public int avatarId = 10;
        public String flagName = "world";
        public boolean allowRequestShowHandCards = true;
        public boolean confirmEmptyManaPool = true;
        public boolean askMoveToGraveOrder = false;
        public boolean manaPoolAutomatic = true;
        public boolean manaPoolAutomaticRestricted = true;
        public boolean passPriorityCast = false;
        public boolean passPriorityActivation = false;
        public boolean autoOrderTrigger = true;
        public int autoTargetLevel = 1;
        public boolean useSameSettingsForReplacementEffects = true;
        public boolean useFirstManaAbility = false;
        public Steps yourTurn = new Steps();
        public Steps opponentTurn = new Steps();
        public boolean stopOnDeclareAttackers = true;
        public boolean stopOnDeclareBlockersWithAnyPermanents = true;
        public boolean stopOnDeclareBlockersWithZeroPermanents = false;
        public boolean stopOnAllMainPhases = false;
        public boolean stopOnAllEndPhases = false;
        public boolean stopOnStackNewObjects = false;
    }

    /** Per-step stops; checked (true) = stop there instead of auto-passing. All on by default. */
    public static final class Steps {
        public boolean upkeep = true;
        public boolean draw = true;
        public boolean main1 = true;
        public boolean beforeCombat = true;
        public boolean endOfCombat = true;
        public boolean main2 = true;
        public boolean endOfTurn = true;
    }

    private ClientSettings() {
    }

    public static GamePrefs defaultGamePrefs() {
        return new GamePrefs();
    }

    public static UserData userData(GamePrefs prefs) {
        GamePrefs p = prefs == null ? new GamePrefs() : prefs;
        UserSkipPrioritySteps skip = new UserSkipPrioritySteps();
        apply(p.yourTurn, skip.getYourTurn());
        apply(p.opponentTurn, skip.getOpponentTurn());
        skip.setStopOnDeclareAttackersDuringSkipActions(p.stopOnDeclareAttackers);
        skip.setStopOnDeclareBlockersWithAnyPermanents(p.stopOnDeclareBlockersWithAnyPermanents);
        skip.setStopOnDeclareBlockersWithZeroPermanents(p.stopOnDeclareBlockersWithZeroPermanents);
        skip.setStopOnAllEndPhases(p.stopOnAllEndPhases);
        skip.setStopOnAllMainPhases(p.stopOnAllMainPhases);
        skip.setStopOnStackNewObjects(p.stopOnStackNewObjects);
        return new UserData(UserGroup.PLAYER,
                p.avatarId,
                p.allowRequestShowHandCards,
                p.confirmEmptyManaPool,
                skip,
                p.flagName,
                p.askMoveToGraveOrder,
                p.manaPoolAutomatic,
                p.manaPoolAutomaticRestricted,
                p.passPriorityCast,
                p.passPriorityActivation,
                p.autoOrderTrigger,
                p.autoTargetLevel,
                p.useSameSettingsForReplacementEffects,
                p.useFirstManaAbility,
                System.getProperty("user.name"));
    }

    /**
     * Same fields the old connect dialog set: host, port, trimmed credentials, a client fingerprint
     * (OS user, OS name, known usernames, MAC addresses) and the user's preferences.
     */
    public static Connection connection(String host, int port, String username, String password,
                                        String knownUsernames, GamePrefs prefs) {
        Connection connection = new Connection();
        connection.setHost(host.trim());
        connection.setPort(port);
        connection.setUsername(username.trim());
        connection.setPassword(password == null ? "" : password.trim());
        String allMac = "";
        try {
            allMac = Connection.getMAC();
        } catch (SocketException ignore) {
            // same as the old client: fingerprint without MAC addresses
        }
        connection.setUserIdStr(System.getProperty("user.name") + ":" + System.getProperty("os.name") + ":"
                + (knownUsernames == null ? "" : knownUsernames) + ":" + allMac);
        connection.setProxyType(Connection.ProxyType.NONE);
        connection.setUserData(userData(prefs));
        return connection;
    }

    private static void apply(Steps from, SkipPrioritySteps to) {
        Steps s = from == null ? new Steps() : from;
        to.setUpkeep(s.upkeep);
        to.setDraw(s.draw);
        to.setMain1(s.main1);
        to.setBeforeCombat(s.beforeCombat);
        to.setEndOfCombat(s.endOfCombat);
        to.setMain2(s.main2);
        to.setEndOfTurn(s.endOfTurn);
    }
}
