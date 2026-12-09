package archmage.bridge;

import static org.assertj.core.api.Assertions.assertThat;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.google.gson.JsonSerializer;
import com.google.gson.ToNumberPolicy;
import com.google.gson.TypeAdapter;
import com.google.gson.TypeAdapterFactory;
import com.google.gson.reflect.TypeToken;
import com.google.gson.stream.JsonReader;
import com.google.gson.stream.JsonWriter;
import java.io.IOException;
import java.lang.reflect.Field;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import mage.cards.decks.Deck;
import mage.cards.decks.DeckCardLists;
import mage.game.GameException;
import mage.game.draft.DraftOptions;
import mage.game.tournament.LimitedOptions;
import mage.game.tournament.TournamentOptions;
import mage.view.CardView;
import mage.view.CardsView;
import mage.view.ExileView;
import mage.view.MutateView;
import org.junit.jupiter.api.Test;
import sun.misc.Unsafe;

/**
 * The codec's map-with-fields factory and the explicit tournament options step give exactly what the former
 * special cases in the codec gave (copied here as the reference).
 */
class JsonEquivalenceTest {

    /** the former NAMED_CARDS serializer */
    private static final JsonSerializer<CardsView> OLD_NAMED_CARDS = (src, type, context) -> {
        JsonObject out = new JsonObject();
        if (src instanceof ExileView) {
            out.add("name", context.serialize(((ExileView) src).getName()));
            out.add("id", context.serialize(((ExileView) src).getId()));
        } else if (src instanceof MutateView) {
            out.add("name", context.serialize(((MutateView) src).getName()));
            out.add("id", context.serialize(((MutateView) src).getId()));
        }
        out.add("cards", context.serialize(new LinkedHashMap<>(src)));
        return out;
    };

    /** the former LIMITED_OPTIONS factory (reading only) */
    private static final TypeAdapterFactory OLD_LIMITED_OPTIONS = new TypeAdapterFactory() {
        @Override
        @SuppressWarnings("unchecked")
        public <T> TypeAdapter<T> create(Gson gson, TypeToken<T> type) {
            if (type.getRawType() != LimitedOptions.class) {
                return null;
            }
            TypeAdapter<LimitedOptions> plain = gson.getDelegateAdapter(this, TypeToken.get(LimitedOptions.class));
            TypeAdapter<DraftOptions> draft = gson.getAdapter(DraftOptions.class);
            TypeAdapter<DeckCardLists> lists = gson.getAdapter(DeckCardLists.class);
            TypeAdapter<JsonElement> tree = gson.getAdapter(JsonElement.class);
            return (TypeAdapter<T>) new TypeAdapter<LimitedOptions>() {
                @Override
                public void write(JsonWriter out, LimitedOptions value) throws IOException {
                    throw new UnsupportedOperationException();
                }

                @Override
                public LimitedOptions read(JsonReader in) throws IOException {
                    JsonElement element = tree.read(in);
                    if (element == null || element.isJsonNull()) {
                        return null;
                    }
                    JsonObject object = element.getAsJsonObject();
                    JsonElement cube = object.remove("cubeFromDeckCards");
                    object.remove("cubeFromDeck");
                    JsonElement timing = object.get("timing");
                    LimitedOptions options = timing != null && !timing.isJsonNull()
                            ? draft.fromJsonTree(object)
                            : plain.fromJsonTree(object);
                    if (cube != null && !cube.isJsonNull()) {
                        Deck deck;
                        try {
                            deck = Deck.load(lists.fromJsonTree(cube), true, true);
                        } catch (GameException e) {
                            deck = new Deck();
                        }
                        deck.clearLayouts();
                        options.setCubeFromDeck(deck);
                    }
                    return options;
                }
            };
        }
    };

    private static final Gson OLD = new GsonBuilder()
            .serializeNulls()
            .enableComplexMapKeySerialization()
            .serializeSpecialFloatingPointValues()
            .setObjectToNumberStrategy(ToNumberPolicy.LONG_OR_DOUBLE)
            .disableHtmlEscaping()
            .registerTypeAdapterFactory(OLD_LIMITED_OPTIONS)
            .registerTypeAdapter(ExileView.class, OLD_NAMED_CARDS)
            .registerTypeAdapter(MutateView.class, OLD_NAMED_CARDS)
            .create();

    private static final class Board {
        List<ExileView> exiles;
        CardsView any;
        MutateView mutated;
        CardsView plain;
    }

    @Test
    void exileAndMutateViewsGoOutAsBefore() throws Exception {
        Board board = new Board();
        board.exiles = List.of(named(ExileView.class, "Exile of Banisher Priest"), named(ExileView.class, null));
        board.any = named(ExileView.class, "as a CardsView");
        board.mutated = named(MutateView.class, "Mutated");
        board.plain = new CardsView();
        board.plain.put(UUID.fromString("00000000-0000-0000-0000-000000000009"), allocate(CardView.class));

        String now = Json.GSON.toJson(board);
        assertThat(now).isEqualTo(OLD.toJson(board));
        assertThat(now).contains("{\"name\":\"Mutated\",\"id\":\"00000000-0000-0000-0000-000000000001\",\"cards\":{\"");
        assertThat(Json.GSON.toJson(board.mutated)).isEqualTo(OLD.toJson(board.mutated));
        assertThat(Json.GSON.toJson(null, MutateView.class)).isEqualTo("null");
    }

    @Test
    void libraryMapsStayPlainMaps() {
        Map<?, ?> parsed = Json.GSON.fromJson("{\"a\":1}", Map.class); // a Gson LinkedTreeMap
        assertThat(Json.GSON.toJson(parsed)).isEqualTo("{\"a\":1}");
    }

    @Test
    void tournamentOptionsAreReadAsBefore() {
        for (String json : List.of(
                "{\"name\":\"T\",\"limitedOptions\":{\"timing\":\"REGULAR\",\"sets\":[\"M10\"],\"constructionTime\":600}}",
                "{\"name\":\"T\",\"limitedOptions\":{\"sets\":[\"M10\"],\"timing\":null,\"cubeFromDeck\":null,\"numberBoosters\":3}}",
                "{\"name\":\"C\",\"limitedOptions\":{\"timing\":\"BEGINNER\",\"draftCubeName\":\"Cube From Deck\","
                        + "\"cubeFromDeckCards\":{\"name\":\"cube\",\"cards\":[],\"sideboard\":[]}}}",
                "{\"name\":\"N\",\"limitedOptions\":null,\"numberRounds\":2}",
                "{\"name\":\"A\"}")) {
            TournamentOptions before = OLD.fromJson(json, TournamentOptions.class);
            TournamentOptions now = BridgeService.tournamentOptions(JsonParser.parseString(json));
            assertThat(now.getLimitedOptions() == null ? null : now.getLimitedOptions().getClass())
                    .isEqualTo(before.getLimitedOptions() == null ? null : before.getLimitedOptions().getClass());
            assertThat(Json.GSON.toJson(now)).isEqualTo(Json.GSON.toJson(before));
        }
    }

    private static <T> T named(Class<T> type, String name) throws Exception {
        T view = allocate(type);
        set(view, type.getDeclaredField("name"), name);
        set(view, type.getDeclaredField("id"), UUID.fromString("00000000-0000-0000-0000-000000000001"));
        ((CardsView) view).put(UUID.fromString("00000000-0000-0000-0000-000000000002"), allocate(CardView.class));
        return view;
    }

    private static void set(Object target, Field field, Object value) throws IllegalAccessException {
        field.setAccessible(true);
        field.set(target, value);
    }

    /** engine views only come from a running game: made bare here, their maps usable (HashMap sizes itself) */
    private static <T> T allocate(Class<T> type) throws Exception {
        Field field = Unsafe.class.getDeclaredField("theUnsafe");
        field.setAccessible(true);
        return type.cast(((Unsafe) field.get(null)).allocateInstance(type));
    }
}
