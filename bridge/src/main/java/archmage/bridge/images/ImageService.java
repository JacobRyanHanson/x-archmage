package archmage.bridge.images;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import org.apache.log4j.Logger;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.Duration;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Resolves and caches card images from Scryfall.
 * <p>
 * Image identity follows the former Swing client exactly (ImageCache#getKey and ScryfallImageSource):
 * name = imageFileName (or card name) without " Token", plus set code, card number and image number;
 * an empty or "0" card number marks a token. Set/token/direct-link tables are the client's own
 * {@link ScryfallImageSupportCards} and {@link ScryfallImageSupportTokens}.
 */
public final class ImageService {

    private static final Logger LOGGER = Logger.getLogger(ImageService.class);
    /** Scryfall asks clients for 50-100 ms between API requests. */
    private static final long API_DELAY_MS = 100;
    private static final String USER_AGENT = "Archmage/1.0 (XMage client)";
    /** How long a card Scryfall had no image for is not asked about again (the 404's max-age says the same). */
    public static final long MISS_TTL_SECONDS = 3600;
    private static final int MAX_MISSES = 10_000;

    public enum Version {
        /** 146×204 jpg, 488×680 jpg, 672×936 jpg, 745×1040 lossless png (sharpest), 626×457-ish art crop jpg. */
        SMALL("small"), NORMAL("normal"), LARGE("large"), PNG("png"), ART_CROP("art_crop");

        final String scryfall;

        Version(String scryfall) {
            this.scryfall = scryfall;
        }

        public static Version parse(String value) {
            for (Version version : values()) {
                if (version.scryfall.equalsIgnoreCase(value) || version.name().equalsIgnoreCase(value)) {
                    return version;
                }
            }
            return NORMAL;
        }
    }

    public record CardKey(String name, String set, String number, int imageNumber) {

        boolean isToken() {
            return number == null || number.isEmpty() || "0".equals(number) || "null".equals(number);
        }
    }

    private final Path cacheDir;
    private final HttpClient http = HttpClient.newBuilder()
            .followRedirects(HttpClient.Redirect.ALWAYS)
            .connectTimeout(Duration.ofSeconds(10))
            .build();
    private final Map<Path, CompletableFuture<Optional<Path>>> inFlight = new ConcurrentHashMap<>();
    /** cache files Scryfall had no image for, with when to look again (epoch ms) */
    private final Map<Path, Long> misses = new ConcurrentHashMap<>();
    /** Scryfall API calls go out one at a time, API_DELAY_MS apart; urgent ones before the others waiting */
    private final Object apiGate = new Object();
    private long lastApiCall;
    private int urgentWaiting;
    /** this thread's image is one the player is looking at (a chosen or pointed-at card, their deck) */
    private static final ThreadLocal<Boolean> URGENT = ThreadLocal.withInitial(() -> false);

    /** runs {@code work} with its Scryfall API calls ahead of the other images' */
    public static void urgently(Runnable work) {
        URGENT.set(true);
        try {
            work.run();
        } finally {
            URGENT.remove();
        }
    }

    public ImageService(Path cacheDir) {
        this.cacheDir = cacheDir;
    }

    /**
     * Local file with the image, downloading it on first use; empty when Scryfall has no image (remembered for
     * {@link #MISS_TTL_SECONDS}). A failed download (Scryfall busy or out of reach) throws instead, not remembered.
     */
    public Optional<Path> image(CardKey key, Version version) {
        Path file = cacheFile(key, version);
        if (Files.exists(file)) {
            return Optional.of(file);
        }
        Long retryAt = misses.get(file);
        if (retryAt != null) {
            if (retryAt > System.currentTimeMillis()) {
                return Optional.empty();
            }
            misses.remove(file, retryAt);
        }
        CompletableFuture<Optional<Path>> mine = new CompletableFuture<>();
        CompletableFuture<Optional<Path>> existing = inFlight.putIfAbsent(file, mine);
        if (existing != null) {
            return existing.join();
        }
        try {
            Optional<Path> result = download(key, version, file);
            if (result.isEmpty()) {
                rememberMiss(file);
            }
            mine.complete(result);
            return result;
        } catch (IOException | RuntimeException e) {
            // not a miss: Scryfall busy or out of reach, so this request fails (uncached) and the next tries again
            LOGGER.warn("Image lookup failed for " + key + ": " + e.getMessage());
            RuntimeException failure = e instanceof RuntimeException r ? r : new UncheckedIOException((IOException) e);
            mine.completeExceptionally(failure);
            throw failure;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            mine.complete(Optional.empty());
            return Optional.empty();
        } finally {
            inFlight.remove(file);
        }
    }

    private void rememberMiss(Path file) {
        long now = System.currentTimeMillis();
        if (misses.size() >= MAX_MISSES) {
            misses.values().removeIf(retryAt -> retryAt <= now);
            if (misses.size() >= MAX_MISSES) {
                misses.clear();
            }
        }
        misses.put(file, now + MISS_TTL_SECONDS * 1000);
    }

    private Optional<Path> download(CardKey key, Version version, Path target) throws IOException, InterruptedException {
        Optional<String> url = resolveImageUrl(key, version);
        if (url.isEmpty()) {
            return Optional.empty();
        }
        HttpResponse<Path> response = send(url.get(), HttpResponse.BodyHandlers.ofFile(tempFileFor(target)));
        if (response.statusCode() != 200) {
            Files.deleteIfExists(response.body());
            return notFound(response);
        }
        Files.createDirectories(target.getParent());
        Files.move(response.body(), target, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
        return Optional.of(target);
    }

    Optional<String> resolveImageUrl(CardKey key, Version version) throws IOException, InterruptedException {
        if (key.isToken()) {
            String link = ScryfallImageSupportTokens.findTokenLink(key.set(), key.name(), key.imageNumber());
            return link == null ? Optional.empty() : imageFromLink(link, key.name(), version);
        }
        String direct = ScryfallImageSupportCards.findDirectDownloadLink(key.set(), key.name(), key.number());
        if (direct != null) {
            return imageFromLink(direct, key.name(), version);
        }
        String set = ScryfallImageSupportCards.findScryfallSetCode(key.set());
        String number = transformCardNumberFromXmageToScryfall(key.number());
        String base = "https://api.scryfall.com/cards/" + encode(set) + "/" + encode(number);
        Optional<String> english = imageFromCardJson(base + "/en", key.name(), version);
        return english.isPresent() ? english : imageFromCardJson(base + "?include_variations=true", key.name(), version);
    }

    /**
     * Scryfall has no such card or image (404): empty, and remembered as a miss. Any other answer (429 too many
     * requests, a server error) is a failure for now, thrown so it isn't remembered and the next request tries again.
     */
    private static <T> Optional<T> notFound(HttpResponse<?> response) throws IOException {
        if (response.statusCode() == 404) {
            return Optional.empty();
        }
        throw new IOException("HTTP " + response.statusCode() + " from " + response.uri());
    }

    private Optional<String> imageFromLink(String link, String name, Version version) throws IOException, InterruptedException {
        if (!ScryfallImageSupportCards.isApiLink(link)) {
            // direct image or "?format=image" api link: ask for the requested size on api links
            boolean formatImage = link.contains("format=image");
            return Optional.of(formatImage ? link + "&version=" + version.scryfall : link);
        }
        // api link to card json (ends with "/" by convention): english first, then any language
        String trimmed = link.endsWith("/") ? link.substring(0, link.length() - 1) : link;
        Optional<String> english = imageFromCardJson(trimmed + "/en", name, version);
        return english.isPresent() ? english : imageFromCardJson(trimmed, name, version);
    }

    private Optional<String> imageFromCardJson(String apiUrl, String name, Version version) throws IOException, InterruptedException {
        HttpResponse<String> response = send(apiUrl, HttpResponse.BodyHandlers.ofString());
        if (response.statusCode() != 200) {
            return notFound(response);
        }
        JsonObject card = JsonParser.parseString(response.body()).getAsJsonObject();
        if (card.has("card_faces") && !card.has("image_uris")) {
            // multi-faced card with an image per face: pick the face that matches the requested name
            JsonArray faces = card.getAsJsonArray("card_faces");
            JsonObject chosen = faces.get(0).getAsJsonObject();
            for (JsonElement face : faces) {
                JsonObject candidate = face.getAsJsonObject();
                if (candidate.has("name") && candidate.get("name").getAsString().equalsIgnoreCase(name)) {
                    chosen = candidate;
                }
            }
            return imageUri(chosen, version);
        }
        return imageUri(card, version);
    }

    private static Optional<String> imageUri(JsonObject object, Version version) {
        if (!object.has("image_uris")) {
            return Optional.empty();
        }
        JsonObject uris = object.getAsJsonObject("image_uris");
        return uris.has(version.scryfall) ? Optional.of(uris.get(version.scryfall).getAsString()) : Optional.empty();
    }

    private <T> HttpResponse<T> send(String url, HttpResponse.BodyHandler<T> handler) throws IOException, InterruptedException {
        if (url.startsWith("https://api.scryfall.com")) {
            throttle();
        }
        HttpRequest request = HttpRequest.newBuilder(URI.create(url))
                .header("User-Agent", USER_AGENT)
                .header("Accept", "application/json;q=0.9,*/*;q=0.8")
                .timeout(Duration.ofSeconds(30))
                .GET()
                .build();
        return http.send(request, handler);
    }

    private void throttle() throws InterruptedException {
        boolean urgent = URGENT.get();
        synchronized (apiGate) {
            if (urgent) {
                urgentWaiting++;
            }
            try {
                while (true) {
                    long wait = lastApiCall + API_DELAY_MS - System.currentTimeMillis();
                    if (wait <= 0 && (urgent || urgentWaiting == 0)) {
                        break;
                    }
                    // a waiting urgent call is woken by notifyAll; the others look again when the gap has passed
                    apiGate.wait(wait > 0 ? wait : API_DELAY_MS);
                }
                lastApiCall = System.currentTimeMillis();
            } finally {
                if (urgent) {
                    urgentWaiting--;
                }
                apiGate.notifyAll();
            }
        }
    }

    private Path cacheFile(CardKey key, Version version) {
        String file = safe(key.name()) + "." + safe(key.number() == null ? "0" : key.number()) + "." + key.imageNumber()
                + (version == Version.PNG ? ".png" : ".jpg");
        return cacheDir.resolve(version.scryfall).resolve(safe(key.set())).resolve(file);
    }

    private static Path tempFileFor(Path target) throws IOException {
        Files.createDirectories(target.getParent());
        return Files.createTempFile(target.getParent(), "download", ".part");
    }

    private static String safe(String value) {
        return value.toLowerCase(Locale.ENGLISH).replaceAll("[^a-z0-9._-]+", "_");
    }

    private static String encode(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8).replace("+", "%20");
    }

    /** Same mapping as the former client's ScryfallApiCard#transformCardNumberFromXmageToScryfall. */
    static String transformCardNumberFromXmageToScryfall(String cardNumber) {
        String res = cardNumber;
        if (res.endsWith("*")) {
            res = res.substring(0, res.length() - 1) + "★";
        }
        if (res.endsWith("+")) {
            res = res.substring(0, res.length() - 1) + "†";
        }
        if (res.endsWith("Ph")) {
            res = res.substring(0, res.length() - 2) + "Φ";
        }
        return res;
    }
}
