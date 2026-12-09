package archmage.bridge.host;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.net.InetAddress;
import java.net.http.HttpClient;
import java.time.Duration;
import java.util.List;
import java.util.function.Supplier;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class UpnpTest {

    private static final List<Integer> PORTS = List.of(17271, 17279);

    private FakeGateway gateway;
    private final HttpClient http = UpnpGateway.newHttpClient();

    @BeforeEach
    void start() throws Exception {
        gateway = new FakeGateway();
    }

    @AfterEach
    void stop() {
        gateway.close();
    }

    private Supplier<List<UpnpDiscovery.Response>> discovery() {
        return () -> UpnpDiscovery.search(List.of(InetAddress.getLoopbackAddress()), List.of(gateway.ssdpAddress()), Duration.ofSeconds(2));
    }

    @Test
    void discoveryAsksForEveryGatewayTypeAndReturnsEachLocationOnce() {
        List<UpnpDiscovery.Response> found = discovery().get();

        assertThat(found).extracting(UpnpDiscovery.Response::location).containsExactly(gateway.location());
        assertThat(found.get(0).localAddress()).isEqualTo(InetAddress.getLoopbackAddress());
        assertThat(gateway.searches).containsExactlyInAnyOrderElementsOf(UpnpDiscovery.SEARCH_TARGETS);
    }

    @Test
    void ssdpAnswersThatAreNotGatewaysAreIgnored() {
        InetAddress local = InetAddress.getLoopbackAddress();
        assertThat(UpnpDiscovery.parse("HTTP/1.1 200 OK\r\nST: urn:dial-multiscreen-org:service:dial:1\r\n"
                + "LOCATION: http://10.0.0.5/dd.xml\r\n\r\n", local)).isNull();
        assertThat(UpnpDiscovery.parse("NOTIFY * HTTP/1.1\r\nNT: upnp:rootdevice\r\nLOCATION: http://x/\r\n\r\n", local)).isNull();
        assertThat(UpnpDiscovery.parse("HTTP/1.1 200 OK\r\nst: upnp:rootdevice\r\nusn: uuid:1::urn:schemas-upnp-org:"
                + "device:InternetGatewayDevice:1\r\nlocation: http://192.168.1.1:5000/rootDesc.xml\r\n\r\n", local))
                .isEqualTo(new UpnpDiscovery.Response("http://192.168.1.1:5000/rootDesc.xml", "upnp:rootdevice", local));
    }

    @Test
    void descriptionControlUrlsResolveAgainstUrlBaseOrTheLocation() throws Exception {
        List<UpnpGateway> withBase = UpnpGateway.fromDescription(http, "http://192.168.1.1:5000/rootDesc.xml",
                FakeGateway.description("/upnp/", "ctl/IPConn").replace("BASE", "http://192.168.1.1:5001"));
        assertThat(withBase).hasSize(1);
        assertThat(withBase.get(0).controlUrl()).hasToString("http://192.168.1.1:5001/upnp/ctl/IPConn");
        assertThat(withBase.get(0).serviceType()).isEqualTo("urn:schemas-upnp-org:service:WANIPConnection:1");
        assertThat(withBase.get(0).name()).isEqualTo("Fake Router 3000");

        List<UpnpGateway> noBase = UpnpGateway.fromDescription(http, "http://192.168.1.1:5000/desc/root.xml",
                FakeGateway.description(null, "/ctl/IPConn"));
        assertThat(noBase.get(0).controlUrl()).hasToString("http://192.168.1.1:5000/ctl/IPConn");

        String ppp = FakeGateway.description(null, "/ctl/PPP").replace("WANIPConnection:1", "WANPPPConnection:1");
        assertThat(UpnpGateway.fromDescription(http, "http://192.168.1.1/x.xml", ppp).get(0).serviceType())
                .isEqualTo("urn:schemas-upnp-org:service:WANPPPConnection:1");
    }

    @Test
    void soapActionsAndFaults() throws Exception {
        UpnpGateway service = UpnpGateway.fetch(http, gateway.location()).get(0);

        assertThat(service.externalIpAddress()).isEqualTo("84.152.31.7");
        service.addPortMapping(17271, "192.168.1.23", 17271, "Archmage", 0);
        assertThat(gateway.actions).contains("AddPortMapping NewRemoteHost= NewExternalPort=17271 NewProtocol=TCP"
                + " NewInternalPort=17271 NewInternalClient=192.168.1.23 NewEnabled=1"
                + " NewPortMappingDescription=Archmage NewLeaseDuration=0");
        assertThat(service.mappedClient(17271)).isEqualTo("192.168.1.23");
        assertThat(service.mappedClient(17272)).isNull();

        assertThatThrownBy(() -> service.addPortMapping(17271, "192.168.1.99", 17271, "Archmage", 0))
                .isInstanceOfSatisfying(UpnpException.class, e -> {
                    assertThat(e.code()).isEqualTo(718);
                    assertThat(e.plain()).contains("another device");
                });
        service.deletePortMapping(17271);
        assertThat(gateway.mappings).isEmpty();
        assertThatThrownBy(() -> service.deletePortMapping(17271))
                .isInstanceOfSatisfying(UpnpException.class, e -> assertThat(e.code()).isEqualTo(714));
    }

    @Test
    void forwardsBothPortsToThisComputerAndRemovesThem() {
        RouterPorts router = new RouterPorts(discovery(), http, true);

        RouterPorts.Outcome outcome = router.open(PORTS);

        assertThat(outcome.state()).isEqualTo("ok");
        assertThat(outcome.internetReady()).isTrue();
        assertThat(outcome.externalAddress()).isEqualTo("84.152.31.7");
        assertThat(outcome.lanAddress()).isEqualTo("127.0.0.1"); // the end of a connection to the (loopback) gateway
        assertThat(outcome.message()).isEqualTo("Forwarded TCP ports 17271 and 17279 to 127.0.0.1 on Fake Router 3000.");
        assertThat(outcome.advice()).isNull();
        assertThat(gateway.mappings).containsOnlyKeys(17271, 17279).containsValue("127.0.0.1");

        router.close();
        assertThat(gateway.mappings).isEmpty();
        assertThat(gateway.actions).filteredOn(a -> a.startsWith("DeletePortMapping")).hasSize(2);
    }

    @Test
    void aRouterRefusingPermanentLeasesGetsADayLeaseRenewed() {
        gateway.addFault = lease -> lease.equals("0") ? 402 : null;
        RouterPorts router = new RouterPorts(discovery(), http, true);

        assertThat(router.open(PORTS).state()).isEqualTo("ok");
        assertThat(gateway.actions).filteredOn(a -> a.startsWith("AddPortMapping") && a.endsWith("NewLeaseDuration=86400"))
                .hasSize(2);

        gateway.actions.clear();
        assertThat(router.renew()).isTrue();
        assertThat(gateway.actions).filteredOn(a -> a.startsWith("AddPortMapping")).hasSize(2);
        router.close();
    }

    @Test
    void aPortForwardedToAnotherDeviceIsAConflictAndNothingIsLeftBehind() {
        gateway.mappings.put(17279, "192.168.1.50");
        RouterPorts router = new RouterPorts(discovery(), http, true);

        RouterPorts.Outcome outcome = router.open(PORTS);

        assertThat(outcome.state()).isEqualTo("error");
        assertThat(outcome.message()).contains("port 17279").contains("another device (192.168.1.50)");
        assertThat(outcome.advice()).contains("forward TCP ports 17271 and 17279 to 127.0.0.1").contains("friend host");
        assertThat(gateway.mappings).containsOnlyKeys(17279); // 17271 was removed again
    }

    @Test
    void aPortAlreadyForwardedToThisComputerIsFine() {
        gateway.mappings.put(17271, "127.0.0.1");
        gateway.addFault = lease -> 718;
        RouterPorts router = new RouterPorts(discovery(), http, true);

        RouterPorts.Outcome outcome = router.open(List.of(17271));

        assertThat(outcome.state()).isEqualTo("ok");
    }

    @Test
    void aRouterThatForbidsChangesExplainsManualForwarding() {
        gateway.addFault = lease -> 606;
        RouterPorts.Outcome outcome = new RouterPorts(discovery(), http, true).open(PORTS);

        assertThat(outcome.state()).isEqualTo("error");
        assertThat(outcome.message()).contains("doesn't allow programs to change port forwarding");
        assertThat(gateway.mappings).isEmpty();
    }

    @Test
    void carrierGradeNatAndDoubleNatSayFriendsElsewhereCantConnect() {
        gateway.externalIp = "100.72.14.9";
        RouterPorts.Outcome cgnat = new RouterPorts(discovery(), http, true).open(PORTS);
        assertThat(cgnat.state()).isEqualTo("warning");
        assertThat(cgnat.internetReady()).isFalse();
        assertThat(cgnat.message()).contains("carrier-grade NAT");
        assertThat(cgnat.advice()).contains("shared address (100.72.14.9)").contains("have one of them host");

        gateway.externalIp = "192.168.0.4";
        RouterPorts.Outcome doubleNat = new RouterPorts(discovery(), http, true).open(PORTS);
        assertThat(doubleNat.message()).contains("double NAT");
        assertThat(doubleNat.advice()).contains("(192.168.0.4) is a private one").contains("bridge mode");
    }

    @Test
    void noAnswerExplainsManualForwardingAndHavingAFriendHost() {
        RouterPorts.Outcome outcome = new RouterPorts(List::of, http, true).open(PORTS);

        assertThat(outcome.state()).isEqualTo("warning");
        assertThat(outcome.message()).contains("UPnP");
        assertThat(outcome.advice()).contains("forward TCP ports 17271 and 17279").contains("have a friend host");
    }

    @Test
    void testModeOnlyReadsTheRouter() {
        RouterPorts.Outcome outcome = new RouterPorts(discovery(), http, false).open(PORTS);

        assertThat(outcome.state()).isEqualTo("skipped");
        assertThat(outcome.message()).startsWith("Test mode: found Fake Router 3000 (internet address 84.152.31.7)");
        assertThat(gateway.actions).allMatch(a -> a.startsWith("GetExternalIPAddress"));
        assertThat(gateway.mappings).isEmpty();
    }

    @Test
    void externalAddressClassification() {
        assertThat(ExternalAddress.classify("84.152.31.7")).isEqualTo(ExternalAddress.PUBLIC);
        assertThat(ExternalAddress.classify("100.64.0.1")).isEqualTo(ExternalAddress.CGNAT);
        assertThat(ExternalAddress.classify("100.127.255.254")).isEqualTo(ExternalAddress.CGNAT);
        assertThat(ExternalAddress.classify("100.128.0.1")).isEqualTo(ExternalAddress.PUBLIC);
        assertThat(ExternalAddress.classify("100.63.255.255")).isEqualTo(ExternalAddress.PUBLIC);
        assertThat(ExternalAddress.classify("10.1.2.3")).isEqualTo(ExternalAddress.PRIVATE);
        assertThat(ExternalAddress.classify("172.16.0.1")).isEqualTo(ExternalAddress.PRIVATE);
        assertThat(ExternalAddress.classify("172.32.0.1")).isEqualTo(ExternalAddress.PUBLIC);
        assertThat(ExternalAddress.classify("192.168.0.4")).isEqualTo(ExternalAddress.PRIVATE);
        assertThat(ExternalAddress.classify("169.254.1.1")).isEqualTo(ExternalAddress.PRIVATE);
        assertThat(ExternalAddress.classify("0.0.0.0")).isEqualTo(ExternalAddress.UNKNOWN);
        assertThat(ExternalAddress.classify("")).isEqualTo(ExternalAddress.UNKNOWN);
        assertThat(ExternalAddress.classify(null)).isEqualTo(ExternalAddress.UNKNOWN);
        assertThat(ExternalAddress.classify("router.local")).isEqualTo(ExternalAddress.UNKNOWN);
    }
}
