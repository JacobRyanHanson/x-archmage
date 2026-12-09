package archmage.bridge;

import static org.assertj.core.api.Assertions.assertThat;

import archmage.bridge.host.PictureHost;
import java.io.IOException;
import java.net.ServerSocket;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Path;
import java.util.Optional;
import mage.remote.Connection;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** Two players' Archmage sharing their own avatar pictures through a hosted server's {@link PictureHost}. */
class SharedPicturesTest {

    /** the smallest WebP header PictureHost takes for one */
    private static final byte[] WEBP = {'R', 'I', 'F', 'F', 4, 0, 0, 0, 'W', 'E', 'B', 'P', 'V', 'P', '8', ' '};
    private static final byte[] PNG = {(byte) 0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n', 0};

    @TempDir
    Path dir;

    private final HttpClient http = HttpClient.newHttpClient();
    private PictureHost host;
    private int serverPort;

    @BeforeEach
    void host() throws IOException {
        try (ServerSocket free = new ServerSocket(0)) {
            serverPort = free.getLocalPort() - 1;
        }
        host = new PictureHost(PictureHost.portFor(serverPort));
    }

    @AfterEach
    void stop() {
        host.close();
    }

    private Connection to(int port, String name) {
        Connection connection = new Connection();
        connection.setHost("127.0.0.1");
        connection.setPort(port);
        connection.setUsername(name);
        return connection;
    }

    private SharedPictures player(String name) {
        SharedPictures pictures = new SharedPictures(dir.resolve(name + ".key"));
        pictures.connectingTo(to(serverPort, name));
        return pictures;
    }

    private HttpResponse<byte[]> get(String path) throws Exception {
        return http.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + PictureHost.portFor(serverPort) + path))
                .build(), HttpResponse.BodyHandlers.ofByteArray());
    }

    private int put(String name, String key, byte[] body) throws Exception {
        return http.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + PictureHost.portFor(serverPort)
                        + PictureHost.AVATARS + name))
                .header(PictureHost.KEY_HEADER, key).PUT(HttpRequest.BodyPublishers.ofByteArray(body)).build(),
                HttpResponse.BodyHandlers.discarding()).statusCode();
    }

    /** the host has {@code name}'s picture (the upload runs in the background) */
    private byte[] awaitOnHost(String name, boolean present) throws Exception {
        for (int i = 0; i < 100; i++) {
            HttpResponse<byte[]> response = get(PictureHost.AVATARS + name);
            if ((response.statusCode() == 200) == present) {
                return response.body();
            }
            Thread.sleep(50);
        }
        throw new AssertionError(name + (present ? " never got a picture" : "'s picture never went"));
    }

    @Test
    void aPlayersPictureReachesTheOthersAndGoesWhenCleared() throws Exception {
        assertThat(new String(get(PictureHost.PROBE).body())).isEqualTo(PictureHost.PROBE_REPLY);
        SharedPictures alice = player("Alice");
        SharedPictures bob = player("Bob");

        alice.setMine(new SharedPictures.Picture(WEBP, "image/webp"));
        assertThat(awaitOnHost("alice", true)).isEqualTo(WEBP);

        Optional<SharedPictures.Picture> seen = bob.get("Alice");
        assertThat(seen).isPresent();
        assertThat(seen.get().bytes()).isEqualTo(WEBP);
        assertThat(seen.get().type()).isEqualTo("image/webp");
        assertThat(bob.get("Carol")).isEmpty();

        alice.setMine(null);
        awaitOnHost("alice", false);
    }

    @Test
    void aNameKeepsTheKeyItWasFirstSetWith() throws Exception {
        String key = "a".repeat(32);
        assertThat(put("alice", key, WEBP)).isEqualTo(204);
        assertThat(put("Alice", "b".repeat(32), PNG)).isEqualTo(403);
        assertThat(put("alice", key, PNG)).isEqualTo(204);
        assertThat(get(PictureHost.AVATARS + "ALICE").headers().firstValue("Content-Type")).contains("image/png");
    }

    @Test
    void onlyPicturesOfAModestSizeWithAKey() throws Exception {
        String key = "k".repeat(32);
        assertThat(put("alice", "short", WEBP)).isEqualTo(400);
        assertThat(put("alice", key, "<html>".getBytes())).isEqualTo(415);
        byte[] big = new byte[PictureHost.MAX_BYTES + 1];
        System.arraycopy(WEBP, 0, big, 0, WEBP.length);
        assertThat(put("alice", key, big)).isEqualTo(413);
        assertThat(get(PictureHost.AVATARS + "alice").statusCode()).isEqualTo(404);
    }

    @Test
    void aServerWithoutPicturesGetsNoNameOrPicture() throws Exception {
        int other;
        try (ServerSocket free = new ServerSocket(0)) {
            other = free.getLocalPort(); // nothing listens on other + 1... or something that isn't a picture host
        }
        SharedPictures alice = new SharedPictures(dir.resolve("alice.key"));
        alice.connectingTo(to(other, "Alice"));
        alice.setMine(new SharedPictures.Picture(WEBP, "image/webp"));
        assertThat(alice.get("Bob")).isEmpty();
    }

    @Test
    void theKeyIsKeptBetweenStarts() throws Exception {
        SharedPictures first = player("Alice");
        first.setMine(new SharedPictures.Picture(WEBP, "image/webp"));
        awaitOnHost("alice", true);
        // the same installation started again: still allowed to change its picture
        SharedPictures again = player("Alice");
        again.setMine(new SharedPictures.Picture(PNG, "image/png"));
        for (int i = 0; i < 100 && !"image/png".equals(get(PictureHost.AVATARS + "alice").headers()
                .firstValue("Content-Type").orElse("")); i++) {
            Thread.sleep(50);
        }
        assertThat(get(PictureHost.AVATARS + "alice").headers().firstValue("Content-Type")).contains("image/png");
    }
}
