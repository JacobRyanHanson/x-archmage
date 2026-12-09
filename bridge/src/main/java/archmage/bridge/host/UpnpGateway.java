package archmage.bridge.host;

import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.Node;
import org.w3c.dom.NodeList;
import org.xml.sax.InputSource;

import javax.xml.XMLConstants;
import javax.xml.parsers.DocumentBuilder;
import javax.xml.parsers.DocumentBuilderFactory;
import java.io.IOException;
import java.io.StringReader;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * One WAN connection service of an Internet Gateway Device (WANIPConnection or WANPPPConnection, version 1 or 2),
 * read from the device's description, and the SOAP actions hosting needs: GetExternalIPAddress, AddPortMapping,
 * GetSpecificPortMappingEntry and DeletePortMapping.
 */
public final class UpnpGateway {

    private static final Duration TIMEOUT = Duration.ofSeconds(4);

    private final HttpClient http;
    private final String location;
    private final String friendlyName;
    private final String serviceType;
    private final URI controlUrl;

    UpnpGateway(HttpClient http, String location, String friendlyName, String serviceType, URI controlUrl) {
        this.http = http;
        this.location = location;
        this.friendlyName = friendlyName;
        this.serviceType = serviceType;
        this.controlUrl = controlUrl;
    }

    /** An HTTP/1.1 client (some routers' tiny servers choke on an HTTP/2 upgrade) with short timeouts. */
    public static HttpClient newHttpClient() {
        return HttpClient.newBuilder()
                .version(HttpClient.Version.HTTP_1_1)
                .connectTimeout(TIMEOUT)
                .followRedirects(HttpClient.Redirect.NEVER)
                .build();
    }

    /** Fetches the description at {@code location} and returns its WAN connection services. */
    public static List<UpnpGateway> fetch(HttpClient http, String location) throws UpnpException {
        HttpRequest request = HttpRequest.newBuilder(URI.create(location)).timeout(TIMEOUT).GET().build();
        try {
            HttpResponse<String> response = http.send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            if (response.statusCode() != 200) {
                throw new UpnpException(-1, "the router's description answered HTTP " + response.statusCode());
            }
            return fromDescription(http, location, response.body());
        } catch (IOException e) {
            throw new UpnpException("couldn't read the router's description: " + e.getMessage(), e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new UpnpException("interrupted", e);
        } catch (IllegalArgumentException e) {
            throw new UpnpException("the router gave an invalid description address: " + location, e);
        }
    }

    /**
     * The WAN connection services of a description document, WANIPConnection first. Relative control URLs resolve
     * against the description's {@code URLBase} when it has one, else against its own location.
     */
    static List<UpnpGateway> fromDescription(HttpClient http, String location, String xml) throws UpnpException {
        Document doc = parse(xml);
        Element root = doc.getDocumentElement();
        String base = location;
        Element urlBase = child(root, "URLBase");
        if (urlBase != null && !urlBase.getTextContent().isBlank()) {
            base = urlBase.getTextContent().trim();
        }
        Element firstName = first(root, "friendlyName");
        String friendlyName = firstName == null ? "" : firstName.getTextContent().trim();
        List<UpnpGateway> ip = new ArrayList<>();
        List<UpnpGateway> ppp = new ArrayList<>();
        for (Element service : all(root, "service")) {
            Element type = child(service, "serviceType");
            Element control = child(service, "controlURL");
            if (type == null || control == null || control.getTextContent().isBlank()) {
                continue;
            }
            String serviceType = type.getTextContent().trim();
            URI controlUrl;
            try {
                controlUrl = URI.create(base).resolve(control.getTextContent().trim());
            } catch (IllegalArgumentException e) {
                continue;
            }
            if (serviceType.contains(":WANIPConnection:")) {
                ip.add(new UpnpGateway(http, location, friendlyName, serviceType, controlUrl));
            } else if (serviceType.contains(":WANPPPConnection:")) {
                ppp.add(new UpnpGateway(http, location, friendlyName, serviceType, controlUrl));
            }
        }
        ip.addAll(ppp);
        return ip;
    }

    public String location() {
        return location;
    }

    public String serviceType() {
        return serviceType;
    }

    public URI controlUrl() {
        return controlUrl;
    }

    /** The router's name for the panel ("the router" when it has none). */
    public String name() {
        return friendlyName.isEmpty() ? "your router" : friendlyName;
    }

    /** The address this computer has on the network the router is on (the local end of a connection to it). */
    public InetAddress localAddress() throws IOException {
        int port = controlUrl.getPort() > 0 ? controlUrl.getPort() : 80;
        try (Socket socket = new Socket()) {
            socket.connect(new InetSocketAddress(controlUrl.getHost(), port), (int) TIMEOUT.toMillis());
            return socket.getLocalAddress();
        }
    }

    public String externalIpAddress() throws UpnpException {
        return call("GetExternalIPAddress", Map.of()).getOrDefault("NewExternalIPAddress", "");
    }

    public void addPortMapping(int externalPort, String internalClient, int internalPort, String description,
                               int leaseSeconds) throws UpnpException {
        Map<String, String> args = new LinkedHashMap<>();
        args.put("NewRemoteHost", "");
        args.put("NewExternalPort", String.valueOf(externalPort));
        args.put("NewProtocol", "TCP");
        args.put("NewInternalPort", String.valueOf(internalPort));
        args.put("NewInternalClient", internalClient);
        args.put("NewEnabled", "1");
        args.put("NewPortMappingDescription", description);
        args.put("NewLeaseDuration", String.valueOf(leaseSeconds));
        call("AddPortMapping", args);
    }

    /** The internal client the TCP mapping of {@code externalPort} goes to, or null when there is none. */
    public String mappedClient(int externalPort) throws UpnpException {
        Map<String, String> args = new LinkedHashMap<>();
        args.put("NewRemoteHost", "");
        args.put("NewExternalPort", String.valueOf(externalPort));
        args.put("NewProtocol", "TCP");
        try {
            return call("GetSpecificPortMappingEntry", args).get("NewInternalClient");
        } catch (UpnpException e) {
            if (e.code() == UpnpException.NO_SUCH_ENTRY) {
                return null;
            }
            throw e;
        }
    }

    public void deletePortMapping(int externalPort) throws UpnpException {
        Map<String, String> args = new LinkedHashMap<>();
        args.put("NewRemoteHost", "");
        args.put("NewExternalPort", String.valueOf(externalPort));
        args.put("NewProtocol", "TCP");
        call("DeletePortMapping", args);
    }

    /** Invokes {@code action} and returns its out arguments by name; a SOAP fault becomes its UPnPError. */
    Map<String, String> call(String action, Map<String, String> args) throws UpnpException {
        StringBuilder body = new StringBuilder()
                .append("<?xml version=\"1.0\"?>\r\n")
                .append("<s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\" ")
                .append("s:encodingStyle=\"http://schemas.xmlsoap.org/soap/encoding/\">")
                .append("<s:Body><u:").append(action).append(" xmlns:u=\"").append(serviceType).append("\">");
        args.forEach((name, value) -> body.append('<').append(name).append('>').append(escape(value))
                .append("</").append(name).append('>'));
        body.append("</u:").append(action).append("></s:Body></s:Envelope>\r\n");
        HttpRequest request = HttpRequest.newBuilder(controlUrl)
                .timeout(TIMEOUT)
                .header("Content-Type", "text/xml; charset=\"utf-8\"")
                .header("SOAPAction", "\"" + serviceType + "#" + action + "\"")
                .POST(HttpRequest.BodyPublishers.ofString(body.toString(), StandardCharsets.UTF_8))
                .build();
        HttpResponse<String> response;
        try {
            response = http.send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        } catch (IOException e) {
            throw new UpnpException("no answer from the router (" + e.getMessage() + ")", e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new UpnpException("interrupted", e);
        }
        if (response.statusCode() == 200) {
            return outArguments(response.body(), action);
        }
        Document fault = tryParse(response.body());
        if (fault != null) {
            Element code = first(fault.getDocumentElement(), "errorCode");
            Element description = first(fault.getDocumentElement(), "errorDescription");
            if (code != null) {
                int number;
                try {
                    number = Integer.parseInt(code.getTextContent().trim());
                } catch (NumberFormatException e) {
                    number = -1;
                }
                throw new UpnpException(number, description == null ? "error " + number : description.getTextContent().trim());
            }
        }
        throw new UpnpException(-1, "the router answered HTTP " + response.statusCode());
    }

    private static Map<String, String> outArguments(String xml, String action) throws UpnpException {
        Document doc = parse(xml);
        Element answer = first(doc.getDocumentElement(), action + "Response");
        Map<String, String> out = new LinkedHashMap<>();
        if (answer != null) {
            NodeList children = answer.getChildNodes();
            for (int i = 0; i < children.getLength(); i++) {
                if (children.item(i) instanceof Element) {
                    Element e = (Element) children.item(i);
                    out.put(localName(e), e.getTextContent().trim());
                }
            }
        }
        return out;
    }

    private static String escape(String value) {
        return value.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;");
    }

    private static Document tryParse(String xml) {
        try {
            return parse(xml);
        } catch (UpnpException e) {
            return null;
        }
    }

    /** Namespace-aware, with no DTDs or external entities fetched (the document comes from the network). */
    static Document parse(String xml) throws UpnpException {
        try {
            DocumentBuilderFactory factory = DocumentBuilderFactory.newInstance();
            factory.setNamespaceAware(true);
            factory.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true);
            factory.setFeature("http://xml.org/sax/features/external-general-entities", false);
            factory.setFeature("http://xml.org/sax/features/external-parameter-entities", false);
            factory.setFeature("http://apache.org/xml/features/nonvalidating/load-external-dtd", false);
            factory.setXIncludeAware(false);
            factory.setExpandEntityReferences(false);
            DocumentBuilder builder = factory.newDocumentBuilder();
            builder.setErrorHandler(null);
            return builder.parse(new InputSource(new StringReader(xml == null ? "" : xml.trim())));
        } catch (Exception e) {
            throw new UpnpException("the router sent unreadable XML", e);
        }
    }

    private static String localName(Node node) {
        String name = node.getLocalName() != null ? node.getLocalName() : node.getNodeName();
        int colon = name.indexOf(':');
        return colon >= 0 ? name.substring(colon + 1) : name;
    }

    private static Element child(Element parent, String name) {
        NodeList children = parent.getChildNodes();
        for (int i = 0; i < children.getLength(); i++) {
            if (children.item(i) instanceof Element && name.equals(localName(children.item(i)))) {
                return (Element) children.item(i);
            }
        }
        return null;
    }

    private static Element first(Element root, String name) {
        List<Element> found = all(root, name);
        return found.isEmpty() ? null : found.get(0);
    }

    private static List<Element> all(Element root, String name) {
        List<Element> found = new ArrayList<>();
        NodeList nodes = root.getElementsByTagNameNS("*", "*");
        if (name.equals(localName(root))) {
            found.add(root);
        }
        for (int i = 0; i < nodes.getLength(); i++) {
            if (name.equals(localName(nodes.item(i)))) {
                found.add((Element) nodes.item(i));
            }
        }
        return found;
    }

    @Override
    public String toString() {
        return name() + " " + serviceType + " at " + controlUrl;
    }
}
