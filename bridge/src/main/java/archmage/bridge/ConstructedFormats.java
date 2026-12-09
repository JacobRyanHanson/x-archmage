package archmage.bridge;

import mage.cards.repository.ExpansionInfo;
import mage.cards.repository.ExpansionRepository;
import mage.cards.repository.RepositoryEvent;
import mage.cards.repository.TokenRepository;
import mage.constants.SetType;
import mage.deck.Standard;
import mage.game.events.Listener;

import java.util.ArrayList;
import java.util.Calendar;
import java.util.Date;
import java.util.GregorianCalendar;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * The deck editor's set/format list and the sets behind each entry: the Swing client's
 * mage.client.util.sets.ConstructedFormats (by nantuko), copied unchanged but for the package and the removal of
 * what the bridge never calls (getDefault, ensureLists, getTypes(true)); buildLists is synchronized.
 */
public final class ConstructedFormats {

    public static final String ALL_SETS = "- All Sets";
    public static final String STANDARD = "- Standard";
    public static final String EXTENDED = "- Extended";
    public static final String FRONTIER = "- Frontier";
    public static final String PIONEER = "- Pioneer";
    public static final String MODERN = "- Modern";
    public static final String VINTAGE_LEGACY = "- Vintage / Legacy";
    public static final String HISTORIC = "- Historic";
    public static final String JOKE = "- Joke Sets";
    public static final String CUSTOM = "- Custom";
    public static final String XMAGE_SETS = "- XMAGE"; // inner sets like XMAGE (special tokens)
    public static final Standard STANDARD_CARDS = new Standard();

    // Attention -Month is 0 Based so Feb = 1 for example. //
    private static final Date EXTENDED_DATE = new GregorianCalendar(2009, Calendar.AUGUST, 20 - 1).getTime();
    private static final Date FRONTIER_DATE = new GregorianCalendar(2014, Calendar.JULY, 18 - 1).getTime();
    private static final Date PIONEER_DATE = new GregorianCalendar(2012, Calendar.OCTOBER, 5 - 1).getTime();
    private static final Date MODERN_DATE = new GregorianCalendar(2003, Calendar.JULY, 28 - 1).getTime();
    private static final Date HISTORIC_DATE = new GregorianCalendar(2017, Calendar.SEPTEMBER, 29 - 1).getTime();

    // for all sets just return empty list
    private static final List<String> ALL = new ArrayList<>();

    private static final Map<String, List<String>> UNDERLYING_SET_CODES_PER_FORMAT = new HashMap<>();
    private static final List<String> FORMATS = new ArrayList<>();
    private static final Listener<RepositoryEvent> SETS_DB_LISTENER;

    static {
        buildLists();

        // auto-update sets list on changes
        SETS_DB_LISTENER = new Listener<RepositoryEvent>() {
            @Override
            public void event(RepositoryEvent event) {
                if (event.getEventType().equals(RepositoryEvent.RepositoryEventType.DB_UPDATED)) {
                    buildLists();
                }
            }
        };
        // it's a static, so no needs to unsubscribe later
        ExpansionRepository.instance.subscribe(SETS_DB_LISTENER);
    }

    private ConstructedFormats() {
    }

    /** The formats and sets, without the XMAGE set of inner cards/tokens like morph (the old getTypes(false)). */
    public static List<String> getTypes() {
        List<String> res = new ArrayList<>(FORMATS);
        res.removeIf(s -> s.equals(XMAGE_SETS));
        return res;
    }

    public static List<String> getSetsByFormat(final String format) {
        if (!format.equals(ALL_SETS)) {
            return UNDERLYING_SET_CODES_PER_FORMAT.get(format);
        }
        return ALL;
    }

    /** Synchronized: the lists are static and also rebuilt from the repository's DB_UPDATED listener. */
    public static synchronized void buildLists() {
        UNDERLYING_SET_CODES_PER_FORMAT.clear();
        UNDERLYING_SET_CODES_PER_FORMAT.put(STANDARD, new ArrayList<>());
        UNDERLYING_SET_CODES_PER_FORMAT.put(EXTENDED, new ArrayList<>());
        UNDERLYING_SET_CODES_PER_FORMAT.put(FRONTIER, new ArrayList<>());
        UNDERLYING_SET_CODES_PER_FORMAT.put(PIONEER, new ArrayList<>());
        UNDERLYING_SET_CODES_PER_FORMAT.put(MODERN, new ArrayList<>());
        UNDERLYING_SET_CODES_PER_FORMAT.put(VINTAGE_LEGACY, new ArrayList<>());
        UNDERLYING_SET_CODES_PER_FORMAT.put(HISTORIC, new ArrayList<>());
        UNDERLYING_SET_CODES_PER_FORMAT.put(JOKE, new ArrayList<>());
        UNDERLYING_SET_CODES_PER_FORMAT.put(CUSTOM, new ArrayList<>());
        UNDERLYING_SET_CODES_PER_FORMAT.put(XMAGE_SETS, new ArrayList<>());
        final Map<String, ExpansionInfo> expansionInfo = new HashMap<>();
        FORMATS.clear(); // prevent NPE on sorting if this is not the first try

        // no sets before the card database is open
        if (!ExpansionRepository.instance.instanceInitialized) {
            return;
        }

        // inner sets
        UNDERLYING_SET_CODES_PER_FORMAT.get(XMAGE_SETS).add(TokenRepository.XMAGE_TOKENS_SET_CODE);

        // build formats list for deck validators
        for (ExpansionInfo set : ExpansionRepository.instance.getAll()) {
            expansionInfo.put(set.getName(), set);
            FORMATS.add(set.getName());

            // full list
            UNDERLYING_SET_CODES_PER_FORMAT.put(set.getName(), new ArrayList<>());
            UNDERLYING_SET_CODES_PER_FORMAT.get(set.getName()).add(set.getCode());

            // custom
            if (set.getType().isCustomSet()) {
                UNDERLYING_SET_CODES_PER_FORMAT.get(CUSTOM).add(set.getCode());
                continue;
            }

            // joke
            if (set.getType().isJokeSet()) {
                UNDERLYING_SET_CODES_PER_FORMAT.get(JOKE).add(set.getCode());
                continue;
            }

            // vintage/legacy (any set, TODO: even ?custom set?)
            UNDERLYING_SET_CODES_PER_FORMAT.get(VINTAGE_LEGACY).add(set.getCode());

            // historic
            if (set.getType().isHistoricLegal() && set.getReleaseDate().after(HISTORIC_DATE)) {
                UNDERLYING_SET_CODES_PER_FORMAT.get(HISTORIC).add(set.getCode());
            }

            // standard (dependent on current date)
            if (STANDARD_CARDS.getSetCodes().contains(set.getCode())) {
                UNDERLYING_SET_CODES_PER_FORMAT.get(STANDARD).add(set.getCode());
            }

            // extended
            if (set.getType().isStandardLegal() && set.getReleaseDate().after(EXTENDED_DATE)) {
                UNDERLYING_SET_CODES_PER_FORMAT.get(EXTENDED).add(set.getCode());
            }

            // frontier
            if (set.getType().isStandardLegal() && set.getReleaseDate().after(FRONTIER_DATE)) {
                UNDERLYING_SET_CODES_PER_FORMAT.get(FRONTIER).add(set.getCode());
            }

            // pioneer
            if (set.getType().isStandardLegal() && set.getReleaseDate().after(PIONEER_DATE)) {
                UNDERLYING_SET_CODES_PER_FORMAT.get(PIONEER).add(set.getCode());
            }

            // modern
            if (set.getType().isModernLegal() && set.getReleaseDate().after(MODERN_DATE)) {
                UNDERLYING_SET_CODES_PER_FORMAT.get(MODERN).add(set.getCode());
            }

            // BLOCKS formats

            if (set.getType() == SetType.EXPANSION && set.getBlockName() != null) {
                String blockDisplayName = getBlockDisplayName(set.getBlockName());
                UNDERLYING_SET_CODES_PER_FORMAT.computeIfAbsent(blockDisplayName, k -> new ArrayList<>());

                UNDERLYING_SET_CODES_PER_FORMAT.get(blockDisplayName).add(set.getCode());

                if (expansionInfo.get(blockDisplayName) == null) {
                    expansionInfo.put(blockDisplayName, set);
                    FORMATS.add(blockDisplayName);
                }

                if (expansionInfo.get(blockDisplayName).getReleaseDate().after(set.getReleaseDate())) {
                    expansionInfo.put(blockDisplayName, set);
                }
            }

            if (set.getType() == SetType.SUPPLEMENTAL && set.getBlockName() != null) {
                expansionInfo.putIfAbsent(set.getBlockName(), set);

                if (expansionInfo.get(set.getBlockName()).getReleaseDate().before(set.getReleaseDate())) {
                    expansionInfo.put(set.getBlockName(), set);
                }
            }
        }

        FORMATS.sort((name1, name2) -> {
            ExpansionInfo expansionInfo1 = expansionInfo.get(name1);
            ExpansionInfo expansionInfo2 = expansionInfo.get(name2);

            if (expansionInfo1.getType().compareTo(expansionInfo2.getType()) == 0) {
                SetType setType = expansionInfo1.getType();
                switch (setType) {
                    case EXPANSION:
                        if (expansionInfo1.getBlockName() == null) {
                            if (expansionInfo2.getBlockName() == null) {
                                return expansionInfo2.getReleaseDate().compareTo(expansionInfo1.getReleaseDate());
                            }

                            return 1;
                        }

                        if (expansionInfo2.getBlockName() == null) {
                            return -1;
                        }

                        //Block comparison
                        if (name1.endsWith("Block") && name2.endsWith("Block")) {
                            return expansionInfo2.getReleaseDate().compareTo(expansionInfo1.getReleaseDate());
                        }

                        if (name1.endsWith("Block")) {
                            if (expansionInfo1.getBlockName().equals(expansionInfo2.getBlockName())) {
                                return -1;
                            }
                        }

                        if (name2.endsWith("Block")) {
                            if (expansionInfo1.getBlockName().equals(expansionInfo2.getBlockName())) {
                                return 1;
                            }
                        }

                        return expansionInfo2.getReleaseDate().compareTo(expansionInfo1.getReleaseDate());
                    case SUPPLEMENTAL:
                        if (expansionInfo1.getBlockName() == null) {
                            if (expansionInfo2.getBlockName() == null) {
                                return expansionInfo2.getReleaseDate().compareTo(expansionInfo1.getReleaseDate());
                            }

                            return -1;
                        }

                        if (expansionInfo2.getBlockName() == null) {
                            return 1;
                        }

                        if (expansionInfo1.getBlockName().equals(expansionInfo2.getBlockName())) {
                            //If release date is the same, sort alphabetically.
                            if (expansionInfo2.getReleaseDate().compareTo(expansionInfo1.getReleaseDate()) == 0) {
                                return name1.compareTo(name2);
                            }
                            return expansionInfo2.getReleaseDate().compareTo(expansionInfo1.getReleaseDate());
                        }

                        if (expansionInfo1.getBlockName().startsWith("Duel Decks")) {
                            if (expansionInfo1.getBlockName().startsWith("Duel Decks: Anthology")) {
                                return 1;
                            }
                            return 1;
                        }
                        if (expansionInfo2.getBlockName().startsWith("Duel Decks")) {
                            return -1;
                        }

                        ExpansionInfo blockInfo1 = expansionInfo.get(expansionInfo1.getBlockName());
                        ExpansionInfo blockInfo2 = expansionInfo.get(expansionInfo2.getBlockName());

                        return blockInfo2.getReleaseDate().compareTo(blockInfo1.getReleaseDate());
                    default:
                        return expansionInfo2.getReleaseDate().compareTo(expansionInfo1.getReleaseDate());
                }
            }
            return expansionInfo1.getType().compareTo(expansionInfo2.getType());
        });

        if (!FORMATS.isEmpty()) {
            FORMATS.add(0, XMAGE_SETS);
            FORMATS.add(0, CUSTOM);
            FORMATS.add(0, JOKE);
            FORMATS.add(0, HISTORIC);
            FORMATS.add(0, VINTAGE_LEGACY);
            FORMATS.add(0, MODERN);
            FORMATS.add(0, PIONEER);
            FORMATS.add(0, FRONTIER);
            FORMATS.add(0, EXTENDED);
            FORMATS.add(0, STANDARD);
        }
        FORMATS.add(0, ALL_SETS);
    }

    private static String getBlockDisplayName(String blockName) {
        return "* " + blockName + " Block";
    }
}
