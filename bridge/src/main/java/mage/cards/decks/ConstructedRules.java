package mage.cards.decks;

import mage.cards.Card;

/**
 * Archmage bridge: a constructed validator's per-card rules, which the engine keeps protected inside
 * {@link Constructed#validate}. The deck generator filters its card pool by them (archmage.bridge.DeckGeneratorRules)
 * so a generated deck is built legal rather than only checked afterwards. Same package as the validators so the
 * compiler checks every access; each method is the validator's own check, nothing re-implemented.
 */
public final class ConstructedRules {

    private ConstructedRules() {
    }

    /** on the format's banned list */
    public static boolean isBanned(Constructed validator, String cardName) {
        return validator.banned.contains(cardName);
    }

    /** how many copies the format allows (restricted cards one; the "any number of" cards and basics more) */
    public static int maxCopies(Constructed validator, String cardName, int formatCopies) {
        return validator.restricted.contains(cardName) ? 1 : DeckValidator.getMaxCopies(cardName, formatCopies);
    }

    /** this printing, or else another printing of the card, is from one of the format's sets (Constructed.validate) */
    public static boolean isSetLegal(Constructed validator, Card card) {
        if (validator.isSetAllowed(card.getExpansionSetCode())) {
            return true;
        }
        try {
            return validator.legalSets(card);
        } finally {
            validator.getErrorsList().clear();
        }
    }

    /** printed at one of the format's rarities, if it has any (Constructed.validate) */
    public static boolean isRarityLegal(Constructed validator, Card card) {
        if (validator.rarities.isEmpty() || validator.rarities.contains(card.getRarity())) {
            return true;
        }
        try {
            return validator.legalRarity(card);
        } finally {
            validator.getErrorsList().clear();
        }
    }
}
