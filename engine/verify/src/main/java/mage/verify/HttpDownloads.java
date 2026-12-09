package mage.verify;

import org.apache.log4j.Logger;

import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;

/**
 * Minimal HTTP helpers for the verify tools (replaces the removed Swing client's XmageURLConnection).
 * Same contract as before: text downloads return "" and binary downloads return null on any error or non-200 answer.
 */
public final class HttpDownloads {

    private static final Logger logger = Logger.getLogger(HttpDownloads.class);

    // some sites (mtgjson) answer 403 without a user agent
    private static final String USER_AGENT = "Archmage verify tools (XMage engine)";

    private static final HttpClient CLIENT = HttpClient.newBuilder()
            .followRedirects(HttpClient.Redirect.NORMAL)
            .connectTimeout(Duration.ofSeconds(30))
            .build();

    private HttpDownloads() {
    }

    public static String downloadText(String url) {
        HttpResponse<String> response = send(url, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        return response == null ? "" : response.body();
    }

    public static InputStream downloadBinary(String url) {
        HttpResponse<InputStream> response = send(url, HttpResponse.BodyHandlers.ofInputStream());
        return response == null ? null : response.body();
    }

    private static <T> HttpResponse<T> send(String url, HttpResponse.BodyHandler<T> handler) {
        HttpRequest request = HttpRequest.newBuilder(URI.create(url))
                .header("User-Agent", USER_AGENT)
                .GET()
                .build();
        try {
            HttpResponse<T> response = CLIENT.send(request, handler);
            if (response.statusCode() == 200) {
                return response;
            }
            logger.error("Download failed with HTTP " + response.statusCode() + ": " + url);
        } catch (IOException e) {
            logger.error("Download failed: " + url, e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            logger.error("Download interrupted: " + url, e);
        }
        return null;
    }
}
