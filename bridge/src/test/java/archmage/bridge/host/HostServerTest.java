package archmage.bridge.host;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import archmage.bridge.Json;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.FileTime;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.io.TempDir;

/** The hosted server's files, command and status: everything short of running it. */
class HostServerTest {

    private static final String TEMPLATE = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n"
            + "<config>\n"
            + "    <!--\n"
            + "    serverAddress       - ip of the XMage server. Set it to \"0.0.0.0\" for local host\n"
            + "    <server port=\"1\"/> in a comment is left alone\n"
            + "    -->\n"
            + "    <server serverAddress=\"192.168.1.5\"\n"
            + "            serverName=\"mage-server\"\n"
            + "            port=\"17171\"\n"
            + "            secondaryBindPort=\"-1\"\n"
            + "            maxUserNameLength=\"14\"\n"
            + "            invalidUserNamePattern=\"[^a-z0-9_]\"\n"
            + "    />\n"
            + "    <playerTypes><playerType name=\"Human\" jar=\"mage-player-human-1.4.63.jar\"/></playerTypes>\n"
            + "</config>\n";

    @TempDir
    Path temp;

    @Test
    void configChangesOnlyTheAddressPortsAndNameLength() throws IOException {
        String config = ServerFiles.hostedConfig(TEMPLATE, 17271, 17279);

        assertThat(config).isEqualTo(TEMPLATE
                .replace("serverAddress=\"192.168.1.5\"", "serverAddress=\"0.0.0.0\"")
                .replace("port=\"17171\"", "port=\"17271\"")
                .replace("secondaryBindPort=\"-1\"", "secondaryBindPort=\"17279\"")
                .replace("maxUserNameLength=\"14\"", "maxUserNameLength=\"30\""));
    }

    @Test
    void missingAttributesAreAdded() throws IOException {
        assertThat(ServerFiles.hostedConfig("<config><server serverName=\"x\"/></config>", 2000, 2001))
                .isEqualTo("<config><server serverName=\"x\" serverAddress=\"0.0.0.0\" port=\"2000\""
                        + " secondaryBindPort=\"2001\" maxUserNameLength=\"30\"/></config>");
        assertThatThrownBy(() -> ServerFiles.hostedConfig("<config/>", 1, 2)).hasMessageContaining("no <server>");
    }

    @Test
    void theRealTemplateStillHasItsOtherSettings() throws IOException {
        Path real = Path.of("../engine/server/config/config.xml");
        if (!Files.isRegularFile(real)) {
            return; // the engine sources are not next to this module
        }
        String template = Files.readString(real, StandardCharsets.UTF_8);
        String config = ServerFiles.hostedConfig(template, 17271, 17279);
        assertThat(config).contains("serverAddress=\"0.0.0.0\"").contains("port=\"17271\"").contains("secondaryBindPort=\"17279\"");
        assertThat(config.replace("17271", "").replace("17279", "").length())
                .isLessThanOrEqualTo(template.length());
    }

    @Test
    void workDirectoryGetsConfigPluginsAndMessagesAndPluginsRefreshOnAnUpdate() throws IOException {
        Path dist = temp.resolve("dist");
        Files.createDirectories(dist.resolve("lib"));
        Files.createDirectories(dist.resolve("config"));
        Files.createDirectories(dist.resolve("plugins"));
        Path jar = Files.writeString(dist.resolve("lib").resolve("mage-server-1.4.63.jar"), "v1");
        Files.writeString(dist.resolve("lib").resolve("mage-common-1.4.63.jar"), "");
        Files.writeString(dist.resolve("config").resolve("config.xml"), TEMPLATE);
        Files.writeString(dist.resolve("config").resolve("log4j.properties"), "log4j.rootLogger=info");
        Files.writeString(dist.resolve("plugins").resolve("mage-game-a-1.jar"), "a");
        Files.writeString(dist.resolve("server.msg.txt"), "Welcome");

        ServerFiles.Distribution located = ServerFiles.locate(dist);
        assertThat(located.serverJar()).isEqualTo(jar);
        Path work = temp.resolve("work");
        ServerFiles.prepare(located, work, 17271, 17279);

        assertThat(Files.readString(work.resolve("config/config.xml"))).contains("port=\"17271\"");
        assertThat(work.resolve("config/log4j.properties")).exists();
        assertThat(work.resolve("plugins/mage-game-a-1.jar")).hasContent("a");
        assertThat(work.resolve("server.msg.txt")).hasContent("Welcome");

        // a newer distribution: its plugins replace the old ones
        Files.delete(dist.resolve("plugins").resolve("mage-game-a-1.jar"));
        Files.writeString(dist.resolve("plugins").resolve("mage-game-a-2.jar"), "a2");
        ServerFiles.prepare(located, work, 17271, 17279);
        assertThat(work.resolve("plugins/mage-game-a-1.jar")).exists(); // same stamp: left alone
        Files.writeString(jar, "v2 longer");
        Files.setLastModifiedTime(jar, FileTime.fromMillis(System.currentTimeMillis() + 5000));
        ServerFiles.prepare(located, work, 17371, 17379);
        assertThat(work.resolve("plugins/mage-game-a-1.jar")).doesNotExist();
        assertThat(work.resolve("plugins/mage-game-a-2.jar")).hasContent("a2");
        assertThat(Files.readString(work.resolve("config/config.xml"))).contains("port=\"17371\"");
    }

    @Test
    void aMissingDistributionIsExplained() {
        assertThatThrownBy(() -> ServerFiles.locate(temp.resolve("nowhere"))).hasMessageContaining("missing");
    }

    @Test
    void commandRunsTheServerJarWithTheOpensAndPlainIpCallbacks() {
        List<String> command = HostedServer.command(Path.of("/opt/archmage/runtime/bin/java"),
                Path.of("/opt/archmage/server/lib/mage-server-1.4.63.jar"), 2048, null);

        assertThat(command.get(0)).isEqualTo("/opt/archmage/runtime/bin/java");
        assertThat(String.join(" ", command)).contains(
                "--add-opens java.base/java.io=ALL-UNNAMED --add-opens java.base/java.lang=ALL-UNNAMED",
                "-Xmx2048m", "-Dfile.encoding=UTF-8", "-Dremoting.bind_by_host=false");
        assertThat(command.subList(command.size() - 2, command.size()))
                .containsExactly("-jar", "/opt/archmage/server/lib/mage-server-1.4.63.jar");
    }

    @Test
    void withSetsidTheServerGetsASessionOfItsOwn() {
        List<String> command = HostedServer.command(Path.of("/opt/archmage/runtime/bin/java"),
                Path.of("/opt/archmage/server/lib/mage-server-1.4.63.jar"), 2048, Path.of("/usr/bin/setsid"));

        assertThat(command.subList(0, 2)).containsExactly("/usr/bin/setsid", "/opt/archmage/runtime/bin/java");
    }

    @Test
    void aServerLeftRunningIsTakenOverWithItsPortsAndLog(@TempDir Path work) throws Exception {
        Assumptions.assumeTrue(Files.isExecutable(Path.of("/bin/sleep")), "needs /bin/sleep");
        Process stand = new ProcessBuilder("/bin/sleep", "30").start();
        try {
            long started = stand.toHandle().info().startInstant().orElseThrow().toEpochMilli();
            Files.writeString(work.resolve("server.pid"), stand.pid() + "\n" + started + "\n17271\n17279\n");
            Files.writeString(work.resolve("server.log"), "INFO Started MAGE server - listening on 0.0.0.0:17271\n");
            HostedServer hosted = new HostedServer(work, List.of("unused"));

            assertThat(hosted.leftoverPorts()).hasValueSatisfying(p -> assertThat(p).containsExactly(17271, 17279));
            java.util.concurrent.CountDownLatch up = new java.util.concurrent.CountDownLatch(1);
            assertThat(hosted.adopt(new HostedServer.Listener() {
                @Override
                public void preparingCards() {
                }

                @Override
                public void started() {
                    up.countDown();
                }

                @Override
                public void ended(boolean failedToStart, int exitCode, String tail) {
                }
            })).isTrue();
            assertThat(up.await(5, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
            assertThat(hosted.isAlive()).isTrue();

            hosted.detach(); // the bridge ends, hosting doesn't
            assertThat(stand.isAlive()).isTrue();
        } finally {
            stand.destroyForcibly();
        }
    }

    @Test
    void portsAreCheckedBeforeStarting() {
        assertThat(HostService.portsProblem(17171, 17179)).isNull();
        assertThat(HostService.portsProblem(17171, 17171)).contains("different");
        assertThat(HostService.portsProblem(17171, 17172)).contains("+ 1");
        assertThat(HostService.portsProblem(80, 17179)).contains("1024");
        assertThat(HostService.portsProblem(17171, 70000)).contains("65535");
    }

    @Test
    void statusIsSentAsTheUiReadsIt() {
        HostStatus status = new HostStatus("running", "Hosting.", new HostStatus.Step("ok", "Running on port 17171."),
                new HostStatus.Step("warning", "No UPnP."), new HostStatus.Step("skipped", "Test mode."),
                List.of("192.168.1.23"), null, false, 17171, 17179, "Forward the ports.", "/data/server/server.log");

        JsonObject json = JsonParser.parseString(Json.GSON.toJson(status)).getAsJsonObject();

        assertThat(json.keySet()).containsExactly("phase", "message", "server", "router", "firewall", "lanAddresses",
                "externalAddress", "internetReady", "port", "secondaryPort", "advice", "logFile");
        assertThat(json.getAsJsonObject("server").get("state").getAsString()).isEqualTo("ok");
        assertThat(json.get("externalAddress").isJsonNull()).isTrue();
        assertThat(json.get("port").getAsInt()).isEqualTo(17171);

        HostOptions options = Json.GSON.fromJson("{\"port\":17271}", HostOptions.class);
        assertThat(options.port()).isEqualTo(17271);
        assertThat(options.secondaryPort()).isNull();
    }
}
