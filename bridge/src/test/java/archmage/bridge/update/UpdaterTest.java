package archmage.bridge.update;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.DisabledOnOs;
import org.junit.jupiter.api.condition.OS;
import org.junit.jupiter.api.io.TempDir;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermissions;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class UpdaterTest {

    @Test
    void versionsCompareNumberByNumber() {
        assertTrue(Updater.compareVersions("1.2.10", "1.2.9") > 0);
        assertTrue(Updater.compareVersions("v1.3", "1.2.4") > 0);
        assertEquals(0, Updater.compareVersions("v1.2.4", "1.2.4"));
        assertEquals(0, Updater.compareVersions("1.2", "1.2.0"));
        assertTrue(Updater.compareVersions("1.2.4", "1.2.5") < 0);
    }

    @Test
    void findsTheNewInstallBesideItsLauncher(@TempDir Path dir) throws Exception {
        Path root = dir.resolve("Archmage");
        Path exe = root.resolve("bin/Archmage");
        Updater.Install install = new Updater.Install(archmage.bridge.Platform.Os.LINUX, "x64", root, exe);
        Path unpacked = dir.resolve("new");
        Files.createDirectories(unpacked.resolve("Archmage/bin"));
        Files.writeString(unpacked.resolve("Archmage/bin/Archmage"), "");
        assertEquals(unpacked.resolve("Archmage"), install.findRoot(unpacked).orElseThrow());
        assertEquals("Archmage-v1.2.5-linux-x64.tar.gz", install.assetName("v1.2.5"));
    }

    /** The helper swaps the folders, removes the work folder and starts the new launcher. */
    @Test
    @DisabledOnOs(OS.WINDOWS)
    void scriptSwapsTheInstallAndStartsIt(@TempDir Path dir) throws Exception {
        Path root = dir.resolve("Archmage");
        Files.createDirectories(root.resolve("bin"));
        Files.writeString(root.resolve("old.txt"), "old");
        Path stage = dir.resolve(".Archmage.update");
        Path fresh = stage.resolve("new/Archmage");
        Files.createDirectories(fresh.resolve("bin"));
        Path started = dir.resolve("started");
        Path launcher = fresh.resolve("bin/Archmage");
        Files.writeString(launcher, "#!/bin/sh\necho \"$ARCHMAGE_NO_BROWSER\" > '" + started + "'\n");
        Files.setPosixFilePermissions(launcher, PosixFilePermissions.fromString("rwxr-xr-x"));
        Path script = dir.resolve("update.sh");
        Files.writeString(script, Updater.UNIX_SCRIPT, StandardCharsets.UTF_8);

        Process process = new ProcessBuilder("/bin/sh", script.toString(), "999999999", root.toString(),
                fresh.toString(), root.resolve("bin/Archmage").toString(), stage.toString())
                .redirectErrorStream(true).start();
        assertTrue(process.waitFor(20, TimeUnit.SECONDS));
        for (int i = 0; i < 50 && !Files.exists(started); i++) {
            Thread.sleep(100);
        }
        assertTrue(Files.isRegularFile(root.resolve("bin/Archmage")), "the new version is in place");
        assertFalse(Files.exists(root.resolve("old.txt")), "the old version is gone");
        assertFalse(Files.exists(dir.resolve("Archmage.previous")));
        assertFalse(Files.exists(stage), "the work folder is removed");
        assertEquals("1", Files.readString(started).trim(), "the new version starts without a browser tab");
    }
}
