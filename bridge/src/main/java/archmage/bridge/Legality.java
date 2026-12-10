package archmage.bridge;

import mage.MageObject;
import mage.cards.Card;
import mage.cards.decks.Deck;
import mage.cards.decks.DeckCardLists;
import mage.cards.decks.DeckValidator;
import mage.cards.decks.DeckValidatorError;
import mage.deck.Brawl;
import mage.deck.CanadianHighlander;
import mage.deck.Commander;
import mage.deck.EuropeanHighlander;
import mage.deck.Frontier;
import mage.deck.Historic;
import mage.deck.HistoricalType2;
import mage.deck.Legacy;
import mage.deck.Modern;
import mage.deck.Oathbreaker;
import mage.deck.Pauper;
import mage.deck.PennyDreadfulCommander;
import mage.deck.Pioneer;
import mage.deck.Standard;
import mage.deck.Vintage;
import mage.game.GameException;
import org.apache.log4j.Logger;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Supplier;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * The deck editor's legality panel (the client's DeckLegalityPanel, LegalityLabel, EdhPowerLevelLegalityLabel and
 * BracketLegalityLabel), computed here because the validators are engine plugin classes. Same checks, same order;
 * the labels' HTML tooltips become plain data for the UI.
 */
final class Legality {

    private static final Logger LOGGER = Logger.getLogger(Legality.class);

    /** LegalityLabel.TOOLTIP_MAX_ERRORS */
    private static final int MAX_ERRORS = 20;
    /** EdhPowerLevelLegalityLabel's tooltip limit */
    private static final int MAX_POWER_HINTS = 25;

    /** DeckLegalityPanel.initDeckLabels, in order (not used there: Eternal, Momir, TinyLeaders) */
    private static final List<Supplier<DeckValidator>> VALIDATORS = List.of(
            // most popular
            Standard::new, Pioneer::new, Modern::new, Legacy::new, Vintage::new, Pauper::new, Historic::new,
            // common
            Commander::new, Oathbreaker::new, Brawl::new,
            // other
            Frontier::new, HistoricalType2::new, PennyDreadfulCommander::new, EuropeanHighlander::new, CanadianHighlander::new
    );

    private Legality() {
    }

    /**
     * The validators too slow to wait for on every change: Historical Type 2 checks the deck once per past Standard
     * (~0.5 s, where all the others together take a few ms). {@link #quick} leaves them pending; {@link #slow}
     * checks only them.
     */
    private static final Set<Class<? extends DeckValidator>> SLOW = Set.of(HistoricalType2.class);

    /** the slow labels of the last few decks checked, by the deck's cards: moving a card and back is instant */
    private static final int SLOW_CACHE_SIZE = 16;
    private static final Map<String, List<Map<String, Object>>> SLOW_CACHE = Collections.synchronizedMap(
            new LinkedHashMap<String, List<Map<String, Object>>>(SLOW_CACHE_SIZE, 0.75f, true) {
                @Override
                protected boolean removeEldestEntry(Map.Entry<String, List<Map<String, Object>>> eldest) {
                    return size() > SLOW_CACHE_SIZE;
                }
            });

    /** every label's result: the validators, then the EDH power level, then brackets 1-5 */
    static List<Map<String, Object>> check(DeckCardLists lists) throws GameException {
        return labels(lists, true);
    }

    /** {@link #check}, the slow validators' labels pending (state "pending") unless already known for these cards */
    static List<Map<String, Object>> quick(DeckCardLists lists) throws GameException {
        return labels(lists, false);
    }

    /** the slow validators' labels alone, in order */
    static List<Map<String, Object>> slow(DeckCardLists lists) throws GameException {
        String key = deckKey(lists);
        List<Map<String, Object>> known = SLOW_CACHE.get(key);
        if (known != null) {
            return known;
        }
        Deck deck = Deck.load(lists, true, false);
        List<Map<String, Object>> result = new ArrayList<>();
        for (Supplier<DeckValidator> supplier : VALIDATORS) {
            DeckValidator validator = supplier.get();
            if (SLOW.contains(validator.getClass())) {
                result.add(validate(validator, deck));
            }
        }
        SLOW_CACHE.put(key, result);
        return result;
    }

    private static List<Map<String, Object>> labels(DeckCardLists lists, boolean all) throws GameException {
        // the editor's cards are mocks; validation needs real cards (DeckLegalityPanel.validateDeck)
        Deck deck = Deck.load(lists, true, false);
        List<Map<String, Object>> known = all ? null : SLOW_CACHE.get(deckKey(lists));
        List<Map<String, Object>> result = new ArrayList<>();
        int slowAt = 0;
        for (Supplier<DeckValidator> supplier : VALIDATORS) {
            DeckValidator validator = supplier.get();
            if (all || !SLOW.contains(validator.getClass())) {
                result.add(validate(validator, deck));
            } else if (known != null) {
                result.add(known.get(slowAt++));
            } else {
                result.add(pending(validator));
            }
        }
        result.add(powerLevel(deck));
        Brackets found = new Brackets(deck);
        for (int level = 1; level <= 5; level++) {
            result.add(found.label(level));
        }
        return result;
    }

    /** a slow validator's label until {@link #slow} answers */
    private static Map<String, Object> pending(DeckValidator validator) {
        Map<String, Object> label = new LinkedHashMap<>();
        label.put("kind", "format");
        label.put("name", validator.getShortName());
        label.put("title", validator.getName());
        label.put("state", "pending");
        label.put("errors", List.of());
        label.put("cards", List.of());
        return label;
    }

    /** the deck's cards (main and sideboard, in any order): what a validator's result depends on */
    private static String deckKey(DeckCardLists lists) {
        return Stream.of(lists.getCards(), lists.getSideboard())
                .map(cards -> cards.stream()
                        .map(c -> c.getAmount() + "x" + c.getCardName() + "|" + c.getSetCode() + "|"
                                + c.getCardNumber())
                        .sorted()
                        .collect(Collectors.joining(";")))
                .collect(Collectors.joining("//"));
    }

    /** LegalityLabel.validateDeck */
    private static Map<String, Object> validate(DeckValidator validator, Deck deck) {
        Map<String, Object> label = new LinkedHashMap<>();
        label.put("kind", "format");
        label.put("name", validator.getShortName());
        label.put("title", validator.getName());
        try {
            if (validator.validate(deck)) {
                label.put("state", "legal");
                label.put("errors", List.of());
            } else {
                label.put("state", validator.isPartlyValid() ? "partly" : "illegal");
                label.put("errors", validator.getErrorsListSorted(MAX_ERRORS).stream().map(e -> {
                    Map<String, Object> error = new LinkedHashMap<>();
                    error.put("group", e.getGroup());
                    error.put("message", e.getMessage());
                    return error;
                }).collect(Collectors.toList()));
            }
            // LegalityLabel.selectCards: every error's card, not only the shown ones
            label.put("cards", validator.getErrorsList().stream()
                    .map(DeckValidatorError::getCardName)
                    .filter(Objects::nonNull)
                    .collect(Collectors.toList()));
        } catch (Exception e) {
            label.put("state", "unknown");
            label.put("failure", String.valueOf(e.getMessage()));
            label.put("errors", List.of());
            label.put("cards", List.of());
        }
        return label;
    }

    /** EdhPowerLevelLegalityLabel.validateDeck: the level, and the hints sorted by score ("+5 from ...") */
    private static Map<String, Object> powerLevel(Deck deck) {
        List<String> foundPowerCards = new ArrayList<>();
        List<String> foundInfo = new ArrayList<>();
        int level = new Commander().getEdhPowerLevel(deck, foundPowerCards, foundInfo);
        Pattern pattern = Pattern.compile("\\+(\\d+)");
        foundInfo.sort((o1, o2) -> {
            Matcher matcher = pattern.matcher(o1);
            int score1 = matcher.find() ? Integer.parseInt(matcher.group(1)) : 0;
            matcher = pattern.matcher(o2);
            int score2 = matcher.find() ? Integer.parseInt(matcher.group(1)) : 0;
            if (score1 != score2) {
                return Integer.compare(score2, score1);
            }
            return o1.compareTo(o2);
        });
        Map<String, Object> label = new LinkedHashMap<>();
        label.put("kind", "power");
        label.put("name", String.format("EDH Power Level: %d", level));
        label.put("title", "EDH Power Level");
        label.put("state", "info");
        label.put("level", level);
        label.put("hints", foundInfo.stream().limit(MAX_POWER_HINTS).collect(Collectors.toList()));
        label.put("cards", foundPowerCards);
        return label;
    }

    /**
     * BracketLegalityLabel's checks (https://mtg.wiki/page/Commander_Brackets). The found cards don't depend on the
     * level, so they're collected once; each level only compares them with its limits.
     */
    static final class Brackets {

        private static final String GROUP_GAME_CHANGES = "Game Changers";
        private static final String GROUP_INFINITE_COMBOS = "Early-game 2-Card Combos";
        private static final String GROUP_MASS_LAND_DESTRUCTION = "Mass Land Destruction";
        private static final String GROUP_EXTRA_TURN = "Extra Turns";

        /** cards limits per brackets level (0..5), 99 = any */
        private static final Map<String, List<Integer>> MAX_GROUP_LIMITS = new LinkedHashMap<>();

        static {
            MAX_GROUP_LIMITS.put(GROUP_GAME_CHANGES, Arrays.asList(0, 0, 0, 3, 99, 99));
            MAX_GROUP_LIMITS.put(GROUP_INFINITE_COMBOS, Arrays.asList(0, 0, 0, 0, 99, 99));
            MAX_GROUP_LIMITS.put(GROUP_MASS_LAND_DESTRUCTION, Arrays.asList(0, 0, 0, 0, 99, 99));
            MAX_GROUP_LIMITS.put(GROUP_EXTRA_TURN, Arrays.asList(0, 0, 0, 3, 99, 99));
        }

        private static final String RESOURCE_INFINITE_COMBOS = "brackets/infinite-combos.txt";

        // https://mtg.wiki/page/Game_Changers
        private static final List<String> FULL_GAME_CHANGERS = Arrays.asList(
                "Ad Nauseam",
                "Ancient Tomb",
                "Aura Shards",
                "Biorhythm",
                "Bolas's Citadel",
                "Braids, Cabal Minion",
                "Demonic Tutor",
                "Drannith Magistrate",
                "Chrome Mox",
                "Coalition Victory",
                "Consecrated Sphinx",
                "Crop Rotation",
                "Cyclonic Rift",
                "Enlightened Tutor",
                "Farewell",
                "Field of the Dead",
                "Fierce Guardianship",
                "Force of Will",
                "Gaea's Cradle",
                "Gamble",
                "Gifts Ungiven",
                "Glacial Chasm",
                "Grand Arbiter Augustin IV",
                "Grim Monolith",
                "Humility",
                "Imperial Seal",
                "Intuition",
                "Jeska's Will",
                "Lion's Eye Diamond",
                "Mana Vault",
                "Mishra's Workshop",
                "Mox Diamond",
                "Mystical Tutor",
                "Narset, Parter of Veils",
                "Natural Order",
                "Necropotence",
                "Notion Thief",
                "Rhystic Study",
                "Opposition Agent",
                "Orcish Bowmasters",
                "Panoptic Mirror",
                "Seedborn Muse",
                "Serra's Sanctum",
                "Smothering Tithe",
                "Survival of the Fittest",
                "Teferi's Protection",
                "Tergrid, God of Fright",
                "Thassa's Oracle",
                "The One Ring",
                "The Tabernacle at Pendrell Vale",
                "Underworld Breach",
                "Vampiric Tutor",
                "Worldly Tutor"
        );

        /** card1@card2, sorted by names */
        private static Set<String> fullInfiniteCombos;

        private final Map<String, List<String>> found = new LinkedHashMap<>();

        Brackets(Deck deck) {
            found.put(GROUP_GAME_CHANGES, collectGameChangers(deck));
            found.put(GROUP_INFINITE_COMBOS, collectInfiniteCombos(deck));
            found.put(GROUP_MASS_LAND_DESTRUCTION, collectMassLandDestruction(deck));
            found.put(GROUP_EXTRA_TURN, collectExtraTurn(deck));
        }

        /** BracketLegalityLabel("Bracket N", "BN", N).validateDeck */
        Map<String, Object> label(int maxLevel) {
            List<String> badCards = new ArrayList<>();
            List<Map<String, Object>> groups = new ArrayList<>();
            found.forEach((group, cards) -> {
                int max = MAX_GROUP_LIMITS.get(group).get(maxLevel);
                if (cards.size() > max) {
                    badCards.addAll(cards);
                }
                Map<String, Object> info = new LinkedHashMap<>();
                info.put("name", group);
                info.put("count", cards.size());
                info.put("max", max == 99 ? null : max);
                info.put("cards", cards);
                groups.add(info);
            });
            Map<String, Object> label = new LinkedHashMap<>();
            label.put("kind", "bracket");
            label.put("name", "B" + maxLevel);
            label.put("title", "Bracket " + maxLevel);
            label.put("state", badCards.isEmpty() ? "legal" : "illegal");
            label.put("groups", groups);
            label.put("cards", badCards);
            return label;
        }

        private static Stream<Card> allCards(Deck deck) {
            return Stream.concat(deck.getCards().stream(), deck.getSideboard().stream());
        }

        private static List<String> collectGameChangers(Deck deck) {
            return allCards(deck)
                    .map(MageObject::getName)
                    .filter(FULL_GAME_CHANGERS::contains)
                    .sorted()
                    .collect(Collectors.toList());
        }

        private static synchronized Set<String> infiniteCombos() {
            if (fullInfiniteCombos == null) {
                Set<String> combos = new HashSet<>();
                InputStream in = Legality.class.getClassLoader().getResourceAsStream(RESOURCE_INFINITE_COMBOS);
                if (in == null) {
                    throw new RuntimeException("Commander brackets: can't load infinite combos list");
                }
                try (InputStreamReader input = new InputStreamReader(in);
                     BufferedReader reader = new BufferedReader(input)) {
                    String line = reader.readLine();
                    while (line != null) {
                        try {
                            line = line.trim();
                            if (line.startsWith("#")) {
                                continue;
                            }
                            List<String> cards = Arrays.asList(line.split("@"));
                            if (cards.size() != 2) {
                                LOGGER.warn("wrong line format in commander brackets file: " + line);
                                continue;
                            }
                            Collections.sort(cards);
                            combos.add(String.join("@", cards));
                        } finally {
                            line = reader.readLine();
                        }
                    }
                } catch (Exception e) {
                    throw new RuntimeException("Tokens brackets: can't load infinite combos list - " + e);
                }
                fullInfiniteCombos = combos;
            }
            return fullInfiniteCombos;
        }

        private static List<String> collectInfiniteCombos(Deck deck) {
            Set<String> combos = infiniteCombos();
            // search and check all x2 combinations
            List<Card> deckCards = new ArrayList<>();
            Set<Card> foundCards = new HashSet<>();
            deckCards.addAll(deck.getCards());
            deckCards.addAll(deck.getSideboard());
            for (Card card1 : deckCards) {
                for (Card card2 : deckCards) {
                    if (card1 == card2) {
                        continue;
                    }
                    List<String> names = Arrays.asList(card1.getName(), card2.getName());
                    Collections.sort(names);
                    String deckCombo = String.join("@", names);
                    if (combos.contains(deckCombo)) {
                        foundCards.add(card1);
                        foundCards.add(card2);
                        break;
                    }
                }
            }
            return foundCards.stream()
                    .map(MageObject::getName)
                    .sorted()
                    .collect(Collectors.toList());
        }

        private static List<String> collectMassLandDestruction(Deck deck) {
            // https://mtg.wiki/page/Land_destruction
            // https://draftsim.com/mtg-mass-land-destruction/
            return allCards(deck)
                    .filter(card -> card.getRules().stream()
                            .map(s -> s.toLowerCase(Locale.ENGLISH))
                            .anyMatch(s -> (s.contains("destroy") || s.contains("sacrifice"))
                                    && (s.contains("all") || s.contains("x target") || s.contains("{x} target"))
                                    && isTextContainsLandName(s)
                            )
                    )
                    .map(Card::getName)
                    .sorted()
                    .collect(Collectors.toList());
        }

        private static List<String> collectExtraTurn(Deck deck) {
            return allCards(deck)
                    .filter(card -> card.getRules().stream()
                            .map(s -> s.toLowerCase(Locale.ENGLISH))
                            .anyMatch(s -> s.contains("extra turn"))
                    )
                    .map(Card::getName)
                    .sorted()
                    .collect(Collectors.toList());
        }

        private static boolean isTextContainsLandName(String lowerText) {
            return lowerText.contains("lands")
                    || lowerText.contains("plains")
                    || lowerText.contains("island")
                    || lowerText.contains("swamp")
                    || lowerText.contains("mountain")
                    || lowerText.contains("forest");
        }
    }
}
