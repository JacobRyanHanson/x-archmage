package archmage.bridge;

import archmage.bridge.host.PictureHost;
import mage.remote.Connection;
import org.apache.log4j.Logger;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.SecureRandom;
import java.time.Duration;
import java.util.HexFormat;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

/**
 * The players' own avatar pictures on a server hosted with Archmage ({@link PictureHost}, on the server's port + 1).
 * The UI hands this its chosen picture (or none); this puts it on the server it connects to, and fetches other
 * players' for the UI. It first asks whether the server has one (one request to its port + 1, with no name in it):
 * on any other server nothing more is sent and every player has no picture.
 */
public final class SharedPictures {

    private static final Logger LOGGER = Logger.getLogger(SharedPictures.class);
    private static final Duration TIMEOUT = Duration.ofSeconds(3);
    /** how long a fetched picture (or its absence) is reused before asking again */
    private static final long FRESH_MS = 60_000;

    public record Picture(byte[] bytes, String type) {
    }

    /** the server's picture service; {@code sharing}: it answered as one (asked once per connection) */
    private record Target(String base, String name, CompletableFuture<Boolean> sharing) {
    }

    private record Fetched(Picture picture, long at) {
    }

    private final HttpClient http = HttpClient.newBuilder().connectTimeout(TIMEOUT).build();
    private final ExecutorService uploads = Executors.newSingleThreadExecutor(Threads.daemon("archmage-picture-upload"));
    private final Map<String, Fetched> fetched = new ConcurrentHashMap<>();
    private final String key;
    private volatile Target target;
    private volatile Picture mine;

    /** {@code keyFile}: this installation's key, which keeps its name's picture its own on a host (made once) */
    public SharedPictures(Path keyFile) {
        this.key = loadKey(keyFile);
    }

    /** the server the session connects to: our picture goes there (when it shares pictures) */
    public void connectingTo(Connection connection) {
        if (connection == null || connection.getHost() == null || connection.getUsername() == null) {
            return;
        }
        String host = connection.getHost().trim();
        String base = "http://" + (host.contains(":") && !host.startsWith("[") ? "[" + host + "]" : host) + ":"
                + PictureHost.portFor(connection.getPort());
        Target to = new Target(base, connection.getUsername().trim(), new CompletableFuture<>());
        target = to;
        fetched.clear();
        uploads.execute(() -> {
            to.sharing().complete(probe(to));
            send();
        });
    }

    /** our chosen picture, or null for none */
    public void setMine(Picture picture) {
        mine = picture;
        uploads.execute(this::send);
    }

    /** {@code name}'s picture on the current server, if it has one */
    public Optional<Picture> get(String name) {
        Target to = target;
        if (to == null || name == null || name.isBlank() || !sharing(to)) {
            return Optional.empty();
        }
        String id = name.trim().toLowerCase(Locale.ROOT);
        Fetched known = fetched.get(id);
        if (known != null && System.currentTimeMillis() - known.at() < FRESH_MS) {
            return Optional.ofNullable(known.picture());
        }
        Picture picture = null;
        try {
            HttpResponse<byte[]> response = http.send(request(to, name).GET().build(), HttpResponse.BodyHandlers.ofByteArray());
            String type = response.headers().firstValue("Content-Type").orElse("");
            if (response.statusCode() == 200 && type.startsWith("image/")) {
                picture = new Picture(response.body(), type);
            }
        } catch (IOException | IllegalArgumentException e) {
            // no picture service there (not hosted with Archmage, or unreachable): no picture
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
        fetched.put(id, new Fetched(picture, System.currentTimeMillis()));
        return Optional.ofNullable(picture);
    }

    private void send() {
        Target to = target;
        if (to == null || !sharing(to)) {
            return;
        }
        Picture picture = mine;
        HttpRequest.Builder request = request(to, to.name()).header(PictureHost.KEY_HEADER, key);
        try {
            HttpResponse<Void> response = http.send(picture == null
                    ? request.DELETE().build()
                    : request.header("Content-Type", picture.type())
                            .PUT(HttpRequest.BodyPublishers.ofByteArray(picture.bytes())).build(),
                    HttpResponse.BodyHandlers.discarding());
            if (response.statusCode() == 403) {
                LOGGER.info("Another Archmage already shows a picture for " + to.name() + " on this server");
            }
        } catch (IOException | IllegalArgumentException e) {
            LOGGER.debug("No picture service at " + to.base() + ": " + e.getMessage());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    /** whether {@code to} is a picture service: only then does a player's name or picture go there */
    private boolean probe(Target to) {
        try {
            HttpResponse<String> response = http.send(HttpRequest.newBuilder(URI.create(to.base() + PictureHost.PROBE))
                    .timeout(TIMEOUT).GET().build(), HttpResponse.BodyHandlers.ofString());
            return response.statusCode() == 200 && response.body().trim().equals(PictureHost.PROBE_REPLY);
        } catch (IOException | IllegalArgumentException e) {
            return false;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return false;
        }
    }

    /** the probe's answer, waiting for it a little when it is still out */
    private static boolean sharing(Target to) {
        try {
            return to.sharing().get(TIMEOUT.toMillis() * 2, TimeUnit.MILLISECONDS);
        } catch (ExecutionException | TimeoutException e) {
            return false;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return false;
        }
    }

    private static HttpRequest.Builder request(Target to, String name) {
        return HttpRequest.newBuilder(URI.create(to.base() + PictureHost.AVATARS
                        + URLEncoder.encode(name.trim(), StandardCharsets.UTF_8).replace("+", "%20")))
                .timeout(TIMEOUT);
    }

    private static String loadKey(Path file) {
        try {
            if (Files.isRegularFile(file)) {
                String saved = Files.readString(file, StandardCharsets.UTF_8).trim();
                if (saved.matches("[0-9a-f]{32,128}")) {
                    return saved;
                }
            }
            String made = newKey();
            Files.writeString(file, made + "\n", StandardCharsets.UTF_8);
            return made;
        } catch (IOException e) {
            LOGGER.warn("Couldn't keep the picture key (a new one each start): " + e.getMessage());
            return newKey();
        }
    }

    private static String newKey() {
        byte[] random = new byte[24];
        new SecureRandom().nextBytes(random);
        return HexFormat.of().formatHex(random);
    }
}
