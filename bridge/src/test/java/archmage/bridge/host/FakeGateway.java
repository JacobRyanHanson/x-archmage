package archmage.bridge.host;

import com.sun.net.httpserver.HttpServer;

import java.io.IOException;
import java.io.OutputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.SocketException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.Function;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * A fake Internet Gateway Device on 127.0.0.1: an SSDP responder answering M-SEARCH with the description's location,
 * and an HTTP server with the description and a WANIPConnection control URL that keeps a port mapping table.
 */
final class FakeGateway implements AutoCloseable {

    final HttpServer http;
    final DatagramSocket ssdp;
    final List<String> actions = new CopyOnWriteArrayList<>();
    final List<String> searches = new CopyOnWriteArrayList<>();
    /** external port -> internal client */
    final Map<Integer, String> mappings = new ConcurrentHashMap<>();
    volatile String externalIp = "84.152.31.7";
    /** a fault code to answer an AddPortMapping with, by its lease; null: accept */
    volatile Function<String, Integer> addFault = lease -> null;
    volatile String description;
    private final Thread responder;

    FakeGateway() throws IOException {
        http = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        description = description("/upnp/", "ctl/IPConn").replace("BASE", base());
        http.createContext("/rootDesc.xml", exchange -> {
            byte[] body = description.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "text/xml");
            exchange.sendResponseHeaders(200, body.length);
            try (OutputStream out = exchange.getResponseBody()) {
                out.write(body);
            }
        });
        http.createContext("/upnp/ctl/IPConn", exchange -> {
            String soapAction = exchange.getRequestHeaders().getFirst("SOAPAction");
            String request = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
            String action = soapAction.replaceAll(".*#(\\w+)\"?", "$1");
            actions.add(action + " " + args(request));
            Object[] answer = answer(action, request);
            byte[] body = ((String) answer[1]).getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders((Integer) answer[0], body.length);
            try (OutputStream out = exchange.getResponseBody()) {
                out.write(body);
            }
        });
        http.start();
        ssdp = new DatagramSocket(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0));
        responder = new Thread(this::respond, "fake-ssdp");
        responder.setDaemon(true);
        responder.start();
    }

    static String description(String urlBasePath, String controlUrl) {
        return "<?xml version=\"1.0\"?>\n"
                + "<root xmlns=\"urn:schemas-upnp-org:device-1-0\">\n"
                + "<specVersion><major>1</major><minor>0</minor></specVersion>\n"
                + (urlBasePath == null ? "" : "<URLBase>BASE" + urlBasePath + "</URLBase>\n")
                + "<device><deviceType>urn:schemas-upnp-org:device:InternetGatewayDevice:1</deviceType>"
                + "<friendlyName>Fake Router 3000</friendlyName>"
                + "<serviceList><service><serviceType>urn:schemas-upnp-org:service:Layer3Forwarding:1</serviceType>"
                + "<controlURL>/ctl/L3F</controlURL></service></serviceList>"
                + "<deviceList><device><deviceType>urn:schemas-upnp-org:device:WANDevice:1</deviceType>"
                + "<deviceList><device><deviceType>urn:schemas-upnp-org:device:WANConnectionDevice:1</deviceType>"
                + "<serviceList><service><serviceType>urn:schemas-upnp-org:service:WANIPConnection:1</serviceType>"
                + "<serviceId>urn:upnp-org:serviceId:WANIPConn1</serviceId>"
                + "<controlURL>" + controlUrl + "</controlURL><eventSubURL>/evt/IPConn</eventSubURL>"
                + "<SCPDURL>/WANIPCn.xml</SCPDURL></service></serviceList>"
                + "</device></deviceList></device></deviceList></device></root>\n";
    }

    String base() {
        return "http://127.0.0.1:" + http.getAddress().getPort();
    }

    String location() {
        return base() + "/rootDesc.xml";
    }

    InetSocketAddress ssdpAddress() {
        return new InetSocketAddress(InetAddress.getLoopbackAddress(), ssdp.getLocalPort());
    }

    private void respond() {
        byte[] buffer = new byte[2048];
        while (!ssdp.isClosed()) {
            DatagramPacket packet = new DatagramPacket(buffer, buffer.length);
            try {
                ssdp.receive(packet);
            } catch (SocketException e) {
                return;
            } catch (IOException e) {
                continue;
            }
            String request = new String(packet.getData(), 0, packet.getLength(), StandardCharsets.US_ASCII);
            Matcher st = Pattern.compile("(?m)^ST: ([^\r\n]*)").matcher(request);
            if (!request.startsWith("M-SEARCH") || !st.find()) {
                continue;
            }
            searches.add(st.group(1));
            String reply = "HTTP/1.1 200 OK\r\nCACHE-CONTROL: max-age=120\r\nST: " + st.group(1) + "\r\n"
                    + "USN: uuid:fake::" + st.group(1) + "\r\nEXT:\r\nSERVER: Fake UPnP/1.1\r\n"
                    + "LOCATION: " + location() + "\r\n\r\n";
            byte[] bytes = reply.getBytes(StandardCharsets.US_ASCII);
            try {
                ssdp.send(new DatagramPacket(bytes, bytes.length, packet.getSocketAddress()));
            } catch (IOException ignored) {
                // the test fails on its own
            }
        }
    }

    private Object[] answer(String action, String request) {
        switch (action) {
            case "GetExternalIPAddress":
                return ok(action, "<NewExternalIPAddress>" + externalIp + "</NewExternalIPAddress>");
            case "AddPortMapping": {
                int port = Integer.parseInt(arg(request, "NewExternalPort"));
                String client = arg(request, "NewInternalClient");
                Integer fault = addFault.apply(arg(request, "NewLeaseDuration"));
                if (fault != null) {
                    return fault(fault, "Refused");
                }
                String owner = mappings.get(port);
                if (owner != null && !owner.equals(client)) {
                    return fault(718, "ConflictInMappingEntry");
                }
                mappings.put(port, client);
                return ok(action, "");
            }
            case "GetSpecificPortMappingEntry": {
                String owner = mappings.get(Integer.parseInt(arg(request, "NewExternalPort")));
                return owner == null ? fault(714, "NoSuchEntryInArray")
                        : ok(action, "<NewInternalPort>1</NewInternalPort><NewInternalClient>" + owner + "</NewInternalClient>");
            }
            case "DeletePortMapping": {
                String removed = mappings.remove(Integer.parseInt(arg(request, "NewExternalPort")));
                return removed == null ? fault(714, "NoSuchEntryInArray") : ok(action, "");
            }
            default:
                return fault(401, "Invalid Action");
        }
    }

    private static String args(String request) {
        Matcher m = Pattern.compile("<(New\\w+)>([^<]*)</New\\w+>").matcher(request);
        StringBuilder out = new StringBuilder();
        while (m.find()) {
            out.append(m.group(1)).append('=').append(m.group(2)).append(' ');
        }
        return out.toString().trim();
    }

    private static String arg(String request, String name) {
        Matcher m = Pattern.compile("<" + name + ">([^<]*)</" + name + ">").matcher(request);
        return m.find() ? m.group(1) : "";
    }

    private static Object[] ok(String action, String out) {
        return new Object[]{200, "<?xml version=\"1.0\"?><s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\">"
                + "<s:Body><u:" + action + "Response xmlns:u=\"urn:schemas-upnp-org:service:WANIPConnection:1\">" + out
                + "</u:" + action + "Response></s:Body></s:Envelope>"};
    }

    private static Object[] fault(int code, String description) {
        return new Object[]{500, "<?xml version=\"1.0\"?><s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\">"
                + "<s:Body><s:Fault><faultcode>s:Client</faultcode><faultstring>UPnPError</faultstring><detail>"
                + "<UPnPError xmlns=\"urn:schemas-upnp-org:control-1-0\"><errorCode>" + code + "</errorCode>"
                + "<errorDescription>" + description + "</errorDescription></UPnPError></detail></s:Fault></s:Body></s:Envelope>"};
    }

    @Override
    public void close() {
        ssdp.close();
        http.stop(0);
    }
}
