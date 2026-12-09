package archmage.bridge.images;

import static org.assertj.core.api.Assertions.assertThat;

import java.awt.image.BufferedImage;
import org.junit.jupiter.api.Test;

class SizedImagesTest {

    @Test
    void resamplesToTheRequestedSizeKeepingFlatColour() {
        BufferedImage src = new BufferedImage(488, 680, BufferedImage.TYPE_INT_RGB);
        for (int y = 0; y < 680; y++) {
            for (int x = 0; x < 488; x++) {
                src.setRGB(x, y, 0x3a7f20);
            }
        }
        BufferedImage out = SizedImages.lanczos(src, 131, 183);
        assertThat(out.getWidth()).isEqualTo(131);
        assertThat(out.getHeight()).isEqualTo(183);
        assertThat(out.getRGB(0, 0) & 0xffffff).isEqualTo(0x3a7f20);
        assertThat(out.getRGB(65, 91) & 0xffffff).isEqualTo(0x3a7f20);
        assertThat(out.getRGB(130, 182) & 0xffffff).isEqualTo(0x3a7f20);
    }

    @Test
    void transparentCornersLeaveNoDarkFringe() {
        BufferedImage src = new BufferedImage(100, 100, BufferedImage.TYPE_INT_ARGB);
        for (int y = 0; y < 100; y++) {
            for (int x = 0; x < 100; x++) {
                // white card, its left half fully transparent black
                src.setRGB(x, y, x < 50 ? 0x00000000 : 0xffffffff);
            }
        }
        BufferedImage out = SizedImages.lanczos(src, 25, 25);
        int edge = out.getRGB(12, 12);
        // wherever the edge is partly covered, its colour is still white (premultiplied resampling)
        if (((edge >>> 24) & 0xff) > 0) {
            assertThat(edge & 0xffffff).isEqualTo(0xffffff);
        }
        assertThat((out.getRGB(0, 12) >>> 24) & 0xff).isEqualTo(0);
        assertThat(out.getRGB(24, 12)).isEqualTo(0xffffffff);
    }
}
