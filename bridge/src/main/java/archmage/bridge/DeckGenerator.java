package archmage.bridge;

import mage.cards.Card;
import mage.cards.decks.Deck;
import mage.cards.decks.DeckCardLists;
import mage.cards.repository.CardCriteria;
import mage.cards.repository.CardInfo;
import mage.cards.repository.ExpansionRepository;
import mage.constants.CardType;
import mage.constants.ColoredManaSymbol;
import mage.constants.SuperType;
import mage.util.RandomUtil;
import org.apache.log4j.Logger;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Generates random card pool and builds a deck.
 * <p>
 * The client's {@code mage.client.deck.generator.DeckGenerator}, with the dialog's getters replaced by
 * {@link Options} (the UI's generator dialog sends them). The old client wrote the deck to a temp .dck file and loaded
 * it back; the UI gets the same cards-only deck directly.
 * <p>
 * Archmage: every deck is legal in the format it was asked for ({@link DeckGeneratorRules}). The card pools and the
 * commander are filtered by the format's rules (banned, sets, copies, colour identity), the deck is checked with the
 * format's validators when done, and the cards they name are left out of another try. A commander deck always has
 * 100 cards and a format deck at least the format's minimum.
 *
 * @author nantuko, Simown, JayDi85
 */
public final class DeckGenerator {

    public static class DeckGeneratorException extends RuntimeException {

        public DeckGeneratorException(String message) {
            super(message);
        }
    }

    /** DeckGeneratorDialog's choices */
    public static final class Options {
        /** a ColorsChooser entry, e.g. "u", "bw", "xx" (x = random color) */
        public String colors = "u";
        /** a ConstructedFormats.getTypes(false) entry */
        public String format = ConstructedFormats.ALL_SETS;
        public int deckSize = 60;
        public boolean singleton;
        public boolean artifacts;
        public boolean nonBasicLands;
        public boolean colorless;
        public boolean commander;
        public boolean advanced;
        public int creaturePercentage = DeckGeneratorPool.DEFAULT_CREATURE_PERCENTAGE;
        public int nonCreaturePercentage = DeckGeneratorPool.DEFAULT_NON_CREATURE_PERCENTAGE;
        public int landPercentage = DeckGeneratorPool.DEFAULT_LAND_PERCENTAGE;
        public DeckGeneratorCMC cmc = DeckGeneratorCMC.Default;
    }

    private static final Logger LOGGER = Logger.getLogger(DeckGenerator.class);

    protected static final int MAX_TRIES = 8196;
    /** whole decks to try before giving up (a try only fails on what the card data can't tell before validation) */
    static final int MAX_ATTEMPTS = 10;

    private static Options genDialog;
    protected static DeckGeneratorPool genPool;
    private static DeckGeneratorRules genRules;
    /** cards a validator rejected in an earlier try */
    private static Set<String> genExcluded;

    private DeckGenerator() {
    }

    /**
     * Builds a deck out of the selected block/set/format (one at a time: the pool is static, as it was).
     *
     * @return the generated deck, named like the old temp file
     */
    public static synchronized DeckCardLists generateDeck(Options options) {
        DeckGeneratorRules rules = new DeckGeneratorRules(options.format, options.commander, options.singleton);
        int deckSize = rules.deckSize(options.deckSize);
        boolean randomColors = options.colors == null || options.colors.toUpperCase(Locale.ENGLISH).contains("X");
        Set<String> excluded = new HashSet<>();
        String lastProblem = null;
        for (int attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
            genDialog = options;
            genRules = rules;
            genExcluded = excluded;
            try {
                Deck deck = buildDeck(deckSize);
                deck.setName("Generated-Deck-" + new SimpleDateFormat("dd-MM-yyyy-hh-mm-ss-SSS").format(new Date()));
                DeckCardLists lists = deck.prepareCardsOnlyDeck();
                DeckGeneratorRules.Verdict verdict = rules.check(lists, deckSize);
                if (verdict.isLegal()) {
                    return lists;
                }
                lastProblem = verdict.toString();
                LOGGER.info("Generated deck isn't legal (try " + attempt + "), trying again without "
                        + verdict.cards + ": " + lastProblem);
                excluded.addAll(verdict.cards);
            } catch (DeckGeneratorException e) {
                // random colours may have no commander in this pool: choose them again; chosen ones won't change
                if (!randomColors) {
                    throw e;
                }
                lastProblem = e.getMessage();
            } finally {
                genDialog = null;
                genPool = null;
                genRules = null;
                genExcluded = null;
            }
        }
        throw new DeckGeneratorException("Can't generate a legal deck for these settings - try again or choose more sets"
                + " and fewer colors (" + lastProblem + ")");
    }

    protected static Deck buildDeck(int deckSize) {
        String selectedColors = genDialog.colors;
        List<ColoredManaSymbol> allowedColors = new ArrayList<>();
        selectedColors = selectedColors != null ? selectedColors.toUpperCase(Locale.ENGLISH) : getRandomColors("X");
        String format = genDialog.format;

        List<String> setsToUse;
        synchronized (ConstructedFormats.class) { // see BridgeService.constructedFormats
            List<String> listed = ConstructedFormats.getSetsByFormat(format);
            setsToUse = listed == null ? null : new ArrayList<>(listed);
        }
        if (setsToUse == null) {
            throw new DeckGeneratorException("Deck sets aren't initialized; please restart client to fix it.");
        }
        if (setsToUse.isEmpty()) {
            // Default to using all sets
            setsToUse = ExpansionRepository.instance.getSetCodes();
        }

        if (selectedColors.contains("X")) {
            selectedColors = getRandomColors(selectedColors);
        }

        for (int i = 0; i < selectedColors.length(); i++) {
            char c = selectedColors.charAt(i);
            allowedColors.add(ColoredManaSymbol.lookup(c));
        }

        return generateDeck(deckSize, allowedColors, setsToUse);
    }

    /**
     * If the user has selected random colors, pick them randomly for the user.
     *
     * @param selectedColors a string of the colors selected.
     * @return a String representation of the new colors chosen.
     */
    private static String getRandomColors(String selectedColors) {

        // Archmage: the five colours only; ColoredManaSymbol also has O (gold), which made a random "colour" with
        // no cards nor basic land (a deck of colourless cards, then a crash looking for its basic lands)
        List<Character> availableColors = new ArrayList<>();
        for (char c : "WUBRG".toCharArray()) {
            availableColors.add(c);
        }

        StringBuilder generatedColors = new StringBuilder();
        int randomColors = 0;
        for (int i = 0; i < selectedColors.length(); i++) {
            char currentColor = selectedColors.charAt(i);
            if (currentColor != 'X') {
                generatedColors.append(currentColor);
                availableColors.remove(Character.valueOf(currentColor));
            } else {
                randomColors++;
            }
        }
        for (int i = 0; i < randomColors && !availableColors.isEmpty(); i++) {
            int index = RandomUtil.nextInt(availableColors.size());
            generatedColors.append(availableColors.remove(index));
        }
        return generatedColors.toString();
    }

    /**
     * Generates all the cards to use in the deck. Adds creatures,
     * non-creatures, lands (including non-basic). Fixes the deck, adjusting for
     * size and color of the cards retrieved.
     *
     * @param deckSize      how big the deck is to generate.
     * @param allowedColors which colors are allowed in the deck.
     * @param setsToUse     which sets to use to retrieve cards for this deck.
     * @return the final deck to use.
     */
    private static Deck generateDeck(int deckSize, List<ColoredManaSymbol> allowedColors, List<String> setsToUse) {
        genPool = new DeckGeneratorPool(deckSize, genDialog.creaturePercentage, genDialog.nonCreaturePercentage,
                genDialog.landPercentage, allowedColors, genDialog.singleton, genDialog.colorless,
                genDialog.commander, genDialog.advanced, genDialog.cmc, genRules, genExcluded);

        final String[] sets = setsToUse.toArray(new String[setsToUse.size()]);

        // Creatures
        final CardCriteria creatureCriteria = colorsCriteria(allowedColors);
        creatureCriteria.setCodes(sets);
        creatureCriteria.notTypes(CardType.LAND);
        creatureCriteria.types(CardType.CREATURE);
        if (!(genDialog.artifacts)) {
            creatureCriteria.notTypes(CardType.ARTIFACT);
        }

        // Non-creatures (sorcery, instant, enchantment, artifact etc.)
        final CardCriteria nonCreatureCriteria = colorsCriteria(allowedColors);
        nonCreatureCriteria.setCodes(sets);
        nonCreatureCriteria.notTypes(CardType.LAND);
        nonCreatureCriteria.notTypes(CardType.CREATURE);
        if (!(genDialog.artifacts)) {
            nonCreatureCriteria.notTypes(CardType.ARTIFACT);
        }

        // Non-basic land
        final CardCriteria nonBasicLandCriteria = new CardCriteria();
        nonBasicLandCriteria.setCodes(sets);
        nonBasicLandCriteria.types(CardType.LAND);
        nonBasicLandCriteria.notSupertypes(SuperType.BASIC);

        // Generate basic land cards
        Map<String, List<CardInfo>> basicLands = DeckGeneratorPool.generateBasicLands(setsToUse);

        // Archmage: the commander is chosen first and kept aside, so trimming the spells can't take it out
        if (genPool.getCommandersCount() > 0) {
            final CardCriteria commanderCriteria = colorsCriteria(allowedColors);
            commanderCriteria.setCodes(sets);
            commanderCriteria.notTypes(CardType.LAND);
            commanderCriteria.types(CardType.CREATURE);
            commanderCriteria.supertypes(SuperType.LEGENDARY);
            if (!(genDialog.artifacts)) {
                commanderCriteria.notTypes(CardType.ARTIFACT);
            }
            DeckGeneratorPool.generateCommander(commanderCriteria);
        }

        DeckGeneratorPool.generateSpells(creatureCriteria, genPool.getCreatureCount());
        DeckGeneratorPool.generateSpells(nonCreatureCriteria, genPool.getNonCreatureCount());
        DeckGeneratorPool.generateLands(genDialog.nonBasicLands, nonBasicLandCriteria, basicLands);

        // Reconstructs the final deck and adjusts for Math rounding and/or missing cards
        return genPool.getDeck();
    }

    /**
     * Archmage: spells of one of the deck's colours, or colourless. The pool keeps only cards whose colour identity
     * is inside the deck's colours (DeckGeneratorPool.isValidSpellCard), and a card's colours are part of its
     * identity, so this only spares reading the cards that would be thrown away: an All Sets pool read took seconds.
     */
    private static CardCriteria colorsCriteria(List<ColoredManaSymbol> allowedColors) {
        return new CardCriteria()
                .white(allowedColors.contains(ColoredManaSymbol.W))
                .blue(allowedColors.contains(ColoredManaSymbol.U))
                .black(allowedColors.contains(ColoredManaSymbol.B))
                .red(allowedColors.contains(ColoredManaSymbol.R))
                .green(allowedColors.contains(ColoredManaSymbol.G))
                .colorless(true);
    }

    /**
     * Once any non-basic lands are added, add basic lands until the deck is
     * filled.
     *
     * @param landsNeeded how many remaining lands are needed.
     * @param percentage  the percentage needed for each color in the final deck.
     * @param count       how many of each color can be produced by non-basic lands.
     * @param basicLands  list of information about basic lands from the
     *                    database.
     */
    static void addBasicLands(int landsNeeded, Map<String, Double> percentage, Map<String, Integer> count,
                              Map<String, List<CardInfo>> basicLands) {
        int colorTotal = 0;
        // Archmage: never a colour outside the deck's (was always U), which a commander's identity forbids
        ColoredManaSymbol colorToAdd = genPool.getAllowedColors().get(0);

        // Add up the totals for all colors, to keep track of the percentage a color is.
        for (Map.Entry<String, Integer> c : count.entrySet()) {
            colorTotal += c.getValue();
        }

        // Keep adding basic lands until we fill the deck
        while (landsNeeded > 0) {

            double minPercentage = Integer.MIN_VALUE;

            for (ColoredManaSymbol color : ColoredManaSymbol.values()) {
                // What percentage of this color is requested
                double neededPercentage = percentage.get(color.toString());
                // If there is a 0% need for basic lands of this color, skip it
                if (neededPercentage <= 0) {
                    continue;
                }
                int currentCount = count.get(color.toString());
                double thisPercentage = 0.0;
                // Calculate the percentage of lands so far that produce this color
                if (currentCount > 0) {
                    thisPercentage = (currentCount / (double) colorTotal) * 100.0;
                }
                // Check if the color is the most "needed" (highest percentage) we have seen so far
                if (neededPercentage - thisPercentage > minPercentage) {
                    // Put this color land forward to be added
                    colorToAdd = color;
                    minPercentage = (neededPercentage - thisPercentage);
                }
            }
            genPool.addCard(getBasicLand(colorToAdd, basicLands));
            count.put(colorToAdd.toString(), count.get(colorToAdd.toString()) + 1);
            colorTotal++;
            landsNeeded--;
        }
    }

    /**
     * Return a random basic land of the chosen color.
     *
     * @param color      the color the basic land should produce.
     * @param basicLands list of information about basic lands from the
     *                   database.
     * @return a single basic land that produces the color needed.
     */
    private static Card getBasicLand(ColoredManaSymbol color, Map<String, List<CardInfo>> basicLands) {
        String landName = DeckGeneratorPool.getBasicLandName(color.toString());
        List<CardInfo> basicLandsInfo = basicLands.get(landName);
        return basicLandsInfo.get(RandomUtil.nextInt(basicLandsInfo.size())).createMockCard().copy();
    }
}
