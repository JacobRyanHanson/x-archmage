package archmage.bridge;

import mage.ObjectColor;
import mage.cards.Card;
import mage.cards.decks.Constructed;
import mage.cards.decks.ConstructedRules;
import mage.cards.decks.Deck;
import mage.cards.decks.DeckCardInfo;
import mage.cards.decks.DeckCardLists;
import mage.cards.decks.DeckValidator;
import mage.cards.decks.DeckValidatorError;
import mage.deck.AbstractCommander;
import mage.deck.Commander;
import mage.deck.CommanderRules;
import mage.deck.Extended;
import mage.deck.Frontier;
import mage.deck.Historic;
import mage.deck.Legacy;
import mage.deck.Modern;
import mage.deck.Pioneer;
import mage.deck.Standard;
import mage.deck.Vintage;
import mage.game.GameException;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Supplier;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * The format a generated deck must be legal in, and its rules. Archmage addition: the client's generator only took
 * the chosen entry's sets, so a "Standard" deck could hold Standard's banned cards and a commander deck cards outside
 * its commander's colour identity. The generator asks this for each candidate card and checks the finished deck with
 * the engine's validators (the deck editor's Legality panel); see {@link DeckGenerator#generateDeck}.
 * <p>
 * The format entries of the generator's list map to their validators; a set, a block, all sets, joke or custom sets
 * are card pools, not formats, and only keep the generator's own limits (deck size, 4 copies, singleton). The
 * Commander switch adds the Commander validator to whatever the entry asks.
 */
final class DeckGeneratorRules {

    /** ConstructedFormats' format entries and the validators a deck from each must pass */
    private static final Map<String, List<Supplier<DeckValidator>>> FORMAT_VALIDATORS = Map.of(
            ConstructedFormats.STANDARD, List.of(Standard::new),
            ConstructedFormats.EXTENDED, List.of(Extended::new),
            ConstructedFormats.FRONTIER, List.of(Frontier::new),
            ConstructedFormats.PIONEER, List.of(Pioneer::new),
            ConstructedFormats.MODERN, List.of(Modern::new),
            // one entry for both formats: Legacy's banned list, Vintage's restricted list
            ConstructedFormats.VINTAGE_LEGACY, List.of(Vintage::new, Legacy::new),
            ConstructedFormats.HISTORIC, List.of(Historic::new));

    /** the generator's deck sizes (DeckGeneratorPool's mana curves exist for these only) */
    private static final int[] DECK_SIZES = {40, 60, 100};
    static final int COMMANDER_DECK_SIZE = 100;

    private final List<Supplier<DeckValidator>> suppliers = new ArrayList<>();
    /** validator instances used to ask about single cards (their error lists get cleared after each question) */
    private final List<DeckValidator> probes = new ArrayList<>();
    private final boolean commander;
    private final boolean singleton;
    private final Map<String, Boolean> allowedPrintings = new HashMap<>();
    private final Map<String, Integer> maxCopies = new HashMap<>();

    DeckGeneratorRules(String format, boolean commander, boolean singleton) {
        this.commander = commander;
        this.singleton = singleton || commander;
        suppliers.addAll(FORMAT_VALIDATORS.getOrDefault(format, List.of()));
        if (commander) {
            suppliers.add(Commander::new);
        }
        suppliers.forEach(s -> probes.add(s.get()));
    }

    boolean isCommander() {
        return commander;
    }

    /** the formats' names, e.g. "Constructed - Standard, Commander", or the empty string for a card pool */
    String formatNames() {
        return probes.stream().map(DeckValidator::getName).collect(Collectors.joining(", "));
    }

    /**
     * The deck size to generate: a commander deck has exactly 100 cards; a format with a minimum (60 for constructed)
     * gets the smallest generator size that reaches it; a card pool keeps the chosen size.
     */
    int deckSize(int requested) {
        if (commander) {
            return COMMANDER_DECK_SIZE;
        }
        int min = probes.stream().mapToInt(DeckValidator::getDeckMinSize).max().orElse(0);
        for (int size : DECK_SIZES) {
            if (size >= requested && size >= min) {
                return size;
            }
        }
        return DECK_SIZES[DECK_SIZES.length - 1];
    }

    /** the generator's sizes that {@link #deckSize} keeps as they are for this format */
    static List<Integer> allowedDeckSizes(String format, boolean commander) {
        DeckGeneratorRules rules = new DeckGeneratorRules(format, commander, false);
        List<Integer> sizes = new ArrayList<>();
        for (int size : DECK_SIZES) {
            if (rules.deckSize(size) == size) {
                sizes.add(size);
            }
        }
        return sizes;
    }

    /** the card (this printing) may be in the deck: not banned, from a legal set, at a legal rarity, not extra-deck */
    boolean allows(Card card) {
        if (card.isExtraDeckCard()) {
            // attractions and the like don't count as deck cards: they'd leave the deck short
            return false;
        }
        return allowedPrintings.computeIfAbsent(card.getName() + '|' + card.getExpansionSetCode(), k -> {
            for (DeckValidator probe : probes) {
                if (probe instanceof AbstractCommander) {
                    if (CommanderRules.isBanned((AbstractCommander) probe, card.getName())) {
                        return false;
                    }
                } else if (probe instanceof Constructed && ConstructedRules.isBanned((Constructed) probe, card.getName())) {
                    return false;
                }
                if (probe instanceof Constructed) {
                    Constructed constructed = (Constructed) probe;
                    if (!ConstructedRules.isSetLegal(constructed, card) || !ConstructedRules.isRarityLegal(constructed, card)) {
                        return false;
                    }
                }
            }
            return true;
        });
    }

    /** how many copies of the card the deck may hold: the generator's 4 (or 1 for singleton) and every format's limit */
    int maxCopies(String cardName) {
        return maxCopies.computeIfAbsent(cardName, name -> {
            int copies = singleton ? 1 : 4;
            for (DeckValidator probe : probes) {
                if (probe instanceof AbstractCommander) {
                    copies = Math.min(copies, ConstructedRules.maxCopies((Constructed) probe, name, 1));
                } else if (probe instanceof Constructed) {
                    copies = Math.min(copies, ConstructedRules.maxCopies((Constructed) probe, name, 4));
                }
            }
            return copies;
        });
    }

    /** the card may be the commander (it must also be a legendary creature of the deck's colours) */
    boolean allowsCommander(Card card) {
        for (DeckValidator probe : probes) {
            if (probe instanceof AbstractCommander && CommanderRules.isBannedAsCommander((AbstractCommander) probe, card.getName())) {
                return false;
            }
        }
        return true;
    }

    /**
     * A commander deck's cards must stay inside the commander's colour identity: lands too (the generator only
     * checks the colours a land taps for).
     */
    boolean fitsColorIdentity(Card card, Set<String> colors) {
        if (!commander) {
            return true;
        }
        for (ObjectColor color : card.getColorIdentity().getColors()) {
            if (!colors.contains(color.toString())) {
                return false;
            }
        }
        return true;
    }

    /** What the validators said about a finished deck. */
    static final class Verdict {
        final List<String> errors = new ArrayList<>();
        /** the cards the errors name: the generator leaves them out of its next try */
        final Set<String> cards = new LinkedHashSet<>();

        boolean isLegal() {
            return errors.isEmpty();
        }

        @Override
        public String toString() {
            return String.join("; ", errors);
        }
    }

    /**
     * Checks a generated deck as the deck editor's Legality panel does (real cards, every validator of the format),
     * plus the generator's own promises: the exact size and the copy limits.
     */
    Verdict check(DeckCardLists lists, int deckSize) {
        Verdict verdict = new Verdict();
        int size = lists.getCards().size() + lists.getSideboard().size();
        if (size != deckSize) {
            verdict.errors.add("Deck - has " + size + " cards instead of " + deckSize);
        }
        int expectedSideboard = commander ? 1 : 0;
        if (lists.getSideboard().size() != expectedSideboard) {
            verdict.errors.add("Sideboard - has " + lists.getSideboard().size() + " cards instead of " + expectedSideboard);
        }
        Map<String, Integer> counts = new HashMap<>();
        Stream.concat(lists.getCards().stream(), lists.getSideboard().stream())
                .map(DeckCardInfo::getCardName)
                .forEach(name -> counts.merge(name, 1, Integer::sum));
        counts.forEach((name, count) -> {
            if (count > maxCopies(name) && !DeckValidator.ALL_BASIC_LAND_NAMES.contains(name)) {
                verdict.errors.add(name + " - " + count + " copies");
                verdict.cards.add(name);
            }
        });
        Deck deck;
        try {
            deck = Deck.load(lists, true, false);
        } catch (GameException e) {
            verdict.errors.add("Deck - can't load: " + e.getMessage());
            return verdict;
        }
        if (deck.getCards().size() + deck.getSideboard().size() != size) {
            verdict.errors.add("Deck - only " + (deck.getCards().size() + deck.getSideboard().size()) + " of " + size + " cards load");
        }
        for (Supplier<DeckValidator> supplier : suppliers) {
            DeckValidator validator = supplier.get();
            if (!validator.validate(deck)) {
                for (DeckValidatorError error : validator.getErrorsListSorted()) {
                    verdict.errors.add(validator.getShortName() + ": " + error.getGroup() + " - " + error.getMessage());
                    if (error.getCardName() != null) {
                        verdict.cards.add(error.getCardName());
                    }
                }
            }
        }
        return verdict;
    }
}
