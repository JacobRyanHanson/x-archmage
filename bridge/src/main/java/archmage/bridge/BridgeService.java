package archmage.bridge;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import mage.cards.decks.Deck;
import mage.cards.decks.DeckCardLists;
import mage.cards.repository.ExpansionRepository;
import mage.cards.repository.RepositoryEvent;
import mage.game.GameException;
import mage.game.draft.DraftOptions;
import mage.game.match.MatchOptions;
import mage.game.tournament.LimitedOptions;
import mage.game.tournament.TournamentOptions;
import mage.players.net.UserData;
import mage.remote.Connection;
import mage.utils.MageVersion;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Stream;

/**
 * Bridge-only helpers for the UI: engine defaults (so the UI always sends complete engine objects),
 * screen lifecycle notifications, and the on-disk deck library (XMage .dck files, unchanged format).
 */
public final class BridgeService {

    private final BridgeClient client;
    private final CardService cards;
    private final Path deckDir;
    /**
     * The name last used to connect, kept in the data directory (the bridge's working directory) as well as in the
     * browser, so the home screen fills it in whichever browser or address opens Archmage.
     */
    private static final Path LAST_USERNAME = Path.of("last-username.txt").toAbsolutePath();
    /** the card search's format list, built once the database is ready and again after it changes */
    private volatile List<Map<String, Object>> formats;

    public BridgeService(BridgeClient client, CardService cards, Path deckDir) {
        this.client = client;
        this.cards = cards;
        this.deckDir = deckDir;
    }

    public Map<String, Object> getInfo() {
        MageVersion version = client.getVersion();
        Map<String, Object> info = new LinkedHashMap<>();
        info.put("version", version.toString());
        info.put("cardDatabaseReady", cards.isReady());
        info.put("deckDirectory", deckDir.toAbsolutePath().toString());
        // started by the release launcher (--app): the UI offers Quit, and the bridge exits once no tab is connected
        info.put("appMode", AppLifecycle.isAppMode());
        info.put("lastUsername", lastUsername());
        return info;
    }

    /**
     * Quits an app-mode bridge (the UI's Quit): it exits a moment after answering, running its shutdown hooks (a
     * hosted server is stopped). False, and nothing happens, for a bridge not started with {@code --app}.
     */
    public boolean quit() {
        return AppLifecycle.quit();
    }

    private static String lastUsername() {
        try {
            return Files.isRegularFile(LAST_USERNAME) ? Files.readString(LAST_USERNAME, StandardCharsets.UTF_8).strip() : "";
        } catch (IOException e) {
            return "";
        }
    }

    private static void rememberUsername(String username) {
        String name = username == null ? "" : username.strip();
        if (name.isEmpty() || name.equals(lastUsername())) {
            return;
        }
        try {
            Files.writeString(LAST_USERNAME, name, StandardCharsets.UTF_8);
        } catch (IOException e) {
            // only a convenience: the browser keeps the name too
        }
    }

    public ClientSettings.GamePrefs getDefaultGamePrefs() {
        return ClientSettings.defaultGamePrefs();
    }

    public UserData newUserData(ClientSettings.GamePrefs prefs) {
        return ClientSettings.userData(prefs);
    }

    public Connection newConnection(String host, int port, String username, String password,
                                    String knownUsernames, ClientSettings.GamePrefs prefs) {
        rememberUsername(username);
        return ClientSettings.connection(host, port, username, password, knownUsernames, prefs);
    }

    public MatchOptions newMatchOptions(String name, String gameType, boolean multiPlayer) {
        return new MatchOptions(name, gameType, multiPlayer);
    }

    public TournamentOptions newTournamentOptions(String name, String matchType, boolean singleMultiplayerGame) {
        return new TournamentOptions(name, matchType, singleMultiplayerGame);
    }

    /**
     * The UI's tournament options (createTournamentTable's argument) as NewTournamentDialog.getTournamentOptions built
     * them. JSON carries neither the {@code LimitedOptions} subclass nor a {@code Deck}, so a draft's options (they
     * have a {@code timing}) become {@code DraftOptions}, and a cube sent as {@code cubeFromDeckCards} (a
     * DeckCardLists) is loaded with {@code Deck.load(lists, true, true)} and its layouts cleared, or is an empty deck
     * when it can't be loaded.
     */
    static TournamentOptions tournamentOptions(JsonElement json) {
        JsonObject object = json.getAsJsonObject().deepCopy();
        JsonElement limited = object.remove("limitedOptions");
        TournamentOptions options = Json.GSON.fromJson(object, TournamentOptions.class);
        if (limited != null) {
            options.setLimitedOptions(limitedOptions(limited));
        }
        return options;
    }

    private static LimitedOptions limitedOptions(JsonElement json) {
        if (json.isJsonNull()) {
            return null;
        }
        JsonObject object = json.getAsJsonObject();
        JsonElement cube = object.remove("cubeFromDeckCards");
        object.remove("cubeFromDeck");
        JsonElement timing = object.get("timing");
        LimitedOptions options = timing != null && !timing.isJsonNull()
                ? Json.GSON.fromJson(object, DraftOptions.class)
                : Json.GSON.fromJson(object, LimitedOptions.class);
        if (cube != null && !cube.isJsonNull()) {
            Deck deck;
            try {
                deck = Deck.load(Json.GSON.fromJson(cube, DeckCardLists.class), true, true);
            } catch (GameException e) {
                deck = new Deck();
            }
            deck.clearLayouts();
            options.setCubeFromDeck(deck);
        }
        return options;
    }

    /** UI closed a game screen (game, watch or replay); see BridgeClient.closeGame. */
    public void closeGame(UUID gameId) {
        client.closeGame(gameId);
    }

    /** Reconnect fix once the UI has joined a started game; see BridgeClient.resendFirstGameData. */
    public boolean resendFirstGameData(UUID gameId) {
        return client.resendFirstGameData(gameId);
    }

    /**
     * A card popup for a name, as the old client built one. {@code kind} "CARD" and "CARD_DUNGEON" are the choice
     * dialog's hints (PickChoiceDialog.choiceHintShow); "LINK" is a card link in the log, chat or a prompt with no
     * matching game object (MageEditorPane.showCardPopup: a card, else a plane, else a dungeon). Null if none.
     */
    public mage.view.CardView namedCardView(String name, String kind) {
        if (name == null || name.isEmpty()) {
            return null;
        }
        if ("CARD_DUNGEON".equals(kind)) {
            return dungeonView(name);
        }
        mage.cards.repository.CardInfo card = mage.cards.repository.CardRepository.instance.findCards(name)
                .stream().findFirst().orElse(null);
        if (card != null) {
            return new mage.view.CardView("LINK".equals(kind) ? card.createMockCard() : card.createCard());
        }
        if (!"LINK".equals(kind)) {
            return null;
        }
        mage.constants.Planes plane = mage.constants.Planes.fromFullName(name);
        if (plane != null) {
            mage.game.command.Plane created = mage.game.command.Plane.createPlaneByFullName(name);
            if (created != null) {
                return new mage.view.CardView(new mage.view.PlaneView(created, null));
            }
        }
        return dungeonView(name);
    }

    private static mage.view.CardView dungeonView(String name) {
        mage.game.command.Dungeon dungeon = mage.game.command.Dungeon.createDungeon(name, false);
        return dungeon == null ? null : new mage.view.CardView(new mage.view.DungeonView(dungeon));
    }

    public void closeDraft(UUID draftId) {
        client.closeDraft(draftId);
    }

    /** Deck files below the library folder, as paths relative to it. */
    public List<String> listDecks() throws IOException {
        Files.createDirectories(deckDir);
        try (Stream<Path> files = Files.walk(deckDir)) {
            return files.filter(Files::isRegularFile)
                    .map(deckDir::relativize)
                    .map(Path::toString)
                    .sorted(String.CASE_INSENSITIVE_ORDER)
                    .toList();
        }
    }

    @NeedsCardDatabase
    public Map<String, Object> loadDeck(String relativePath) throws IOException {
        Path file = resolveDeck(relativePath);
        return cards.importDeck(file.getFileName().toString(), Files.readString(file, StandardCharsets.UTF_8));
    }

    /** Saves in XMage's native .dck format so decks stay interchangeable with other XMage clients. */
    public String saveDeck(String relativePath, DeckCardLists deck) throws IOException {
        String path = relativePath.endsWith(".dck") ? relativePath : relativePath + ".dck";
        Path file = resolveDeck(path);
        Files.createDirectories(file.getParent());
        Files.writeString(file, cards.exportDeck("XMAGE", deck).get("content"), StandardCharsets.UTF_8);
        return deckDir.relativize(file).toString();
    }

    /**
     * Keeps an XMage .dck file exactly as it is (its name, layout and comments too), so a deck from another XMage
     * client goes back to it unchanged; the caller has checked that the engine reads it.
     */
    public String saveDeckFile(String relativePath, String content) throws IOException {
        String path = relativePath.endsWith(".dck") ? relativePath : relativePath + ".dck";
        Path file = resolveDeck(path);
        Files.createDirectories(file.getParent());
        Files.writeString(file, content, StandardCharsets.UTF_8);
        return deckDir.relativize(file).toString();
    }

    /**
     * Appends text to a file in the {@code gamelogs} folder of the working directory, where the Swing client kept
     * its logs; {@code truncate} starts the file over (the draft log, DraftPickLogger, is written pick by pick).
     */
    public void appendGameLog(String fileName, String text, boolean truncate) throws IOException {
        Path dir = Path.of("gamelogs").toAbsolutePath().normalize();
        Path file = dir.resolve(fileName).normalize();
        if (!file.getParent().equals(dir)) {
            throw new IllegalArgumentException("Log file name must be a plain file name: " + fileName);
        }
        Files.createDirectories(dir);
        if (truncate) {
            Files.writeString(file, text, StandardCharsets.UTF_8);
        } else {
            Files.writeString(file, text, StandardCharsets.UTF_8,
                    java.nio.file.StandardOpenOption.CREATE, java.nio.file.StandardOpenOption.APPEND);
        }
    }

    /** Add Land dialog: the sets basics may come from and the deck's default one */
    @NeedsCardDatabase
    public Map<String, Object> addLandOptions(DeckCardLists deck, boolean freeMode) throws mage.game.GameException {
        return AddLands.options(deck, freeMode);
    }

    /** Add Land dialog, "Suggest lands": plains, islands, swamps, mountains, forests to reach the deck size */
    @NeedsCardDatabase
    public int[] suggestLands(int deckSize, DeckCardLists deck) throws mage.game.GameException {
        return AddLands.suggest(deckSize, deck);
    }

    /** Add Land dialog, "Add lands": random printings by basic land name ({"Forest": 8, ...}) */
    @NeedsCardDatabase
    public Map<String, Object> pickLands(String landSetName, Map<String, Integer> counts, boolean useFullArt, boolean freeMode) {
        return AddLands.pick(landSetName, counts, useFullArt, freeMode);
    }

    /**
     * The card search's set/format combobox (ConstructedFormats.getTypes()), in order, each with the set codes
     * it stands for; "- All Sets" has none, meaning no set filter.
     */
    @NeedsCardDatabase
    public List<Map<String, Object>> constructedFormats() {
        List<Map<String, Object>> cached = formats;
        return cached != null ? cached : buildFormats();
    }

    /** Once the card database is ready: builds the format list, and has it built again whenever the sets change. */
    void prepareFormats() {
        ExpansionRepository.instance.subscribe(event -> {
            if (event.getEventType() == RepositoryEvent.RepositoryEventType.DB_UPDATED) {
                synchronized (ConstructedFormats.class) {
                    formats = null;
                }
            }
        });
        buildFormats();
    }

    private List<Map<String, Object>> buildFormats() {
        // buildLists() clears and refills static lists (it locks ConstructedFormats.class): reading them while
        // another build runs listed every set twice. The Swing client built them once, on its one UI thread.
        synchronized (ConstructedFormats.class) {
            ConstructedFormats.buildLists();
            List<Map<String, Object>> result = new ArrayList<>();
            for (String name : ConstructedFormats.getTypes()) {
                Map<String, Object> entry = new LinkedHashMap<>();
                entry.put("name", name);
                entry.put("setCodes", ConstructedFormats.getSetsByFormat(name));
                result.add(entry);
            }
            List<Map<String, Object>> built = List.copyOf(result);
            formats = built;
            return built;
        }
    }

    /** the deck editor's legality panel: each format validator, the EDH power level, brackets 1-5 */
    @NeedsCardDatabase
    public List<Map<String, Object>> legality(DeckCardLists deck) throws mage.game.GameException {
        return Legality.check(deck);
    }

    /** {@link #legality} without waiting for the slow validators: their labels come pending (legalitySlow) */
    @NeedsCardDatabase
    public List<Map<String, Object>> legalityQuick(DeckCardLists deck) throws mage.game.GameException {
        return Legality.quick(deck);
    }

    /** the slow validators' labels (Historical Type 2), in order: what legalityQuick left pending */
    @NeedsCardDatabase
    public List<Map<String, Object>> legalitySlow(DeckCardLists deck) throws mage.game.GameException {
        return Legality.slow(deck);
    }

    /**
     * The generator dialog's deck sizes (40, 60, 100) that {@code format} allows as they are: a commander deck is
     * always 100 cards, a constructed format at least 60; the generator makes a smaller choice the next one allowed.
     */
    public List<Integer> generatorDeckSizes(String format, boolean commander) {
        return DeckGeneratorRules.allowedDeckSizes(format, commander);
    }

    /** the deck editor's Generate button, with the generator dialog's choices */
    @NeedsCardDatabase
    public DeckCardLists generateDeck(DeckGenerator.Options options) {
        return DeckGenerator.generateDeck(options);
    }

    /**
     * The card search's "Open Booster": one booster of the set (ExpansionSet.createBooster), as printings;
     * null when the set is unknown (the old selector then did nothing).
     */
    @NeedsCardDatabase
    public List<Map<String, String>> openBooster(String setCode) {
        mage.cards.ExpansionSet set = mage.cards.Sets.getInstance().get(setCode);
        if (set == null) {
            return null;
        }
        List<Map<String, String>> result = new ArrayList<>();
        for (mage.cards.Card card : set.createBooster()) {
            result.add(CardService.printing(null, card.getExpansionSetCode(), card.getCardNumber()));
        }
        return result;
    }

    /** the card names Penny Dreadful allows (PennyDreadfulLegalityUtil) */
    public java.util.Set<String> pennyDreadfulNames() {
        return mage.cards.decks.PennyDreadfulLegalityUtil.getLegalCardList().keySet();
    }

    private Path resolveDeck(String relativePath) {
        Path file = deckDir.resolve(relativePath).normalize();
        if (!file.startsWith(deckDir.normalize())) {
            throw new IllegalArgumentException("Deck path escapes the deck library: " + relativePath);
        }
        return file;
    }
}
