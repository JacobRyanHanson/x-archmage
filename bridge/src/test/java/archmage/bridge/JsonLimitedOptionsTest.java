package archmage.bridge;

import static org.assertj.core.api.Assertions.assertThat;

import com.google.gson.JsonParser;
import mage.game.draft.DraftOptions;
import mage.game.tournament.LimitedOptions;
import mage.game.tournament.TournamentOptions;
import org.junit.jupiter.api.Test;

/** The UI's tournament options become the engine objects NewTournamentDialog built (BridgeService.tournamentOptions). */
class JsonLimitedOptionsTest {

    private static TournamentOptions read(String json) {
        return BridgeService.tournamentOptions(JsonParser.parseString(json));
    }

    @Test
    void draftOptionsKeepTheirTiming() {
        TournamentOptions options = read(
                "{\"name\":\"T\",\"limitedOptions\":{\"timing\":\"REGULAR\",\"sets\":[\"M10\",\"M10\",\"M10\"],\"constructionTime\":600}}");
        assertThat(options.getName()).isEqualTo("T");
        assertThat(options.getLimitedOptions()).isInstanceOf(DraftOptions.class);
        assertThat(((DraftOptions) options.getLimitedOptions()).getTiming()).isEqualTo(DraftOptions.TimingOption.REGULAR);
        assertThat(options.getLimitedOptions().getSetCodes()).containsExactly("M10", "M10", "M10");
        assertThat(options.getLimitedOptions().getConstructionTime()).isEqualTo(600);
    }

    @Test
    void otherOptionsStayPlain() {
        TournamentOptions options = read("{\"limitedOptions\":{\"sets\":[\"M10\"],\"timing\":null,\"cubeFromDeck\":null}}");
        assertThat(options.getLimitedOptions().getClass()).isEqualTo(LimitedOptions.class);
        assertThat(options.getLimitedOptions().getCubeFromDeck()).isNull();
    }

    @Test
    void noLimitedOptionsStayNone() {
        assertThat(read("{\"name\":\"T\"}").getLimitedOptions()).isNull();
        assertThat(read("{\"name\":\"T\",\"limitedOptions\":null}").getLimitedOptions()).isNull();
    }

    @Test
    void aCubeDeckBecomesADeck() {
        TournamentOptions options = read("{\"limitedOptions\":{\"timing\":\"BEGINNER\",\"draftCubeName\":\"Cube From Deck\","
                + "\"cubeFromDeckCards\":{\"name\":\"cube\",\"cards\":[],\"sideboard\":[]}}}");
        assertThat(options.getLimitedOptions().getCubeFromDeck()).isNotNull();
        assertThat(options.getLimitedOptions().getCubeFromDeck().getCards()).isEmpty();
    }

    @Test
    void theDispatcherReadsTournamentOptionsThatWay() {
        RpcDispatcher rpc = new RpcDispatcher();
        rpc.readArgument(TournamentOptions.class, BridgeService::tournamentOptions);
        Object options = rpc.convert(JsonParser.parseString("{\"limitedOptions\":{\"timing\":\"REGULAR\"}}"),
                TournamentOptions.class);
        assertThat(((TournamentOptions) options).getLimitedOptions()).isInstanceOf(DraftOptions.class);
    }

    @Test
    void draftOptionsGoOutWithTheirTiming() {
        DraftOptions draft = new DraftOptions();
        draft.setTiming(DraftOptions.TimingOption.PROFESSIONAL);
        TournamentOptions options = new TournamentOptions("T", "", false);
        options.setLimitedOptions(draft);
        assertThat(Json.GSON.toJson(options)).contains("\"timing\":\"PROFESSIONAL\"");
    }
}
