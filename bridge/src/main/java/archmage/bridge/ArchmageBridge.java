package archmage.bridge;

import com.google.gson.JsonParser;
import archmage.bridge.images.ImageService;
import archmage.bridge.images.ImageWork;
import archmage.bridge.images.SizedImages;
import io.javalin.Javalin;
import io.javalin.http.Context;
import io.javalin.http.HttpStatus;
import io.javalin.http.staticfiles.Location;
import io.javalin.websocket.WsConfig;
import mage.remote.Connection;
import mage.remote.Session;
import mage.remote.SessionImpl;
import org.apache.log4j.Logger;

import mage.game.tournament.TournamentOptions;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.URI;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Entry point: starts the local bridge on 127.0.0.1 and serves the UI.
 * <p>
 * Usage: {@code java -jar archmage-bridge.jar [--port 17380] [--decks <dir>]}.
 * The working directory is the data directory (the engine keeps its card database in {@code ./db}).
 */
public final class ArchmageBridge {

    private static final Logger LOGGER = Logger.getLogger(ArchmageBridge.class);
    private static final int DEFAULT_PORT = 17380;
    private static final int MAX_MESSAGE_BYTES = 32 * 1024 * 1024;
    /** Same keep-alive the Swing client ran (MageFrame: TablesPanel.PING_SERVER_SECS); servers expire silent sessions. */
    private static final int PING_SERVER_SECS = 20;
    /** other players' pictures fetched at once from their server */
    private static final int AVATAR_THREADS = 4;
    /** UI dev server origins that may talk to the bridge in addition to the bridge's own origin. */
    private static final Set<Integer> DEV_PORTS = Set.of(5173, 4173);
    /** card images never change once cached */
    private static final String IMMUTABLE = "public, max-age=31536000, immutable";
    /** threads that look up, download and resize card images, so Jetty's request threads never wait on Scryfall */
    private static final int IMAGE_THREADS = 16;

    private ArchmageBridge() {
    }

    public static void main(String[] args) {
        int port = Integer.parseInt(option(args, "--port", String.valueOf(DEFAULT_PORT)));
        AppLifecycle.begin(args, port); // --app: the release launcher's desktop-app mode
        Path deckDir = Path.of(option(args, "--decks", "decks")).toAbsolutePath();

        EventHub hub = new EventHub();
        BridgeClient client = new BridgeClient(hub);
        Session session = new SessionImpl(client);
        CardService cards = new CardService();
        ImageService images = new ImageService(Path.of("images").toAbsolutePath());

        BridgeService service = new BridgeService(client, cards, deckDir);
        Feeds feeds = new Feeds(session, hub);
        client.setFeeds(feeds);

        RpcDispatcher rpc = new RpcDispatcher();
        rpc.register("session", SessionImpl.class, (SessionImpl) session);
        rpc.register("cards", CardService.class, cards);
        rpc.register("bridge", BridgeService.class, service);
        rpc.registerPerSocket("feeds", Feeds.class, feeds);
        // "Host a server": its status goes out as hostStatus events; quitting removes the router forwards and ends it
        archmage.bridge.host.HostService host = new archmage.bridge.host.HostService(status -> {
            hub.emit("hostStatus", status);
            AppLifecycle.activityChanged(); // hosting may have ended: the idle exit may arm
        });
        rpc.register("host", archmage.bridge.host.HostRpc.class, host);
        Runtime.getRuntime().addShutdownHook(new Thread(host::shutdown, "archmage-host-shutdown"));
        AppLifecycle.keepAlive(host::isRunning);
        host.resumeLeftover(); // a server the last bridge left running (restarted, not quit) carries on
        // the installed app follows the latest GitHub release: its status goes out as updateStatus events
        archmage.bridge.update.Updater updater = new archmage.bridge.update.Updater(
                status -> hub.emit("updateStatus", status), host::isRunning);
        rpc.register("update", archmage.bridge.update.UpdateRpc.class, updater);
        updater.start();
        rpc.require(NeedsCardDatabase.class, cards::awaitReady);
        rpc.readArgument(TournamentOptions.class, BridgeService::tournamentOptions);
        // players' own avatar pictures, on servers hosted with Archmage (the key lives beside the decks)
        SharedPictures pictures = new SharedPictures(Path.of("picture-key").toAbsolutePath());
        rpc.readArgument(Connection.class, json -> {
            Connection connection = Json.GSON.fromJson(json, Connection.class);
            pictures.connectingTo(connection);
            return ControlSocketFactory.connectingTo(connection);
        });
        ControlSocketFactory.install();

        ScheduledExecutorService pinger = Executors.newSingleThreadScheduledExecutor(Threads.daemon("archmage-ping"));
        pinger.scheduleAtFixedRate(session::ping, PING_SERVER_SECS, PING_SERVER_SECS, TimeUnit.SECONDS);

        AtomicBoolean building = new AtomicBoolean(true);
        Threads.daemon("archmage-card-db").newThread(() -> {
            try {
                cards.initialize();
                hub.emit("cardDatabaseReady", null);
                cards.buildCatalog();
                service.prepareFormats();
            } finally {
                // the build no longer keeps the bridge alive
                building.set(false);
                AppLifecycle.activityChanged();
            }
        }).start();
        AppLifecycle.keepAlive(building::get); // an idle exit mid-build would leave a partial card database
        // No closeDB(true) on exit (MageFrame's compaction): the bridge is stopped, not exited, and H2's own
        // shutdown hook (DB_CLOSE_ON_EXIT) closes the database first, so a hook of ours only fails on a closed one.

        Javalin app = Javalin.create(config -> {
            config.showJavalinBanner = false;
            config.jetty.modifyWebSocketServletFactory(factory -> {
                factory.setMaxTextMessageSize(MAX_MESSAGE_BYTES);
                factory.setIdleTimeout(java.time.Duration.ZERO);
            });
            if (ArchmageBridge.class.getResource("/ui/index.html") != null) {
                config.staticFiles.add(files -> {
                    files.hostedPath = "/";
                    files.directory = "/ui";
                    files.location = Location.CLASSPATH;
                });
                config.spaRoot.addFile("/", "/ui/index.html", Location.CLASSPATH);
            }
        });
        app.get("/api/health", ctx -> ctx.contentType("application/json").result(AppLifecycle.healthJson()));
        app.get("/api/catalog",ctx -> ctx.future(() -> cards.catalog().thenAccept(catalog -> serveCatalog(ctx, catalog))));
        SizedImages sized = new SizedImages(images);
        ImageWork imageWork = new ImageWork(IMAGE_THREADS, Threads.daemon("archmage-img"));
        // priority=high: a card the player is looking at (the UI's CardImage priority), served first
        app.get("/img/card", ctx -> ctx.future(() -> imageWork.run("high".equals(ctx.queryParam("priority")), () -> {
            try {
                serveCardImage(ctx, images, sized);
            } catch (IOException e) {
                throw new UncheckedIOException(e);
            }
        })));
        // PUT and DELETE need a CORS preflight this server doesn't answer, so only the UI itself can set the picture
        app.put("/api/pictures/mine", ctx -> {
            byte[] body = ctx.bodyAsBytes();
            String type = archmage.bridge.host.PictureHost.imageType(body);
            if (body.length > archmage.bridge.host.PictureHost.MAX_BYTES || type == null) {
                ctx.status(415);
                return;
            }
            pictures.setMine(new SharedPictures.Picture(body, type));
            ctx.status(204);
        });
        app.delete("/api/pictures/mine", ctx -> {
            pictures.setMine(null);
            ctx.status(204);
        });
        // a player's picture is on screen when asked for, so it doesn't wait behind the card images
        // other players' pictures come from their server (a wait on the network): on threads of their own, so a slow
        // server never holds up the card images
        ExecutorService avatarWork = Executors.newFixedThreadPool(AVATAR_THREADS, Threads.daemon("archmage-avatars"));
        app.get("/api/pictures/avatar/{name}", ctx -> ctx.future(() -> CompletableFuture.runAsync(() -> {
            Optional<SharedPictures.Picture> picture = pictures.get(ctx.pathParam("name"));
            ctx.header("Cache-Control", "max-age=" + SharedPictures.FRESH_MS / 1000); // as fresh as the bridge keeps it
            if (picture.isEmpty()) {
                ctx.status(404);
                return;
            }
            ctx.header("X-Content-Type-Options", "nosniff");
            ctx.contentType(picture.get().type()).result(picture.get().bytes());
        }, avatarWork)));
        app.ws("/ws", ws -> configureSocket(ws, port, hub, rpc, feeds));
        app.start("127.0.0.1", port);
        LOGGER.info("Archmage bridge listening on http://127.0.0.1:" + port);
        AppLifecycle.started(port, hub::hasSockets);
    }

    /**
     * The card catalog, gzipped, with the database version as its ETag: the browser revalidates (no-cache) and gets
     * a 304 while the database is unchanged.
     */
    private static void serveCatalog(Context ctx, CardService.Catalog catalog) {
        String etag = "\"" + catalog.version() + "\"";
        ctx.header("ETag", etag);
        ctx.header("Cache-Control", "no-cache");
        String ifNoneMatch = ctx.header("If-None-Match");
        if (ifNoneMatch != null && Arrays.stream(ifNoneMatch.split(","))
                .map(tag -> tag.trim().replaceFirst("^W/", ""))
                .anyMatch(tag -> tag.equals(etag) || tag.equals("*"))) {
            ctx.status(HttpStatus.NOT_MODIFIED);
            return;
        }
        ctx.contentType("application/json");
        ctx.header("Content-Encoding", "gzip");
        ctx.result(catalog.gzip());
    }

    /**
     * {@code /img/card?name=&set=&number=&imageNumber=&version=normal|large|small|art_crop[&w=px]}; immutable once
     * cached. With {@code w} (full-card versions only) the card comes as a PNG resampled to exactly that width (and
     * {@code h} height, cut to fill it; {@code border=0} leaves the printed border out). A card with no image is a 404
     * the browser keeps for as long as the bridge remembers the miss. Runs on an image thread (it may download).
     */
    private static void serveCardImage(Context ctx, ImageService images, SizedImages sized) throws IOException {
        String name = ctx.queryParam("name");
        String set = ctx.queryParam("set");
        if (name == null || set == null) {
            ctx.status(HttpStatus.BAD_REQUEST);
            return;
        }
        ImageService.CardKey key = new ImageService.CardKey(
                name, set, ctx.queryParam("number"), parseInt(ctx.queryParam("imageNumber")));
        ImageService.Version version = ImageService.Version.parse(ctx.queryParam("version"));
        int width = parseInt(ctx.queryParam("w"));
        if (width > 0 && version != ImageService.Version.ART_CROP && version != ImageService.Version.SMALL) {
            Optional<byte[]> png = sized.png(key, width, parseInt(ctx.queryParam("h")), "0".equals(ctx.queryParam("border")));
            if (png.isEmpty()) {
                notFound(ctx);
                return;
            }
            ctx.contentType("image/png");
            ctx.header("Cache-Control", IMMUTABLE);
            ctx.result(png.get());
            return;
        }
        Optional<Path> file = images.image(key, version);
        if (file.isEmpty()) {
            notFound(ctx);
            return;
        }
        ctx.contentType(file.get().toString().endsWith(".png") ? "image/png" : "image/jpeg");
        ctx.header("Cache-Control", IMMUTABLE);
        ctx.result(Files.newInputStream(file.get()));
    }

    private static void notFound(Context ctx) {
        ctx.status(HttpStatus.NOT_FOUND);
        ctx.header("Cache-Control", "max-age=" + ImageService.MISS_TTL_SECONDS);
    }

    private static int parseInt(String value) {
        try {
            return value == null ? 0 : Integer.parseInt(value);
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    private static void configureSocket(WsConfig ws, int port, EventHub hub, RpcDispatcher rpc, Feeds feeds) {
        ws.onConnect(ctx -> {
            if (!isTrustedOrigin(ctx.header("Origin"), port)) {
                LOGGER.warn("Rejected UI socket from untrusted origin " + ctx.header("Origin"));
                ctx.closeSession(1008, "untrusted origin");
                return;
            }
            hub.add(ctx);
        });
        ws.onMessage(ctx -> rpc.dispatch(ctx, JsonParser.parseString(ctx.message()).getAsJsonObject(),
                response -> hub.reply(ctx, response)));
        ws.onClose(ctx -> {
            hub.remove(ctx);
            feeds.drop(ctx);
        });
        ws.onError(ctx -> {
            hub.remove(ctx);
            feeds.drop(ctx);
        });
    }

    /** Only the bridge's own page and local dev servers may drive the session (blocks cross-site WebSocket hijacking). */
    static boolean isTrustedOrigin(String origin, int port) {
        if (origin == null) {
            return true; // non-browser clients (tests, tools) send no Origin
        }
        try {
            URI uri = URI.create(origin);
            String host = uri.getHost();
            boolean local = "127.0.0.1".equals(host) || "localhost".equals(host);
            return local && (uri.getPort() == port || DEV_PORTS.contains(uri.getPort()));
        } catch (IllegalArgumentException e) {
            return false;
        }
    }

    private static String option(String[] args, String name, String fallback) {
        for (int i = 0; i < args.length - 1; i++) {
            if (args[i].equals(name)) {
                return args[i + 1];
            }
        }
        return fallback;
    }
}
