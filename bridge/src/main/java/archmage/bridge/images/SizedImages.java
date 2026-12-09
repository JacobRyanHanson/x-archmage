package archmage.bridge.images;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Card images shrunk to the exact pixel width they are shown at. A browser shrinking a 488px scan to a 130px card
 * blurs the printed text (and can even run glyphs together); a Lanczos-3 resample here keeps it as sharp as that
 * size allows, and the page then shows the result pixel for pixel. Rendering only: the image the card shows is the
 * same one, at a different size. Results are kept in memory (they are small, and quick to make again).
 */
public final class SizedImages {

    /** the full-card scans, smallest first, with their widths */
    private static final ImageService.Version[] SOURCES = {
            ImageService.Version.NORMAL, ImageService.Version.LARGE, ImageService.Version.PNG};
    private static final int[] SOURCE_WIDTHS = {488, 672, 745};
    public static final int MAX_WIDTH = 745;
    private static final long CACHE_BYTES = 96L * 1024 * 1024;

    private final ImageService images;
    private final Map<String, byte[]> cache = new LinkedHashMap<>(256, 0.75f, true);
    /** sizes being made now: a second request for one waits for it instead of making it again */
    private final Map<String, CompletableFuture<Optional<byte[]>>> inFlight = new ConcurrentHashMap<>();
    private long cachedBytes;

    public SizedImages(ImageService images) {
        this.images = images;
    }

    /** The printed border's share of a scan's width and height (the table's borderless cards leave it out). */
    private static final double BORDER_X = 0.1 / 1.1 / 2;
    private static final double BORDER_Y = 0.07 / 1.07 / 2;

    /**
     * The card as a PNG {@code width} px wide; {@code height} px tall when given (the card cut to fill it, as CSS
     * object-fit: cover would), else in proportion. Borderless: the printed border cut off first. Empty when there
     * is no image for the card.
     */
    public Optional<byte[]> png(ImageService.CardKey key, int width, int height, boolean borderless) throws IOException {
        int w = Math.max(16, Math.min(width, MAX_WIDTH));
        int h = height > 0 ? Math.max(16, Math.min(height, MAX_WIDTH * 2)) : 0;
        String id = key + "@" + w + "x" + h + (borderless ? "b" : "");
        synchronized (cache) {
            byte[] hit = cache.get(id);
            if (hit != null) {
                return Optional.of(hit);
            }
        }
        CompletableFuture<Optional<byte[]>> mine = new CompletableFuture<>();
        CompletableFuture<Optional<byte[]>> existing = inFlight.putIfAbsent(id, mine);
        if (existing != null) {
            try {
                return existing.join();
            } catch (CompletionException e) {
                if (e.getCause() instanceof IOException) {
                    throw (IOException) e.getCause();
                }
                throw e;
            }
        }
        try {
            Optional<byte[]> result = render(key, id, w, h, borderless);
            mine.complete(result);
            return result;
        } catch (IOException | RuntimeException e) {
            mine.completeExceptionally(e);
            throw e;
        } finally {
            inFlight.remove(id);
        }
    }

    private Optional<byte[]> render(ImageService.CardKey key, String id, int w, int h, boolean borderless) throws IOException {
        Optional<Path> source = Optional.empty();
        int needed = borderless ? (int) Math.ceil(w * 1.1) : w;
        for (int i = 0; i < SOURCES.length && source.isEmpty(); i++) {
            if (SOURCE_WIDTHS[i] >= needed || i == SOURCES.length - 1) {
                source = images.image(key, SOURCES[i]);
            }
        }
        if (source.isEmpty()) {
            source = images.image(key, ImageService.Version.NORMAL);
        }
        if (source.isEmpty()) {
            return Optional.empty();
        }
        BufferedImage original = ImageIO.read(source.get().toFile());
        if (original == null) {
            return Optional.empty();
        }
        BufferedImage cut = original;
        if (borderless) {
            int bx = (int) Math.round(original.getWidth() * BORDER_X);
            int by = (int) Math.round(original.getHeight() * BORDER_Y);
            cut = cut.getSubimage(bx, by, cut.getWidth() - 2 * bx, cut.getHeight() - 2 * by);
        }
        int th = h > 0 ? h : Math.max(1, Math.round(cut.getHeight() * (float) w / cut.getWidth()));
        // cover: the part of the scan with the target's proportions, centred
        double aspect = (double) w / th;
        int cw = cut.getWidth();
        int ch = cut.getHeight();
        if ((double) cw / ch > aspect) {
            int keep = (int) Math.round(ch * aspect);
            cut = cut.getSubimage((cw - keep) / 2, 0, keep, ch);
        } else {
            int keep = (int) Math.round(cw / aspect);
            cut = cut.getSubimage(0, (ch - keep) / 2, cw, keep);
        }
        BufferedImage result = w == cut.getWidth() && th == cut.getHeight() ? cut : lanczos(cut, w, th);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(result, "png", out);
        byte[] bytes = out.toByteArray();
        synchronized (cache) {
            byte[] previous = cache.put(id, bytes);
            cachedBytes += bytes.length - (previous == null ? 0 : previous.length);
            var it = cache.entrySet().iterator();
            while (cachedBytes > CACHE_BYTES && it.hasNext()) {
                cachedBytes -= it.next().getValue().length;
                it.remove();
            }
        }
        return Optional.of(bytes);
    }

    /** Lanczos-3 resample (separable, on premultiplied colour so transparent corners leave no dark fringe). */
    static BufferedImage lanczos(BufferedImage src, int tw, int th) {
        int sw = src.getWidth();
        int sh = src.getHeight();
        boolean alpha = src.getColorModel().hasAlpha();
        int[] px = src.getRGB(0, 0, sw, sh, null, 0, sw);
        float[][] in = new float[4][sw * sh];
        for (int i = 0; i < px.length; i++) {
            int p = px[i];
            float a = alpha ? ((p >>> 24) & 0xff) / 255f : 1f;
            in[0][i] = a;
            in[1][i] = ((p >> 16) & 0xff) * a;
            in[2][i] = ((p >> 8) & 0xff) * a;
            in[3][i] = (p & 0xff) * a;
        }
        float[][] mid = new float[4][tw * sh];
        Weights horizontal = weights(sw, tw);
        for (int y = 0; y < sh; y++) {
            for (int x = 0; x < tw; x++) {
                int start = horizontal.start[x];
                float[] k = horizontal.k[x];
                for (int c = 0; c < 4; c++) {
                    float sum = 0;
                    float[] row = in[c];
                    int base = y * sw + start;
                    for (int j = 0; j < k.length; j++) {
                        sum += row[base + j] * k[j];
                    }
                    mid[c][y * tw + x] = sum;
                }
            }
        }
        Weights vertical = weights(sh, th);
        int[] outPx = new int[tw * th];
        for (int y = 0; y < th; y++) {
            int start = vertical.start[y];
            float[] k = vertical.k[y];
            for (int x = 0; x < tw; x++) {
                float[] v = new float[4];
                for (int c = 0; c < 4; c++) {
                    float sum = 0;
                    float[] col = mid[c];
                    for (int j = 0; j < k.length; j++) {
                        sum += col[(start + j) * tw + x] * k[j];
                    }
                    v[c] = sum;
                }
                float a = Math.max(0f, Math.min(1f, v[0]));
                int ai = Math.round(a * 255);
                int r = a > 0 ? clamp(v[1] / a) : 0;
                int g = a > 0 ? clamp(v[2] / a) : 0;
                int b = a > 0 ? clamp(v[3] / a) : 0;
                outPx[y * tw + x] = (alpha ? ai << 24 : 0xff000000) | (r << 16) | (g << 8) | b;
            }
        }
        BufferedImage out = new BufferedImage(tw, th, alpha ? BufferedImage.TYPE_INT_ARGB : BufferedImage.TYPE_INT_RGB);
        out.setRGB(0, 0, tw, th, outPx, 0, tw);
        return out;
    }

    private static int clamp(float v) {
        return Math.max(0, Math.min(255, Math.round(v)));
    }

    private record Weights(int[] start, float[][] k) {
    }

    /** for each target pixel, the first source pixel it reads and the normalised kernel over its window */
    private static Weights weights(int from, int to) {
        double scale = (double) from / to;
        double support = 3 * Math.max(1, scale);
        int[] start = new int[to];
        float[][] k = new float[to][];
        for (int i = 0; i < to; i++) {
            double centre = (i + 0.5) * scale - 0.5;
            int lo = Math.max(0, (int) Math.floor(centre - support) + 1);
            int hi = Math.min(from - 1, (int) Math.ceil(centre + support) - 1);
            float[] w = new float[hi - lo + 1];
            double total = 0;
            for (int j = lo; j <= hi; j++) {
                double t = (j - centre) / Math.max(1, scale);
                double value = lanczos3(t);
                w[j - lo] = (float) value;
                total += value;
            }
            for (int j = 0; j < w.length; j++) {
                w[j] /= (float) total;
            }
            start[i] = lo;
            k[i] = w;
        }
        return new Weights(start, k);
    }

    private static double lanczos3(double t) {
        if (t == 0) {
            return 1;
        }
        if (Math.abs(t) >= 3) {
            return 0;
        }
        double p = Math.PI * t;
        return 3 * Math.sin(p) * Math.sin(p / 3) / (p * p);
    }
}
