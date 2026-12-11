package mage.game.mulligan;

import mage.game.Game;
import mage.game.GameImpl;
import mage.game.events.GameEvent;
import mage.players.Player;

import java.io.Serializable;
import java.util.*;

public abstract class Mulligan implements Serializable {

    protected final int freeMulligans;
    protected final Map<UUID, Integer> usedFreeMulligans = new HashMap<>();

    Mulligan(int freeMulligans) {
        this.freeMulligans = freeMulligans;
    }

    Mulligan(final Mulligan mulligan) {
        super();
        this.freeMulligans = mulligan.freeMulligans;
        this.usedFreeMulligans.putAll(mulligan.usedFreeMulligans);
    }

    public void executeMulliganPhase(Game game, int startingHandSize) {
        /*
         * 103.4. Each player draws a number of cards equal to their starting hand size,
         * which is normally seven. (Some effects can modify a player’s starting hand size.)
         * A player who is dissatisfied with their initial hand may take a mulligan. First
         * the starting player declares whether they will take a mulligan. Then each other
         * player in turn order does the same. Once each player has made a declaration, all
         * players who decided to take mulligans do so at the same time. To take a mulligan,
         * a player shuffles their hand back into their library, then draws a new hand of one
         * fewer cards than they had before. If a player kept their hand of cards, those cards
         * become the player’s opening hand, and that player may not take any further mulligans.
         * This process is then repeated until no player takes a mulligan. (Note that if a
         * player’s hand size reaches zero cards, that player must keep that hand.)
         */
        // Archmage: where players can be asked ahead (Player.askMulligan), each decides on their own, as often as they
        // like, without waiting for the others (executeIndependently); otherwise (AI only, tests) as below
        if (executeIndependently(game)) {
            return;
        }
        List<UUID> keepPlayers = new ArrayList<>();
        List<UUID> mulliganPlayers = new ArrayList<>();
        do {
            mulliganPlayers.clear();
            for (UUID playerId : game.getState().getPlayerList(game.getStartingPlayerId())) {
                if (!keepPlayers.contains(playerId)) {
                    Player player = game.getPlayer(playerId);
                    boolean keep = true;
                    while (true) {
                        if (!canTakeMulligan(game, player)) {
                            break;
                        }
                        GameEvent event = new GameEvent(GameEvent.EventType.CAN_TAKE_MULLIGAN, null, null, playerId);
                        if (!game.replaceEvent(event)) {
                            game.fireEvent(event);
                            game.getState().setChoosingPlayerId(playerId);
                            if (player.chooseMulligan(game)) {
                                keep = false;
                            }
                            break;
                        }
                    }
                    if (keep) {
                        game.endMulligan(player.getId());
                        keepPlayers.add(playerId);
                        game.informPlayers(player.getLogName() + " keeps hand");
                    } else {
                        mulliganPlayers.add(playerId);
                        game.informPlayers(player.getLogName() + " decides to take mulligan");
                    }
                }
            }
            for (UUID mulliganPlayerId : mulliganPlayers) {
                mulligan(game, mulliganPlayerId);
            }
            game.saveState(false);
        } while (!mulliganPlayers.isEmpty());
    }

    /**
     * Archmage: answers to mulligan questions asked ahead (Player.askMulligan) wake the game thread waiting in
     * executeIndependently.
     */
    private static final Object ANSWERS = new Object();

    /** Archmage: a player answered a mulligan question asked ahead (HumanPlayer calls it) */
    public static void answerGiven() {
        synchronized (ANSWERS) {
            ANSWERS.notifyAll();
        }
    }

    /**
     * Archmage: every player still deciding is asked at once, and each answer is taken as it comes: a player who takes
     * a mulligan draws the new hand and is asked again at once, while the others go on deciding. The cards owed for
     * mulligans (endMulligan) are put on the bottom once everyone has kept, in turn order, so nobody's choice holds up
     * another player's mulligans. False, having done nothing, when no player can be asked ahead.
     */
    private boolean executeIndependently(Game game) {
        List<UUID> order = game.getState().getPlayerList(game.getStartingPlayerId());
        List<UUID> deciding = new ArrayList<>();
        for (UUID playerId : order) {
            Player player = game.getPlayer(playerId);
            if (player != null && canTakeMulligan(game, player)) {
                deciding.add(playerId);
            }
        }
        boolean asked = false;
        for (UUID playerId : deciding) {
            asked |= game.getPlayer(playerId).askMulligan(game);
        }
        if (!asked) {
            return false;
        }
        Set<UUID> kept = new HashSet<>();
        for (UUID playerId : order) {
            if (!deciding.contains(playerId) && game.getPlayer(playerId) != null) {
                kept.add(playerId);
                game.informPlayers(game.getPlayer(playerId).getLogName() + " keeps hand");
            }
        }
        while (!deciding.isEmpty()) {
            UUID playerId = nextAnswer(game, deciding);
            if (playerId == null) {
                return true; // the game ended
            }
            Player player = game.getPlayer(playerId);
            boolean takes = false;
            if (player != null && !player.hasLeft() && canTakeMulligan(game, player)) {
                GameEvent event = new GameEvent(GameEvent.EventType.CAN_TAKE_MULLIGAN, null, null, playerId);
                if (!game.replaceEvent(event)) {
                    game.fireEvent(event);
                    game.getState().setChoosingPlayerId(playerId);
                    takes = player.chooseMulligan(game);
                }
            }
            if (player == null || player.hasLeft()) {
                deciding.remove(playerId);
            } else if (takes) {
                game.informPlayers(player.getLogName() + " decides to take mulligan");
                mulligan(game, playerId);
                game.saveState(false);
                // asked again at once with the new hand, unless there's no mulligan left to take
                if (!canTakeMulligan(game, player) || !player.askMulligan(game)) {
                    deciding.remove(playerId);
                    kept.add(playerId);
                    game.informPlayers(player.getLogName() + " keeps hand");
                }
            } else {
                deciding.remove(playerId);
                kept.add(playerId);
                game.informPlayers(player.getLogName() + " keeps hand");
            }
        }
        for (UUID playerId : order) {
            if (kept.contains(playerId)) {
                game.endMulligan(playerId);
            }
        }
        game.saveState(false);
        return true;
    }

    /**
     * Archmage: the first player (in turn order) among `deciding` whose answer has come, waiting for one; conceding
     * players leave meanwhile. Null once the game has ended.
     */
    private UUID nextAnswer(Game game, List<UUID> deciding) {
        while (true) {
            if (game instanceof GameImpl) {
                ((GameImpl) game).checkConcede();
            }
            if (game.hasEnded()) {
                return null;
            }
            for (UUID playerId : deciding) {
                Player player = game.getPlayer(playerId);
                if (player == null || player.hasLeft() || player.isMulliganAnswered(game)) {
                    return playerId;
                }
            }
            synchronized (ANSWERS) {
                try {
                    // woken by an answer (answerGiven); now and then anyway, to see to concedes
                    ANSWERS.wait(250);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    return null;
                }
            }
        }
    }

    public abstract int mulliganDownTo(Game game, UUID playerId);

    public abstract void mulligan(Game game, UUID playerId);

    public abstract void endMulligan(Game game, UUID playerId);

    public abstract Mulligan copy();

    public boolean canTakeMulligan(Game game, Player player) {
        return !player.getHand().isEmpty();
    }

    public int getFreeMulligans() {
        return freeMulligans;
    }

    public void drawHand(int numCards, Player player, Game game){
        player.drawCards(numCards, null, game);

        // default hand sorting
        player.getHand().sortCards(game, new MulliganDefaultHandSorter());
    }
}
