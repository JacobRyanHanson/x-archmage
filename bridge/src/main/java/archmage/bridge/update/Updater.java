package archmage.bridge.update;

import archmage.bridge.AppLifecycle;
import archmage.bridge.Platform;
import archmage.bridge.Platform.Os;
import archmage.bridge.Threads;
import archmage.bridge.host.CommandRunner;
import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import org.apache.log4j.Logger;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;
import java.util.stream.Stream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * Keeps the installed app on the latest GitHub release: on each start of the app (the release launcher's bridge,
 * {@code --app}), asks GitHub for the latest release; when it is newer, downloads this OS's archive, checks it
 * against the release's {@code .sha256}, unpacks it beside the install, and hands over to a small script that waits
 * for this process to end, swaps the install folder for the new one and starts it. The browser tab stays open and
 * reloads into the new version (the UI's update screen shows each step).
 * <p>
 * Only the installed app updates: the launcher passes {@code archmage.version} (its jpackage app version) and
 * {@code archmage.appPath} (its native launcher). While a server hosted from this install is running the UI asks
 * whether to stop it and update ({@link #stopHostingAndUpdate}). Nothing happens when the install's folder can't be
 * written, or when GitHub can't be reached: the app carries on and tries again at its next start. {@link #skip} (the
 * UI's Not now) keeps this version for this run.
 */
public final class Updater implements UpdateRpc {

    private static final Logger LOGGER = Logger.getLogger(Updater.class);

    /** the repository whose releases the app follows (override: {@code -Darchmage.updateRepo=owner/name}) */
    private static final String REPO = System.getProperty("archmage.updateRepo", "JacobRyanHanson/x-archmage");
    private static final String USER_AGENT = "Archmage-updater";
    /** a progress event at most this often */
    private static final long PROGRESS_MILLIS = 200;
    /** time for the RESTARTING event to reach the UI before the bridge ends */
    private static final long EXIT_DELAY_MILLIS = 1000;

    private final Consumer<UpdateStatus> listener;
    private final BooleanSupplier hosting;
    /** stops the hosted server, returning once it has ended */
    private final Runnable stopHosting;
    /** the newer release to install, once known (what HOSTING waits on) */
    private volatile Pending pending;
    /** for this run's check and download (built by the check) */
    private HttpClient http;
    private volatile UpdateStatus status;

    /**
     * @param listener every status change (the {@code updateStatus} event)
     * @param hosting  true while a server hosted from this install runs: its files must not be swapped then
     * @param stopHosting stops that server, returning once it has ended (the UI's Stop server and update)
     */
    public Updater(Consumer<UpdateStatus> listener, BooleanSupplier hosting, Runnable stopHosting) {
        this.listener = listener;
        this.hosting = hosting;
        this.stopHosting = stopHosting;
        this.status = new UpdateStatus(UpdateStatus.State.OFF, System.getProperty("archmage.version"), null, 0, 0,
                null, null);
    }

    @Override
    public UpdateStatus status() {
        return status;
    }

    @Override
    public synchronized UpdateStatus skip() {
        if (status.state == UpdateStatus.State.DOWNLOADING || status.state == UpdateStatus.State.HOSTING) {
            set(status.with(UpdateStatus.State.SKIPPED));
        }
        return status;
    }

    /** Checks for a newer release, and installs it, on a thread of its own; does nothing unless this is the app. */
    public void start() {
        Optional<Install> install = Install.current();
        if (!AppLifecycle.isAppMode() || status.current == null || install.isEmpty()) {
            return;
        }
        Threads.daemon("archmage-update").newThread(() -> run(install.get())).start();
    }

    private void run(Install install) {
        set(status.with(UpdateStatus.State.CHECKING));
        http = HttpClient.newBuilder()
                .followRedirects(HttpClient.Redirect.NORMAL) // release assets redirect to GitHub's file storage
                .connectTimeout(Duration.ofSeconds(20))
                .build();
        Release release;
        try {
            release = latestRelease();
        } catch (IOException | RuntimeException e) {
            LOGGER.info("Update check failed (tried again next start): " + e);
            set(status.with(UpdateStatus.State.UP_TO_DATE));
            return;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return;
        }
        UpdateStatus known = new UpdateStatus(UpdateStatus.State.CHECKING, status.current, release.version, 0, 0,
                null, release.pageUrl);
        if (compareVersions(release.version, status.current) <= 0) {
            set(known.with(UpdateStatus.State.UP_TO_DATE));
            return;
        }
        String assetName = install.assetName(release.tag);
        Optional<Asset> archive = release.asset(assetName);
        Optional<Asset> checksum = release.asset(assetName + ".sha256");
        if (archive.isEmpty() || checksum.isEmpty()) {
            LOGGER.info("Release " + release.tag + " has no " + assetName + " (with its .sha256): not updating");
            set(known.with(UpdateStatus.State.UP_TO_DATE));
            return;
        }
        if (!Files.isWritable(install.root) || !Files.isWritable(install.root.getParent())) {
            set(known.failed("Archmage can't write to its own folder (" + install.root.getParent() + "), so it can't"
                    + " update itself. Download the new version from the release page."));
            return;
        }
        pending = new Pending(install, archive.get(), checksum.get(), known);
        update(pending);
    }

    /**
     * Archmage: the hosted server's files are part of the install, so they can't be swapped while it runs; the UI
     * asks (HOSTING) whether to stop it and update ({@link #stopHostingAndUpdate}) or keep it (Not now).
     */
    private void update(Pending next) {
        if (hosting.getAsBoolean()) {
            set(next.known.with(UpdateStatus.State.HOSTING));
            return;
        }
        set(next.known.progress(0, next.archive.size));
        Install install = next.install;
        Path stage = install.root.resolveSibling("." + install.root.getFileName() + ".update");
        try {
            Platform.deleteTree(stage);
            Files.createDirectories(stage);
            Path file = stage.resolve(next.archive.name);
            String expected = expectedHash(next.checksum);
            String actual = download(next.archive, file);
            if (actual == null) {
                Platform.deleteTree(stage);
                return; // Not now
            }
            if (!actual.equalsIgnoreCase(expected)) {
                throw new IOException("the download doesn't match its checksum (" + actual + " vs " + expected + ")");
            }
            set(status.with(UpdateStatus.State.INSTALLING));
            Path unpacked = stage.resolve("new");
            install.unpack(file, unpacked);
            Files.delete(file);
            Path newRoot = install.findRoot(unpacked)
                    .orElseThrow(() -> new IOException("the download has no " + install.root.getFileName()));
            if (hosting.getAsBoolean()) { // a server was started meanwhile: ask again
                deleteQuietly(stage);
                set(next.known.with(UpdateStatus.State.HOSTING));
                return;
            }
            install.handOver(newRoot, stage);
            set(status.with(UpdateStatus.State.RESTARTING));
            LOGGER.info("Updating " + status.current + " -> " + status.latest + "; restarting");
            Thread.sleep(EXIT_DELAY_MILLIS);
            AppLifecycle.exitForUpdate();
        } catch (IOException | RuntimeException e) {
            LOGGER.warn("Update failed: " + e, e);
            deleteQuietly(stage);
            set(status.failed("Couldn't update: " + e.getMessage()));
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    @Override
    public synchronized UpdateStatus stopHostingAndUpdate() {
        if (status.state == UpdateStatus.State.HOSTING) {
            set(status.progress(0, pending.archive.size));
            Threads.daemon("archmage-update").newThread(() -> {
                stopHosting.run();
                update(pending);
            }).start();
        }
        return status;
    }

    /** A status change; once skipped (Not now) the updater stays so for this run. */
    private synchronized void set(UpdateStatus next) {
        if (skipped()) {
            return;
        }
        status = next;
        listener.accept(next);
    }

    private boolean skipped() {
        return status.state == UpdateStatus.State.SKIPPED;
    }

    /* ------------------------------------------------------------------ GitHub */

    private record Asset(String name, String url, long size) {
    }

    /** a newer release found for this install: its archive, the archive's checksum, the status that says so */
    private record Pending(Install install, Asset archive, Asset checksum, UpdateStatus known) {
    }

    private record Release(String tag, String version, String pageUrl, List<Asset> assets) {
        Optional<Asset> asset(String name) {
            return assets.stream().filter(a -> a.name.equals(name)).findFirst();
        }
    }

    private Release latestRelease() throws IOException, InterruptedException {
        HttpRequest request = HttpRequest.newBuilder(URI.create("https://api.github.com/repos/" + REPO
                        + "/releases/latest"))
                .header("Accept", "application/vnd.github+json")
                .header("User-Agent", USER_AGENT)
                .timeout(Duration.ofSeconds(30))
                .build();
        HttpResponse<String> response = http.send(request, HttpResponse.BodyHandlers.ofString());
        if (response.statusCode() != 200) {
            throw new IOException("GitHub answered " + response.statusCode());
        }
        JsonObject json = JsonParser.parseString(response.body()).getAsJsonObject();
        String tag = json.get("tag_name").getAsString();
        List<Asset> assets = new ArrayList<>();
        JsonArray list = json.getAsJsonArray("assets");
        for (JsonElement element : list) {
            JsonObject asset = element.getAsJsonObject();
            assets.add(new Asset(asset.get("name").getAsString(), asset.get("browser_download_url").getAsString(),
                    asset.get("size").getAsLong()));
        }
        return new Release(tag, tag.replaceFirst("^v", ""), json.get("html_url").getAsString(), assets);
    }

    private String expectedHash(Asset checksum) throws IOException, InterruptedException {
        HttpResponse<String> response = http.send(get(checksum.url), HttpResponse.BodyHandlers.ofString());
        if (response.statusCode() != 200) {
            throw new IOException("couldn't get the checksum (GitHub answered " + response.statusCode() + ")");
        }
        String hash = response.body().trim().split("\\s+")[0];
        if (!hash.matches("[0-9a-fA-F]{64}")) {
            throw new IOException("the release's checksum file is not a SHA-256");
        }
        return hash;
    }

    /** Downloads to {@code file}, reporting progress; its SHA-256, or null when stopped (Not now). */
    private String download(Asset asset, Path file) throws IOException, InterruptedException {
        HttpResponse<InputStream> response = http.send(get(asset.url), HttpResponse.BodyHandlers.ofInputStream());
        if (response.statusCode() != 200) {
            response.body().close();
            throw new IOException("the download failed (GitHub answered " + response.statusCode() + ")");
        }
        long total = response.headers().firstValueAsLong("Content-Length").orElse(asset.size);
        MessageDigest sha = sha256();
        byte[] buffer = new byte[1 << 16];
        long received = 0;
        long reported = 0;
        try (InputStream in = response.body(); OutputStream out = Files.newOutputStream(file)) {
            int read;
            while ((read = in.read(buffer)) >= 0) {
                if (skipped()) {
                    return null;
                }
                out.write(buffer, 0, read);
                sha.update(buffer, 0, read);
                received += read;
                long now = System.currentTimeMillis();
                if (now - reported >= PROGRESS_MILLIS) {
                    reported = now;
                    set(status.progress(received, total));
                }
            }
        }
        set(status.progress(received, total));
        return HexFormat.of().formatHex(sha.digest());
    }

    private static HttpRequest get(String url) {
        return HttpRequest.newBuilder(URI.create(url)).header("User-Agent", USER_AGENT)
                .timeout(Duration.ofMinutes(30)).build();
    }

    private static MessageDigest sha256() {
        try {
            return MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    /** Dotted version numbers compared number by number (1.2.10 after 1.2.9); a missing part counts as 0. */
    static int compareVersions(String a, String b) {
        String[] x = a.replaceFirst("^v", "").split("[^0-9]+");
        String[] y = b.replaceFirst("^v", "").split("[^0-9]+");
        for (int i = 0; i < Math.max(x.length, y.length); i++) {
            int left = i < x.length && !x[i].isEmpty() ? Integer.parseInt(x[i]) : 0;
            int right = i < y.length && !y[i].isEmpty() ? Integer.parseInt(y[i]) : 0;
            if (left != right) {
                return Integer.compare(left, right);
            }
        }
        return 0;
    }

    /* ------------------------------------------------------------------ the install */

    /** The installed app on this computer: its folder, and how this OS's download is unpacked and started. */
    record Install(Os os, String arch, Path root, Path exe) {

        /** a command (tar, ditto, PowerShell) taking longer than this is stuck */
        private static final Duration COMMAND_TIMEOUT = Duration.ofMinutes(10);

        /** From the launcher's {@code archmage.appPath}; empty when not started by it, or on an unreleased platform. */
        static Optional<Install> current() {
            String appPath = System.getProperty("archmage.appPath");
            if (appPath == null || appPath.isBlank()) {
                return Optional.empty();
            }
            Os os = Os.current();
            String machine = System.getProperty("os.arch", "").toLowerCase(Locale.ROOT);
            // releases are x64 only: an Apple silicon Mac (an older arm64 build too) takes the Intel one, via Rosetta 2
            String arch = machine.equals("amd64") || machine.equals("x86_64") ? "x64"
                    : os == Os.MAC && (machine.equals("aarch64") || machine.equals("arm64")) ? "x64" : null;
            if (arch == null) {
                return Optional.empty();
            }
            Path exe = Path.of(appPath).toAbsolutePath();
            Path root = switch (os) {
                case LINUX -> exe.getParent().getParent();             // Archmage/bin/Archmage
                case MAC -> exe.getParent().getParent().getParent();   // Archmage.app/Contents/MacOS/Archmage
                case WINDOWS -> exe.getParent();                       // Archmage\Archmage.exe
            };
            return root == null ? Optional.empty() : Optional.of(new Install(os, arch, root, exe));
        }

        /** The release asset for this platform: {@code Archmage-v1.2.4-linux-x64.tar.gz}. */
        String assetName(String tag) {
            String platform = switch (os) {
                case LINUX -> "linux";
                case MAC -> "macos";
                case WINDOWS -> "windows";
            };
            return "Archmage-" + tag + "-" + platform + "-" + arch + (os == Os.LINUX ? ".tar.gz" : ".zip");
        }

        /** Unpacks with the OS's own tools where they keep permissions and links (tar, ditto). */
        void unpack(Path archive, Path into) throws IOException {
            Files.createDirectories(into);
            switch (os) {
                case LINUX -> run(List.of("tar", "-xzf", archive.toString(), "-C", into.toString()));
                case MAC -> run(List.of("/usr/bin/ditto", "-x", "-k", archive.toString(), into.toString()));
                default -> unzip(archive, into); // Windows
            }
        }

        /** The new install folder inside the unpacked download: the one with the launcher where this install has it. */
        Optional<Path> findRoot(Path unpacked) throws IOException {
            Path launcher = root.relativize(exe);
            try (Stream<Path> found = Files.walk(unpacked, 2)) {
                return found.filter(p -> !p.equals(unpacked) && Files.isRegularFile(p.resolve(launcher))).findFirst();
            }
        }

        /** Starts the helper that waits for this process to end, swaps the folders and starts the new version. */
        void handOver(Path newRoot, Path stage) throws IOException {
            Path scripts = Path.of("update").toAbsolutePath(); // in the data directory (the bridge's working dir)
            Files.createDirectories(scripts);
            Path log = Path.of("logs", "update.log").toAbsolutePath();
            if (os == Os.WINDOWS) {
                handOverWindows(scripts, newRoot, stage, log);
                return;
            }
            Path script = scripts.resolve("update.sh");
            Files.writeString(script, UNIX_SCRIPT, StandardCharsets.UTF_8);
            List<String> command = new ArrayList<>();
            (os == Os.LINUX ? Platform.setsid() : Optional.<String>empty())
                    .or(() -> Platform.firstExecutable("/usr/bin/nohup")).ifPresent(command::add);
            command.addAll(List.of("/bin/sh", script.toString(), String.valueOf(ProcessHandle.current().pid()),
                    root.toString(), newRoot.toString(), exe.toString(), stage.toString()));
            Files.createDirectories(log.getParent());
            new ProcessBuilder(command)
                    .redirectInput(ProcessBuilder.Redirect.from(Platform.nullFile()))
                    .redirectOutput(ProcessBuilder.Redirect.appendTo(log.toFile()))
                    .redirectErrorStream(true)
                    .start();
        }

        /**
         * Windows: the bridge may run in the launcher's kill-on-close job, which would end a child of ours with it,
         * so the helper is created by WMI (outside the job), through a hidden wscript so no window shows.
         */
        private void handOverWindows(Path scripts, Path newRoot, Path stage, Path log) throws IOException {
            Path cmd = scripts.resolve("update.cmd");
            Files.writeString(cmd, WINDOWS_SCRIPT.replace("\n", "\r\n"), StandardCharsets.UTF_8);
            String commandLine = "cmd.exe /c \"" + quote(cmd) + " " + quote(root) + " " + quote(newRoot) + " "
                    + quote(exe) + " " + quote(stage) + " >> " + quote(log) + " 2>&1\"";
            Path vbs = scripts.resolve("update.vbs");
            Files.writeString(vbs, "CreateObject(\"WScript.Shell\").Run \"" + commandLine.replace("\"", "\"\"")
                    + "\", 0, False\r\n", StandardCharsets.UTF_8);
            Path ps1 = scripts.resolve("update.ps1");
            Files.writeString(ps1, "Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{"
                    + " CommandLine = 'wscript.exe \"" + vbs.toString().replace("'", "''") + "\"' } | Out-Null\r\n",
                    StandardCharsets.UTF_8);
            run(List.of("powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
                    "-WindowStyle", "Hidden", "-File", ps1.toString()));
        }

        private static String quote(Path path) {
            return "\"" + path + "\"";
        }

        private static void run(List<String> command) throws IOException {
            CommandRunner.Result result = CommandRunner.SYSTEM.run(command, COMMAND_TIMEOUT);
            if (!result.ok()) {
                String output = result.output().trim();
                throw new IOException(command.get(0) + (result.exit() == -1 ? " timed out" : " failed")
                        + (output.isEmpty() ? "" : ": " + output));
            }
        }

        private static void unzip(Path archive, Path into) throws IOException {
            Path base = into.toAbsolutePath().normalize();
            try (ZipInputStream zip = new ZipInputStream(Files.newInputStream(archive))) {
                ZipEntry entry;
                while ((entry = zip.getNextEntry()) != null) {
                    Path target = base.resolve(entry.getName()).normalize();
                    if (!target.startsWith(base)) {
                        throw new IOException("the download has a file outside its folder: " + entry.getName());
                    }
                    if (entry.isDirectory()) {
                        Files.createDirectories(target);
                    } else {
                        Files.createDirectories(target.getParent());
                        Files.copy(zip, target, StandardCopyOption.REPLACE_EXISTING);
                    }
                }
            }
        }
    }

    /**
     * Linux and macOS: wait for the bridge to end, move the old install aside, the new one in its place (back again if
     * that fails), and start it without opening another browser tab (the open one reloads).
     */
    static final String UNIX_SCRIPT = """
            #!/bin/sh
            # Archmage update: $1 bridge pid, $2 install folder, $3 new install folder, $4 launcher, $5 work folder
            pid=$1; root=$2; new=$3; exe=$4; stage=$5
            echo "$(date): updating $root"
            n=0
            while kill -0 "$pid" 2>/dev/null && [ "$n" -lt 300 ]; do n=$((n+1)); sleep 0.2; done
            rm -rf "$root.previous"
            if mv "$root" "$root.previous"; then
                if mv "$new" "$root"; then
                    rm -rf "$root.previous"
                    echo "updated"
                else
                    mv "$root.previous" "$root"
                    echo "could not move the new version in; kept the old one"
                fi
            else
                echo "could not move the old version aside"
            fi
            rm -rf "$stage"
            ARCHMAGE_NO_BROWSER=1 nohup "$exe" > /dev/null 2>&1 &
            """;

    /** Windows: the same, retrying the move until the old launcher and bridge have let go of their files. */
    private static final String WINDOWS_SCRIPT = """
            @echo off
            rem Archmage update: %1 install folder, %2 new install folder, %3 launcher, %4 work folder
            setlocal
            set "ROOT=%~1"
            set "NEW=%~2"
            set "EXE=%~3"
            set "STAGE=%~4"
            echo %DATE% %TIME%: updating %ROOT%
            set n=0
            :wait
            if exist "%ROOT%.previous" rmdir /s /q "%ROOT%.previous"
            move "%ROOT%" "%ROOT%.previous" >nul 2>&1 && goto moved
            set /a n+=1
            if %n% geq 120 (echo could not move the old version aside & goto start)
            ping -n 2 127.0.0.1 >nul
            goto wait
            :moved
            move "%NEW%" "%ROOT%" >nul 2>&1 && goto swapped
            move "%ROOT%.previous" "%ROOT%" >nul 2>&1
            echo could not move the new version in; kept the old one
            goto start
            :swapped
            rmdir /s /q "%ROOT%.previous"
            echo updated
            :start
            rmdir /s /q "%STAGE%" >nul 2>&1
            set ARCHMAGE_NO_BROWSER=1
            start "" "%EXE%"
            """;

    /* ------------------------------------------------------------------ files */

    private static void deleteQuietly(Path path) {
        try {
            Platform.deleteTree(path);
        } catch (IOException e) {
            LOGGER.warn("Could not remove " + path + ": " + e);
        }
    }
}
