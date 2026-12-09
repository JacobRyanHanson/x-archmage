package archmage.bridge.host;

import archmage.bridge.Threads;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import org.apache.log4j.Logger;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;

/**
 * While this computer hosts a server: the players' own avatar pictures, for the Archmage players on it. XMage only
 * sends avatar numbers, so each player's Archmage puts their picture here ({@code SharedPictures}) and fetches the
 * others'. It listens on the server's port + 1 ({@link #portFor}); the pictures live in memory until hosting stops.
 * <p>
 * {@code GET /archmage/pictures}: this service is here. {@code GET /archmage/avatar/<name>}: that player's picture.
 * {@code PUT} and {@code DELETE} on the same path set or clear it, with the {@code X-Archmage-Key} the name was first
 * set with (the first Archmage to set a name keeps it until hosting stops).
 */
public final class PictureHost implements AutoCloseable {

    private static final Logger LOGGER = Logger.getLogger(PictureHost.class);

    public static final String PROBE = "/archmage/pictures";
    public static final String AVATARS = "/archmage/avatar/";
    public static final String KEY_HEADER = "X-Archmage-Key";
    public static final String PROBE_REPLY = "archmage-pictures/1";
    /** a 256px WebP is ~20 KB; room for a detailed one */
    public static final int MAX_BYTES = 96 * 1024;
    /** names kept at most (the claimed ones count too): ~30 MB of pictures at worst */
    static final int MAX_NAMES = 300;
    private static final Pattern KEY = Pattern.compile("[A-Za-z0-9_-]{16,128}");

    private record Picture(byte[] bytes, String type) {
    }

    /** the picture port of a server on {@code serverPort} */
    public static int portFor(int serverPort) {
        return serverPort + 1;
    }

    private final HttpServer http;
    private final ExecutorService threads = Executors.newFixedThreadPool(2, Threads.daemon("archmage-pictures"));
    /** each name's key, from its first picture */
    private final Map<String, String> keys = new ConcurrentHashMap<>();
    private final Map<String, Picture> pictures = new ConcurrentHashMap<>();

    public PictureHost(int port) throws IOException {
        http = HttpServer.create(new InetSocketAddress(port), 16);
        http.setExecutor(threads);
        http.createContext("/archmage/", this::handle);
        http.start();
        LOGGER.info("Sharing players' pictures on port " + port);
    }

    @Override
    public void close() {
        http.stop(0);
        threads.shutdownNow();
    }

    private void handle(HttpExchange exchange) throws IOException {
        try (exchange) {
            exchange.getResponseHeaders().set("X-Content-Type-Options", "nosniff");
            String path = exchange.getRequestURI().getRawPath();
            String method = exchange.getRequestMethod();
            if (path.equals(PROBE) && method.equals("GET")) {
                reply(exchange, 200, "text/plain; charset=utf-8", PROBE_REPLY.getBytes(StandardCharsets.UTF_8));
                return;
            }
            String name = path.startsWith(AVATARS) ? name(path.substring(AVATARS.length())) : null;
            if (name == null) {
                reply(exchange, 404, null, null);
                return;
            }
            switch (method) {
                case "GET" -> {
                    Picture picture = pictures.get(name);
                    if (picture == null) {
                        reply(exchange, 404, null, null);
                    } else {
                        exchange.getResponseHeaders().set("Cache-Control", "no-cache");
                        reply(exchange, 200, picture.type(), picture.bytes());
                    }
                }
                case "PUT" -> reply(exchange, put(name, exchange), null, null);
                case "DELETE" -> reply(exchange, delete(name, exchange), null, null);
                default -> reply(exchange, 405, null, null);
            }
        } catch (RuntimeException e) {
            LOGGER.warn("Picture request failed", e);
        }
    }

    private int put(String name, HttpExchange exchange) throws IOException {
        String key = exchange.getRequestHeaders().getFirst(KEY_HEADER);
        if (key == null || !KEY.matcher(key).matches()) {
            return 400;
        }
        byte[] bytes = readAtMost(exchange.getRequestBody(), MAX_BYTES);
        if (bytes == null) {
            return 413;
        }
        String type = imageType(bytes);
        if (type == null) {
            return 415;
        }
        if (!keys.containsKey(name) && keys.size() >= MAX_NAMES) {
            return 507;
        }
        if (!keys.computeIfAbsent(name, n -> key).equals(key)) {
            return 403;
        }
        pictures.put(name, new Picture(bytes, type));
        return 204;
    }

    private int delete(String name, HttpExchange exchange) {
        String key = exchange.getRequestHeaders().getFirst(KEY_HEADER);
        String owner = keys.get(name);
        if (owner == null) {
            return 204;
        }
        if (!owner.equals(key)) {
            return 403;
        }
        pictures.remove(name);
        return 204;
    }

    /** a player's name as a key: XMage names are unique regardless of case; null when it isn't one */
    static String name(String raw) {
        String name = URLDecoder.decode(raw, StandardCharsets.UTF_8).trim();
        return name.isEmpty() || name.length() > 64 || name.contains("/") ? null : name.toLowerCase(Locale.ROOT);
    }

    /** WebP, PNG or JPEG by their first bytes, else null */
    public static String imageType(byte[] b) {
        if (b.length >= 12 && b[0] == 'R' && b[1] == 'I' && b[2] == 'F' && b[3] == 'F'
                && b[8] == 'W' && b[9] == 'E' && b[10] == 'B' && b[11] == 'P') {
            return "image/webp";
        }
        if (b.length >= 8 && (b[0] & 0xff) == 0x89 && b[1] == 'P' && b[2] == 'N' && b[3] == 'G') {
            return "image/png";
        }
        if (b.length >= 3 && (b[0] & 0xff) == 0xff && (b[1] & 0xff) == 0xd8 && (b[2] & 0xff) == 0xff) {
            return "image/jpeg";
        }
        return null;
    }

    /** the whole body, or null when it is longer than {@code max} */
    private static byte[] readAtMost(InputStream in, int max) throws IOException {
        byte[] bytes = in.readNBytes(max + 1);
        return bytes.length > max ? null : bytes;
    }

    private static void reply(HttpExchange exchange, int status, String type, byte[] body) throws IOException {
        if (type != null) {
            exchange.getResponseHeaders().set("Content-Type", type);
        }
        if (body == null || body.length == 0) {
            exchange.sendResponseHeaders(status, -1);
            return;
        }
        exchange.sendResponseHeaders(status, body.length);
        try (OutputStream out = exchange.getResponseBody()) {
            out.write(body);
        }
    }
}
