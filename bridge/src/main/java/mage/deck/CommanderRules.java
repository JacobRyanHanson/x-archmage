package mage.deck;

import java.util.Collections;

/**
 * Archmage bridge: a commander validator's per-card rules, protected in {@link AbstractCommander}. The deck generator
 * filters its card pool and its commander choice by them (archmage.bridge.DeckGeneratorRules). Same package as the
 * validators so the compiler checks every access; each method is the validator's own check.
 */
public final class CommanderRules {

    private CommanderRules() {
    }

    /** banned in the deck (the validator's own checkBanned, which formats like Penny Dreadful override) */
    public static boolean isBanned(AbstractCommander validator, String cardName) {
        try {
            return !validator.checkBanned(Collections.singletonMap(cardName, 1));
        } finally {
            validator.getErrorsList().clear();
        }
    }

    /** banned as a commander */
    public static boolean isBannedAsCommander(AbstractCommander validator, String cardName) {
        return validator.bannedCommander.contains(cardName);
    }
}
