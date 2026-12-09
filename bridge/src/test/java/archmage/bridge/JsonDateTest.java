package archmage.bridge;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Date;
import org.junit.jupiter.api.Test;

class JsonDateTest {

    private static final class Stamped {
        Date time;
        Date none;
    }

    @Test
    void datesAreUtcInstants() {
        Stamped stamped = new Stamped();
        stamped.time = new Date(1_796_735_040_000L);
        assertThat(Json.GSON.toJson(stamped)).isEqualTo("{\"time\":\"2026-12-08T13:04:00Z\",\"none\":null}");
    }

    @Test
    void datesReadBackFromIsoOrMillis() {
        assertThat(Json.GSON.fromJson("{\"time\":\"2026-12-08T13:04:00Z\"}", Stamped.class).time.getTime())
                .isEqualTo(1_796_735_040_000L);
        assertThat(Json.GSON.fromJson("{\"time\":1796735040000,\"none\":null}", Stamped.class).time.getTime())
                .isEqualTo(1_796_735_040_000L);
    }
}
