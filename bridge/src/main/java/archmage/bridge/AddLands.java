package archmage.bridge;

import mage.cards.decks.Deck;
import mage.cards.decks.DeckCardLists;
import mage.cards.repository.CardCriteria;
import mage.cards.repository.CardInfo;
import mage.cards.repository.CardRepository;
import mage.cards.repository.ExpansionInfo;
import mage.cards.repository.ExpansionRepository;
import mage.constants.Rarity;
import mage.game.GameException;
import mage.util.DeckBuildUtils;
import mage.util.RandomUtil;
import mage.cards.FrameStyle;
import org.apache.log4j.Logger;

import java.util.ArrayList;
import java.util.EnumSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.SortedSet;
import java.util.TreeSet;

/**
 * The deck editor's Add Land dialog (Swing client AddLandDialog), on the engine's own repositories: which sets
 * the basics may come from and the default one, the engine's land count suggestion, and the random printings.
 */
final class AddLands {

    private static final Logger LOGGER = Logger.getLogger(AddLands.class);

    static final String RANDOM = "<Random lands>";
    private static final String[] BASICS = {"Forest", "Island", "Mountain", "Plains", "Swamp"};
    private static final Set<FrameStyle> FULL_ART = EnumSet.of(
            FrameStyle.BFZ_FULL_ART_BASIC, FrameStyle.UGL_FULL_ART_BASIC, FrameStyle.UNH_FULL_ART_BASIC,
            FrameStyle.UST_FULL_ART_BASIC, FrameStyle.ZEN_FULL_ART_BASIC);

    private AddLands() {
    }

    /** showDialog: the set names (sorted, with "<Random lands>" when more than one) and the deck's default set */
    static Map<String, Object> options(DeckCardLists list, boolean freeMode) throws GameException {
        Deck deck = Deck.load(list, true, true);
        String defaultSetName = null;
        if (!freeMode) {
            // decide from which sets basic lands are taken from
            for (String setCode : deck.getExpansionSetCodes()) {
                ExpansionInfo expansionInfo = ExpansionRepository.instance.getSetByCode(setCode);
                if (expansionInfo != null && expansionInfo.hasBasicLands() && !CardRepository.haveSnowLands(expansionInfo.getCode())) {
                    defaultSetName = expansionInfo.getName();
                    break;
                }
            }
            // if sets have no basic land, take land from block (the Swing client's checks, unchanged)
            if (defaultSetName == null) {
                for (String setCode : deck.getExpansionSetCodes()) {
                    ExpansionInfo expansionInfo = ExpansionRepository.instance.getSetByCode(setCode);
                    if (expansionInfo != null) {
                        List<ExpansionInfo> blockSets = ExpansionRepository.instance.getSetsFromBlock(expansionInfo.getBlockName());
                        for (ExpansionInfo blockSet : blockSets) {
                            if (blockSet.hasBasicLands() && !CardRepository.haveSnowLands(expansionInfo.getCode())) {
                                defaultSetName = expansionInfo.getName();
                                break;
                            }
                        }
                    }
                }
            }
        }
        SortedSet<String> landSetNames = new TreeSet<>();
        for (ExpansionInfo expansionInfo : ExpansionRepository.instance.getSetsWithBasicLandsByReleaseDate()) {
            // snow lands only in free mode
            if (!freeMode && CardRepository.haveSnowLands(expansionInfo.getCode())) {
                continue;
            }
            landSetNames.add(expansionInfo.getName());
        }
        if (landSetNames.isEmpty()) {
            throw new IllegalArgumentException("No set with basic land was found (possible memory problems, need client restart)");
        }
        if (landSetNames.size() > 1) {
            landSetNames.add(RANDOM);
        }
        String selected = null;
        if (defaultSetName != null) {
            for (String name : landSetNames) {
                if (name.equalsIgnoreCase(defaultSetName)) {
                    selected = name;
                    break;
                }
            }
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("sets", new ArrayList<>(landSetNames));
        result.put("defaultSet", selected == null ? landSetNames.first() : selected);
        return result;
    }

    /** "Suggest lands": DeckBuildUtils.landCountSuggestion, as plains, islands, swamps, mountains, forests */
    static int[] suggest(int deckSize, DeckCardLists list) throws GameException {
        return DeckBuildUtils.landCountSuggestion(deckSize, Deck.load(list, true, true).getMaindeckCards());
    }

    /**
     * "Add lands": random printings of each basic, Forest, Island, Mountain, Plains, Swamp in that order, from the
     * chosen set (or any set without snow basics). Returns the cards to put in the main deck and any messages.
     */
    static Map<String, Object> pick(String landSetName, Map<String, Integer> counts, boolean useFullArt, boolean freeMode) {
        List<Map<String, String>> added = new ArrayList<>();
        List<String> messages = new ArrayList<>();
        for (String landName : BASICS) {
            int number = counts.getOrDefault(landName, 0);
            if (number > 0) {
                addLands(landSetName, landName, number, useFullArt, freeMode, added, messages);
            }
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("cards", added);
        result.put("messages", messages);
        return result;
    }

    private static void addLands(String landSetName, String landName, int number, boolean useFullArt, boolean freeMode,
                                 List<Map<String, String>> added, List<String> messages) {
        ExpansionInfo expansionInfo = null;
        CardCriteria criteria = new CardCriteria();
        if (!landSetName.equals(RANDOM)) {
            expansionInfo = ExpansionRepository.instance.getSetByName(landSetName);
            if (expansionInfo == null) {
                throw new IllegalArgumentException("Code of Set " + landSetName + " not found");
            }
            criteria.setCodes(expansionInfo.getCode());
        } else {
            criteria.ignoreSetsWithSnowLands();
        }
        if (freeMode && expansionInfo != null && CardRepository.haveSnowLands(expansionInfo.getCode())) {
            // snow basics added only if in free mode and the chosen set has exclusively snow basics
            criteria.nameContains(landName);
        } else {
            criteria.name(landName);
        }
        criteria.rarities(Rarity.LAND);
        List<CardInfo> cards = CardRepository.instance.findCards(criteria);
        if (cards.isEmpty()) {
            LOGGER.error("No basic lands found in Set: " + landSetName);
            criteria = new CardCriteria();
            criteria.rarities(Rarity.LAND).name(landName);
            criteria.setCodes("M15");
            cards = CardRepository.instance.findCards(criteria);
        }
        int foundLands = 0;
        int foundNoneAfter = 0;
        while (!cards.isEmpty() && foundLands != number && foundNoneAfter < 1000) {
            CardInfo land = cards.get(RandomUtil.nextInt(cards.size()));
            if (!useFullArt || FULL_ART.contains(land.getFrameStyle())) {
                added.add(CardService.printing(land.getName(), land.getSetCode(), land.getCardNumber()));
                foundLands++;
                foundNoneAfter = 0;
            } else {
                foundNoneAfter++;
            }
        }
        if (foundNoneAfter >= 1000 && useFullArt) {
            messages.add("Unable to add enough " + landName + "s.  You encountered an error in adding chosen lands."
                    + "  Unable to find enough full art lands in the set " + landSetName + ".");
        }
    }
}
