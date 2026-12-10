
package mage.game;

import mage.players.Player;
import mage.players.PlayerType;

import java.io.Serializable;

/**
 *
 * @author BetaSteward_at_googlemail.com
 */
public class Seat implements Serializable {

//    private static final Logger logger = Logger.getLogger(Seat.class);
    private PlayerType playerType;
    private Player player;

    public Seat(PlayerType playerType) {
        this.playerType = playerType;
    }

    public PlayerType getPlayerType() {
        return playerType;
    }

    public void setPlayerType(PlayerType playerType) {
        boolean changed = this.playerType != playerType;
        this.playerType = playerType;
        if (changed) {
            ArchmageLobbySignal.changed(); // Archmage: the lobby shows the seats; it is rebuilt on change
        }
    }

    public Player getPlayer() {
        return player;
    }

    public void setPlayer(Player player) {
        boolean changed = this.player != player;
        this.player = player;
        if (changed) {
            ArchmageLobbySignal.changed(); // Archmage: the lobby shows the seats; it is rebuilt on change
        }
    }

}
