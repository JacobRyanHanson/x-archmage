package archmage.bridge;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Random;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import mage.cards.decks.Deck;
import mage.cards.decks.DeckCardInfo;
import mage.cards.decks.DeckCardLists;
import mage.cards.decks.DeckValidator;
import mage.cards.repository.CardRepository;
import mage.cards.repository.CardScanner;
import mage.deck.Commander;
import mage.deck.Extended;
import mage.deck.Frontier;
import mage.deck.Historic;
import mage.deck.Legacy;
import mage.deck.Modern;
import mage.deck.Pioneer;
import mage.deck.Standard;
import mage.deck.Vintage;
import mage.util.RandomUtil;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestFactory;

/**
 * The deck editor's Generate button must only ever make decks that are legal in the format they were asked for.
 * Generates decks for every format the generator dialog offers (plus a sample of its set and block entries), every
 * colour choice of its ColorsChooser (random ones too), every deck size, with and without a commander, with the
 * dialog's switches varied, and checks each one with the engine's own deck validators: the same ones the deck
 * editor's Legality panel runs.
 * <p>
 * Needs the card database: like the engine's tests it is built (or brought up to date) in {@code bridge/db} by
 * {@link CardScanner#scan()}; a copy of an existing {@code db/cards.h2.mv.db} there makes the first run fast.
 */
class DeckGeneratorLegalityTest {

    /** ui/src/features/deckeditor/deckGenerator.ts COLOR_CHOICES */
    private static final List<String> COLOR_CHOICES = List.of(
            "u", "r", "b", "g", "w", "x",
            "bu", "bg", "br", "bw", "ug", "ur", "uw", "gr", "gw", "rw", "xx",
            "bur", "buw", "bug", "brg", "brw", "bgw", "wur", "wug", "wrg", "rgu", "xxx");
    /** deckGenerator.ts DECK_SIZES */
    private static final int[] DECK_SIZES = {40, 60, 100};
    private static final List<String> FORMATS = List.of(
            ConstructedFormats.ALL_SETS, ConstructedFormats.STANDARD, ConstructedFormats.EXTENDED,
            ConstructedFormats.FRONTIER, ConstructedFormats.PIONEER, ConstructedFormats.MODERN,
            ConstructedFormats.VINTAGE_LEGACY, ConstructedFormats.HISTORIC, ConstructedFormats.JOKE,
            ConstructedFormats.CUSTOM);
    /**
     * Formats big enough that every colour choice must give a commander deck: a legendary creature of every one, two
     * and three colour combination. Standard's sets rotate, so it may lack one some day; joke and custom sets aren't
     * Commander-legal at all (so those decks must be refused, never made illegal).
     */
    private static final List<String> BIG_FORMATS = List.of(
            ConstructedFormats.ALL_SETS, ConstructedFormats.EXTENDED, ConstructedFormats.FRONTIER,
            ConstructedFormats.PIONEER, ConstructedFormats.MODERN, ConstructedFormats.VINTAGE_LEGACY,
            ConstructedFormats.HISTORIC);
    private static final String[] CMC = {"Low", "Default", "High"};

    @BeforeAll
    static void cardDatabase() {
        CardScanner.scan();
        synchronized (ConstructedFormats.class) {
            ConstructedFormats.buildLists();
        }
    }

    /** the validators a deck generated for this dialog choice must pass (the test's own, independent mapping) */
    private static List<DeckValidator> oracle(String format, boolean commander) {
        List<DeckValidator> validators = new ArrayList<>();
        switch (format) {
            case ConstructedFormats.STANDARD -> validators.add(new Standard());
            case ConstructedFormats.EXTENDED -> validators.add(new Extended());
            case ConstructedFormats.FRONTIER -> validators.add(new Frontier());
            case ConstructedFormats.PIONEER -> validators.add(new Pioneer());
            case ConstructedFormats.MODERN -> validators.add(new Modern());
            case ConstructedFormats.VINTAGE_LEGACY -> {
                validators.add(new Vintage());
                validators.add(new Legacy());
            }
            case ConstructedFormats.HISTORIC -> validators.add(new Historic());
            default -> {
                // a set, a block, all sets, joke or custom sets: a card pool, not a format
            }
        }
        if (commander) {
            validators.add(new Commander());
        }
        return validators;
    }

    private record Case(String format, String colors, int deckSize, boolean commander, long seed) {
    }

    private static DeckGenerator.Options options(Case c) {
        Random r = new Random(c.seed);
        DeckGenerator.Options o = new DeckGenerator.Options();
        o.format = c.format;
        o.colors = c.colors;
        o.deckSize = c.deckSize;
        o.commander = c.commander;
        o.singleton = r.nextInt(3) == 0;
        o.artifacts = r.nextBoolean();
        o.nonBasicLands = r.nextBoolean();
        o.colorless = r.nextBoolean();
        o.advanced = r.nextInt(3) == 0;
        if (o.advanced) {
            o.cmc = DeckGeneratorCMC.valueOf(CMC[r.nextInt(CMC.length)]);
            // the dialog's sliders always add up to 100
            o.landPercentage = 30 + r.nextInt(21);
            o.creaturePercentage = r.nextInt(100 - o.landPercentage + 1);
            o.nonCreaturePercentage = 100 - o.landPercentage - o.creaturePercentage;
        }
        return o;
    }

    /** what the generator is expected to make: a commander deck has 100 cards, a constructed one at least 60 */
    private static int expectedSize(Case c, List<DeckValidator> validators) {
        if (c.commander) {
            return 100;
        }
        int min = validators.stream().mapToInt(DeckValidator::getDeckMinSize).max().orElse(0);
        return c.deckSize >= min ? c.deckSize : 60;
    }

    /** every problem with one generated deck; empty when it is legal */
    private static List<String> problems(Case c, DeckGenerator.Options o, DeckCardLists lists) throws Exception {
        List<String> problems = new ArrayList<>();
        List<DeckValidator> validators = oracle(c.format, c.commander);
        int size = lists.getCards().size() + lists.getSideboard().size();
        int expected = expectedSize(c, validators);
        if (size != expected) {
            problems.add("size " + size + " (main " + lists.getCards().size() + ", sideboard "
                    + lists.getSideboard().size() + "), expected " + expected);
        }
        if (c.commander != (lists.getSideboard().size() == 1) || !c.commander && !lists.getSideboard().isEmpty()) {
            problems.add("sideboard " + lists.getSideboard().size());
        }
        // the generator's own limits: 4 copies, 1 in a singleton or commander deck (basic lands are free)
        int maxCopies = o.singleton || o.commander ? 1 : 4;
        Map<String, Integer> counts = new HashMap<>();
        Stream.concat(lists.getCards().stream(), lists.getSideboard().stream())
                .map(DeckCardInfo::getCardName)
                .forEach(name -> counts.merge(name, 1, Integer::sum));
        counts.forEach((name, n) -> {
            if (n > maxCopies && !DeckValidator.ALL_BASIC_LAND_NAMES.contains(name)) {
                problems.add(n + "x " + name);
            }
        });
        // the deck editor's Legality panel: real cards (DeckLegalityPanel.validateDeck)
        Deck deck = Deck.load(lists, true, false);
        if (deck.getCards().size() + deck.getSideboard().size() != size) {
            problems.add("only " + (deck.getCards().size() + deck.getSideboard().size()) + " of " + size + " cards load");
        }
        for (DeckValidator validator : validators) {
            if (!validator.validate(deck)) {
                problems.add(validator.getName() + ": " + validator.getErrorsListSorted().stream()
                        .map(e -> e.getGroup() + " - " + e.getMessage())
                        .collect(Collectors.joining("; ")));
            }
        }
        return problems;
    }

    /** what a group of cases gave: the failures (one line each, with what reproduces them) and the refusals */
    private static final class Outcome {
        final List<String> failures = new ArrayList<>();
        final List<String> refusals = new ArrayList<>();
        int legal;
    }

    private static Outcome run(List<Case> cases, boolean mustGenerate) {
        Outcome outcome = new Outcome();
        for (Case c : cases) {
            DeckGenerator.Options o = options(c);
            RandomUtil.setSeed(c.seed);
            String what = String.format(Locale.ROOT, "%s colors=%s size=%d commander=%s singleton=%s artifacts=%s "
                            + "nonBasicLands=%s colorless=%s advanced=%s seed=%d",
                    c.format, c.colors, c.deckSize, c.commander, o.singleton, o.artifacts, o.nonBasicLands,
                    o.colorless, o.advanced, c.seed);
            try {
                DeckCardLists lists = DeckGenerator.generateDeck(o);
                List<String> problems = problems(c, o, lists);
                if (problems.isEmpty()) {
                    outcome.legal++;
                } else {
                    outcome.failures.add("ILLEGAL " + what + "\n      " + String.join("\n      ", problems));
                }
            } catch (DeckGenerator.DeckGeneratorException e) {
                // a clear "can't be done" (e.g. no legendary creature of these exact colours in a small pool)
                outcome.refusals.add(what + ": " + e.getMessage());
                if (mustGenerate) {
                    outcome.failures.add("REFUSED " + what + ": " + e.getMessage());
                }
            } catch (Exception e) {
                outcome.failures.add("CRASHED " + what + ": " + e + Stream.of(e.getStackTrace()).limit(8)
                        .map(f -> "\n      at " + f).collect(Collectors.joining()));
            }
        }
        return outcome;
    }

    private static DynamicTest group(String name, List<Case> cases, boolean mustGenerate) {
        return DynamicTest.dynamicTest(name + " (" + cases.size() + " decks)", () -> {
            // -Ddeckgen.only=<regex> runs only the matching groups (e.g. to reproduce one failure quickly)
            Assumptions.assumeTrue(name.matches(System.getProperty("deckgen.only", ".*")), "not selected");
            long start = System.nanoTime();
            Outcome outcome = run(cases, mustGenerate);
            System.out.printf(Locale.ROOT, "[deck generator] %s: %d decks, %d legal, %d refused, %d failed, %.1f s%n",
                    name, cases.size(), outcome.legal, outcome.refusals.size(), outcome.failures.size(),
                    (System.nanoTime() - start) / 1e9);
            outcome.refusals.forEach(r -> System.out.println("    refused: " + r));
            assertThat(outcome.failures).as(name + ": " + outcome.failures.size() + " of " + cases.size()
                    + " decks failed:\n  " + String.join("\n  ", outcome.failures)).isEmpty();
        });
    }

    /** every format × every colour choice, the deck sizes taking turns; with and without a commander */
    @TestFactory
    Stream<DynamicTest> everyFormatAndColor() {
        List<DynamicTest> tests = new ArrayList<>();
        long seed = 1;
        for (String format : FORMATS) {
            for (boolean commander : new boolean[]{false, true}) {
                List<Case> cases = new ArrayList<>();
                for (int i = 0; i < COLOR_CHOICES.size(); i++) {
                    cases.add(new Case(format, COLOR_CHOICES.get(i), DECK_SIZES[i % DECK_SIZES.length], commander, seed++));
                }
                // without a commander every format entry has cards of every colour
                boolean mustGenerate = !commander || BIG_FORMATS.contains(format);
                tests.add(group(format + (commander ? " + commander" : ""), cases, mustGenerate));
            }
        }
        return tests.stream();
    }

    /** every deck size with one, two and three colours, for the formats people use most */
    @TestFactory
    Stream<DynamicTest> everyDeckSize() {
        List<DynamicTest> tests = new ArrayList<>();
        long seed = 10_000;
        for (String format : List.of(ConstructedFormats.ALL_SETS, ConstructedFormats.STANDARD,
                ConstructedFormats.MODERN, ConstructedFormats.VINTAGE_LEGACY)) {
            for (boolean commander : new boolean[]{false, true}) {
                List<Case> cases = new ArrayList<>();
                for (int size : DECK_SIZES) {
                    for (String colors : List.of("g", "wu", "xxx")) {
                        cases.add(new Case(format, colors, size, commander, seed++));
                    }
                }
                tests.add(group(format + (commander ? " + commander" : "") + " sizes", cases,
                        !commander || BIG_FORMATS.contains(format)));
            }
        }
        return tests.stream();
    }

    /** the dialog also lists every set and block: a sample of them, with random colours */
    @TestFactory
    Stream<DynamicTest> setsAndBlocks() {
        List<String> types;
        synchronized (ConstructedFormats.class) {
            types = ConstructedFormats.getTypes().stream().filter(t -> !t.startsWith("- ")).toList();
        }
        Random r = new Random(42);
        List<String> sample = new ArrayList<>();
        types.stream().filter(t -> t.startsWith("* ")).limit(3).forEach(sample::add);
        for (int i = 0; i < 9; i++) {
            sample.add(types.get(r.nextInt(types.size())));
        }
        List<DynamicTest> tests = new ArrayList<>();
        long seed = 20_000;
        for (String format : sample) {
            List<Case> cases = new ArrayList<>();
            for (String colors : List.of("x", "xx", "xxx")) {
                for (boolean commander : new boolean[]{false, true}) {
                    cases.add(new Case(format, colors, DECK_SIZES[(int) (seed % DECK_SIZES.length)], commander, seed++));
                }
            }
            tests.add(group(format, cases, false));
        }
        return tests.stream();
    }

    private static mage.cards.Card mock(String name) {
        return CardRepository.instance.findCards(name).get(0).createMockCard();
    }

    /** the pool filter asks the validators themselves: banned, restricted, singleton, deck sizes */
    @Test
    void rulesFollowTheValidators() {
        DeckGeneratorRules eternal = new DeckGeneratorRules(ConstructedFormats.VINTAGE_LEGACY, false, false);
        assertThat(eternal.allows(mock("Black Lotus"))).as("banned in Legacy").isFalse();
        assertThat(eternal.allows(mock("Brainstorm"))).isTrue();
        assertThat(eternal.maxCopies("Brainstorm")).as("restricted in Vintage").isEqualTo(1);
        assertThat(eternal.maxCopies("Lightning Bolt")).isEqualTo(4);
        assertThat(eternal.deckSize(40)).isEqualTo(60);
        assertThat(eternal.deckSize(100)).isEqualTo(100);

        DeckGeneratorRules commander = new DeckGeneratorRules(ConstructedFormats.ALL_SETS, true, false);
        assertThat(commander.allows(mock("Griselbrand"))).as("banned in Commander").isFalse();
        assertThat(commander.allows(mock("Sol Ring"))).isTrue();
        assertThat(commander.maxCopies("Lightning Bolt")).isEqualTo(1);
        assertThat(commander.deckSize(40)).isEqualTo(100);
        assertThat(commander.fitsColorIdentity(mock("Lightning Bolt"), java.util.Set.of("G"))).isFalse();
        assertThat(commander.fitsColorIdentity(mock("Llanowar Elves"), java.util.Set.of("G"))).isTrue();

        DeckGeneratorRules pool = new DeckGeneratorRules(ConstructedFormats.ALL_SETS, false, false);
        assertThat(pool.allows(mock("Black Lotus"))).as("a card pool, not a format").isTrue();
        assertThat(pool.deckSize(40)).isEqualTo(40);
        assertThat(pool.formatNames()).isEmpty();
    }

    /** the last line of defence: a finished deck the validators reject names its cards, to leave out of a new try */
    @Test
    void checkNamesTheCardsToLeaveOut() {
        DeckGenerator.Options o = new DeckGenerator.Options();
        o.format = ConstructedFormats.ALL_SETS;
        o.colors = "g";
        o.deckSize = 100;
        o.commander = true;
        RandomUtil.setSeed(7);
        DeckCardLists lists = DeckGenerator.generateDeck(o);
        DeckGeneratorRules rules = new DeckGeneratorRules(o.format, true, false);
        assertThat(rules.check(lists, 100).isLegal()).isTrue();

        mage.cards.repository.CardInfo bolt = CardRepository.instance.findCards("Lightning Bolt").get(0);
        lists.getCards().set(0, new DeckCardInfo(bolt.getName(), bolt.getCardNumber(), bolt.getSetCode()));
        DeckGeneratorRules.Verdict verdict = rules.check(lists, 100);
        assertThat(verdict.isLegal()).isFalse();
        assertThat(verdict.cards).contains("Lightning Bolt");
        assertThat(verdict.toString()).contains("color identity");
    }
}
