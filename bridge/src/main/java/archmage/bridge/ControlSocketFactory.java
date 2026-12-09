package archmage.bridge;

import mage.remote.Connection;

import javax.net.SocketFactory;
import java.io.IOException;
import java.net.InetAddress;
import java.net.Socket;

/**
 * Opens the callback control connection (the server's secondary port) to the host this client reached the server on,
 * whatever host the server advertised for it. A server behind a router only knows its own LAN address (or, bound to
 * 0.0.0.0, its host name), which a friend on another network cannot reach; the address they connected to, with the
 * port forwarded, they can. The same rule serves the host's own client (localhost) and players on the same LAN.
 *
 * <p>JBoss Remoting instantiates this by class name (SessionImpl#CONTROL_SOCKET_FACTORY_PROPERTY), so the target is
 * process-wide: the bridge has one session, and it is set from each connect request before the session connects.
 */
public final class ControlSocketFactory extends SocketFactory {

    private static volatile String serverHost;

    /** Remembers the host of a connection about to be opened; returns it unchanged. */
    static Connection connectingTo(Connection connection) {
        if (connection != null && connection.getHost() != null && !connection.getHost().isBlank()) {
            serverHost = connection.getHost().trim();
        }
        return connection;
    }

    /** Unless the property is already set (an empty value turns this off, e.g. to compare with the old behaviour). */
    static void install() {
        if (System.getProperty(mage.remote.SessionImpl.CONTROL_SOCKET_FACTORY_PROPERTY) == null) {
            System.setProperty(mage.remote.SessionImpl.CONTROL_SOCKET_FACTORY_PROPERTY, ControlSocketFactory.class.getName());
        }
    }

    public static SocketFactory getDefault() {
        return new ControlSocketFactory();
    }

    private static String target(String advertised) {
        String host = serverHost;
        return host == null ? advertised : host;
    }

    @Override
    public Socket createSocket() {
        return new Socket();
    }

    @Override
    public Socket createSocket(String host, int port) throws IOException {
        return new Socket(target(host), port);
    }

    @Override
    public Socket createSocket(String host, int port, InetAddress localHost, int localPort) throws IOException {
        return new Socket(target(host), port, localHost, localPort);
    }

    @Override
    public Socket createSocket(InetAddress host, int port) throws IOException {
        return new Socket(target(host.getHostAddress()), port);
    }

    @Override
    public Socket createSocket(InetAddress address, int port, InetAddress localAddress, int localPort) throws IOException {
        return new Socket(target(address.getHostAddress()), port, localAddress, localPort);
    }
}
