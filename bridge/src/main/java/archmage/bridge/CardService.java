package archmage.bridge;

import mage.cards.Card;
import mage.cards.decks.DeckCardLists;
import mage.cards.decks.DeckFormats;
import mage.cards.decks.importer.DeckImporter;
import mage.cards.repository.CardCriteria;
import mage.cards.repository.CardInfo;
import mage.cards.repository.CardRepository;
import mage.cards.repository.CardScanner;
import mage.cards.repository.ExpansionInfo;
import mage.cards.repository.ExpansionRepository;
import mage.cards.repository.RepositoryUtil;
import mage.constants.SubType;
import mage.view.CardView;
import org.apache.log4j.Logger;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.zip.GZIPOutputStream;

/**
 * Card database and deck file services for the deck builder. Everything delegates to the engine's own
 * repositories, importers and exporters, so decks round-trip exactly as they did in the Swing client.
 */
public final class CardService {

    private static final Logger LOGGER = Logger.getLogger(CardService.class);

    /** Column order of {@link #catalogRows()}; the UI reads rows positionally to keep the payload small. */
    public static final List<String> CATALOG_COLUMNS = List.of(
            "name", "set", "number", "manaCost", "manaValue", "types", "supertypes", "subtypes", "rules",
            "power", "toughness", "loyalty", "defense", "rarity", "colors", "frameColor", "layout", "otherSide", "className");

    private final CompletableFuture<Void> ready = new CompletableFuture<>();
    private final CompletableFuture<Catalog> catalog = new CompletableFuture<>();

    /** The gzipped JSON catalog and the database version it was read from (its ETag). */
    public record Catalog(long version, byte[] gzip) {
    }

    /** Opens (and on first run builds) the local card database exactly like the Swing client did on startup. */
    public void initialize() {
        try {
            RepositoryUtil.bootstrapLocalDb();
            if (RepositoryUtil.CARD_DB_RECREATE_BY_CLIENT_SIDE && RepositoryUtil.isDatabaseEmpty()) {
                LOGGER.info("DB: creating cards database (it can take few minutes)...");
                CardScanner.scan();
                LOGGER.info("Done.");
            }
            ready.complete(null);
        } catch (RuntimeException e) {
            ready.completeExceptionally(e);
            throw e;
        }
    }

    public boolean isReady() {
        return ready.isDone() && !ready.isCompletedExceptionally();
    }

    /**
     * Content version of the local card database, the UI's catalog cache key. Never sent to a server: the old
     * Connection field for it is dead (docs/spec/client-behavior.md §11.3).
     */
    @NeedsCardDatabase
    public long getDatabaseVersion() {
        return CardRepository.instance.getContentVersionConstant();
    }

    /** The catalog, once {@link #buildCatalog()} has made it. */
    public CompletableFuture<Catalog> catalog() {
        return catalog;
    }

    /**
     * Builds the gzipped JSON catalog of every card printing, {@code {"version": ..., "columns": [...],
     * "rows": [[...], ...]}}; run once, right after the database is ready.
     */
    void buildCatalog() {
        try {
            long version = getDatabaseVersion();
            Map<String, Object> content = new LinkedHashMap<>();
            content.put("version", version);
            content.put("columns", CATALOG_COLUMNS);
            content.put("rows", catalogRows());
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            try (Writer out = new OutputStreamWriter(new GZIPOutputStream(bytes), StandardCharsets.UTF_8)) {
                Json.GSON.toJson(content, out);
            }
            catalog.complete(new Catalog(version, bytes.toByteArray()));
        } catch (IOException | RuntimeException e) {
            LOGGER.error("Could not build the card catalog", e);
            catalog.completeExceptionally(e);
        }
    }

    /**
     * Display names for type enums. The wire keeps Java enum names (e.g. {@code URZAS}); the UI shows these
     * descriptions ("Urza's") in type lines, as the old client did via SubType#getDescription.
     */
    public Map<String, String> getSubTypeNames() {
        Map<String, String> names = new LinkedHashMap<>();
        for (SubType subType : SubType.values()) {
            names.put(subType.name(), subType.getDescription());
        }
        return names;
    }

    @NeedsCardDatabase
    public List<Map<String, Object>> getSets() {
        List<Map<String, Object>> sets = new ArrayList<>();
        ExpansionRepository.instance.getAll().stream()
                .sorted(Comparator.comparing(ExpansionInfo::getReleaseDate, Comparator.nullsLast(Comparator.reverseOrder())))
                .forEach(set -> {
                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("code", set.getCode());
                    row.put("name", set.getName());
                    row.put("block", set.getBlockName());
                    row.put("releaseDate", set.getReleaseDate() == null ? null : set.getReleaseDate().getTime());
                    row.put("type", set.getType() == null ? null : set.getType().name());
                    row.put("boosters", set.hasBoosters());
                    row.put("basicLands", set.hasBasicLands());
                    sets.add(row);
                });
        return sets;
    }

    /**
     * Import from clipboard (DeckImportClipboardDialog): MTGA-style text is read as an .mtga file, anything else
     * as a .txt file, as the Swing client did with its temp file.
     */
    @NeedsCardDatabase
    public Map<String, Object> importDeckText(String text) throws IOException {
        return importAsList(DeckText.withoutBom(text));
    }

    private static Map<String, Object> importAsList(String text) throws IOException {
        String trimmed = text.trim();
        boolean mtga = mage.cards.decks.importer.MtgaImporter.isMTGA(trimmed);
        return importWith(mtga ? "cbimportdeck.mtga" : "cbimportdeck.txt", trimmed);
    }

    /**
     * Imports a deck file's contents with the engine importer chosen by file name, like loading the file in the Swing
     * deck editor. Archmage: a leading byte order mark is dropped, and a .dck the XMage importer finds no cards in (a
     * Forge .dck, or a plain list saved as one) is read as a deck list; {@code converted} then says the deck isn't
     * the file's own XMage text.
     */
    @NeedsCardDatabase
    public Map<String, Object> importDeck(String fileName, String content) throws IOException {
        String text = DeckText.withoutBom(content);
        Map<String, Object> result = importWith(fileName, text);
        if (!hasCards(result) && "dck".equals(DeckFormats.getExtension(fileName).orElse(""))) {
            String forge = DeckText.forgeAsList(text);
            Map<String, Object> asList = forge != null ? importWith("cbimportdeck.txt", forge) : importAsList(text);
            if (hasCards(asList)) {
                asList.put("converted", true);
                return asList;
            }
        }
        return result;
    }

    private static boolean hasCards(Map<String, Object> imported) {
        return !((DeckCardLists) imported.get("deck")).getCards().isEmpty();
    }

    private static Map<String, Object> importWith(String fileName, String content) throws IOException {
        String safeName = Path.of(fileName).getFileName().toString();
        Path dir = Files.createTempDirectory("archmage-import");
        Path file = dir.resolve(safeName);
        try {
            Files.writeString(file, content, StandardCharsets.UTF_8);
            StringBuilder errors = new StringBuilder();
            DeckCardLists deck = DeckImporter.importDeckFromFile(file.toString(), errors, false);
            Map<String, Object> result = new LinkedHashMap<>();
            result.put("deck", deck);
            result.put("errors", errors.toString());
            return result;
        } finally {
            Files.deleteIfExists(file);
            Files.deleteIfExists(dir);
        }
    }

    /** Exports a deck in one of the engine's formats (XMAGE, XMAGE_INFO, MTG_ONLINE, MTG_ARENA). */
    public Map<String, String> exportDeck(String format, DeckCardLists deck) {
        DeckFormats deckFormat = DeckFormats.valueOf(format);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        deckFormat.getExporter().writeDeck(out, deck);
        Map<String, String> result = new LinkedHashMap<>();
        result.put("extension", deckFormat.getExporter().getDefaultFileExt());
        result.put("content", out.toString(StandardCharsets.UTF_8));
        return result;
    }

    /** Random mythic-rare printings from modern sets, used as ambient art on the home screen. */
    @NeedsCardDatabase
    public List<Map<String, String>> getShowcase(int count) {
        long cutoff = java.time.LocalDate.of(2016, 1, 1).atStartOfDay(java.time.ZoneOffset.UTC).toInstant().toEpochMilli();
        Set<String> modernSets = ExpansionRepository.instance.getAll().stream()
                .filter(set -> set.getReleaseDate() != null && set.getReleaseDate().getTime() >= cutoff)
                .filter(set -> set.getType() != null && set.getType().isStandardLegal())
                .map(ExpansionInfo::getCode)
                .collect(java.util.stream.Collectors.toSet());
        List<CardInfo> mythics = new ArrayList<>(CardRepository.instance.findCards(
                new CardCriteria().rarities(mage.constants.Rarity.MYTHIC).nightCard(false)));
        mythics.removeIf(card -> !modernSets.contains(card.getSetCode()));
        java.util.Collections.shuffle(mythics);
        List<Map<String, String>> picks = new ArrayList<>();
        Set<String> names = new java.util.HashSet<>();
        for (CardInfo card : mythics) {
            if (picks.size() >= count) {
                break;
            }
            if (names.add(card.getName())) {
                picks.add(Map.of("name", card.getName(), "set", card.getSetCode(), "number", card.getCardNumber()));
            }
        }
        return picks;
    }

    /**
     * The other face of a printing, as a game's CardView carries it in {@code secondCardFace}: a transforming or modal
     * double-faced card's back, a meld card's melded result. Null when it has none (or the card can't be made). The
     * deck editor's preview flips to it; the engine builds the face, so its text matches what a game shows.
     */
    @NeedsCardDatabase
    public CardView getOtherFace(String setCode, String cardNumber) {
        CardInfo info = CardRepository.instance.findCard(setCode, cardNumber);
        if (info == null) {
            return null;
        }
        try {
            Card card = info.createCard();
            return card == null ? null : new CardView(card).getSecondCardFace();
        } catch (RuntimeException e) {
            LOGGER.warn("No other face for " + setCode + " #" + cardNumber + ": " + e);
            return null;
        }
    }

    public List<Map<String, String>> getDeckFormats() {
        List<Map<String, String>> formats = new ArrayList<>();
        for (DeckFormats format : DeckFormats.values()) {
            formats.add(Map.of(
                    "id", format.name(),
                    "extension", format.getExporter().getDefaultFileExt(),
                    "description", format.getExporter().getDescription()));
        }
        return formats;
    }

    private List<List<Object>> catalogRows() {
        List<CardInfo> cards = new ArrayList<>(CardRepository.instance.findCards(new CardCriteria().nightCard(false)));
        cards.addAll(CardRepository.instance.findCards(new CardCriteria().nightCard(true)));
        List<List<Object>> rows = new ArrayList<>(cards.size());
        for (CardInfo card : cards) {
            rows.add(Arrays.asList(
                    card.getName(),
                    card.getSetCode(),
                    card.getCardNumber(),
                    String.join("", card.getManaCosts(CardInfo.ManaCostSide.ALL)),
                    card.getManaValue(),
                    card.getTypes().stream().map(Object::toString).toArray(),
                    card.getSupertypes().stream().map(Object::toString).toArray(),
                    card.getSubTypes().stream().map(Object::toString).toArray(),
                    card.getRules(),
                    emptyToNull(card.getPower()),
                    emptyToNull(card.getToughness()),
                    emptyToNull(card.getStartingLoyalty()),
                    emptyToNull(card.getStartingDefense()),
                    card.getRarity() == null ? null : card.getRarity().getCode(),
                    card.getColor().toString(),
                    card.getFrameColor().toString(),
                    layoutOf(card),
                    otherSideOf(card),
                    card.getClassName()));
        }
        return rows;
    }

    private static String layoutOf(CardInfo card) {
        if (card.isModalDoubleFacedCard()) {
            return "mdfc";
        }
        if (card.isDoubleFacedCard()) {
            return "transform";
        }
        if (card.isNightCard()) {
            return "back";
        }
        if (card.isSplitCardHalf()) {
            return "split-half";
        }
        if (card.isSplitCard()) {
            return card.isSplitAftermathCard() ? "aftermath" : "split";
        }
        if (card.isFlipCard()) {
            return "flip";
        }
        if (card.isCardWithSpellOption()) {
            return "adventure";
        }
        if (card.isMeldCard()) {
            return "meld";
        }
        return "normal";
    }

    private static String otherSideOf(CardInfo card) {
        if (card.isDoubleFacedCard() || card.isModalDoubleFacedCard()) {
            return card.getDoubleFacedSecondSideName();
        }
        if (card.isFlipCard()) {
            return card.getFlipCardName();
        }
        if (card.isCardWithSpellOption()) {
            return card.getSpellOptionCardName();
        }
        if (card.isMeldCard()) {
            return card.getMeldsToCardName();
        }
        return null;
    }

    /** A card printing as the UI reads it: {@code {cardName, setCode, cardNumber}}, without cardName when null. */
    static Map<String, String> printing(String cardName, String setCode, String cardNumber) {
        Map<String, String> printing = new LinkedHashMap<>();
        if (cardName != null) {
            printing.put("cardName", cardName);
        }
        printing.put("setCode", setCode);
        printing.put("cardNumber", cardNumber);
        return printing;
    }

    private static String emptyToNull(String value) {
        return value == null || value.isEmpty() ? null : value;
    }

    void awaitReady() {
        ready.join();
    }
}
