# Hosting a server

Archmage can run an XMage server on your computer so friends can join your games, at home or over the internet.
Click **Host a server** on the home screen, then **Start hosting**. Archmage then:

1. starts the XMage server on this computer;
2. asks your router to forward the server's ports to this computer (UPnP);
3. lets those ports through this computer's firewall, asking for your permission when the system needs it;
4. shows the addresses to give your friends, with a copy button for each.

When the server is running, **Play on my server** adds "My server" (127.0.0.1) to your server list and connects you.
**Stop hosting** (or quitting Archmage) stops the server and removes the router's port forwards. So does closing every
Archmage tab: Archmage quits a few minutes later, and your server with it. Keep a tab open while friends play.

Nothing is relayed through anyone else's computer: your friends connect straight to yours.

## Which address to share

| Your friend is…                   | Give them                                                | Shown as                     |
| --------------------------------- | -------------------------------------------------------- | ---------------------------- |
| on another network (the internet) | your internet address and port, e.g. `84.152.31.7:17171` | Friends elsewhere            |
| on your home network (same Wi-Fi) | this computer's local address, e.g. `192.168.1.23:17171` | Friends on your home network |

They add it in Archmage with **Add server** (host and port), or in any XMage client.

Your internet address can change when your router reconnects; host again and check the panel if friends can't
connect on another day.

## The ports

The server uses three TCP ports, and friends need to reach all of them:

| Port  | What it is                                                                                      |
| ----- | ----------------------------------------------------------------------------------------------- |
| 17171 | the port friends connect to                                                                     |
| 17179 | the server's callback port: once connected, each player's client opens a second connection here |
| 17172 | the first port + 1: players' own avatar pictures (below)                                        |

You can choose other ports in the host panel before starting (for example when another XMage server already uses
17171). Your friends then use your new first port; the pictures move with it (first port + 1).

### Players' own avatar pictures

XMage only sends avatar numbers between players, so a picture you upload in Preferences > Avatar is normally seen by
you alone. While you host, Archmage also keeps the pictures of the Archmage players on your server (in memory, until
you stop hosting), so they see each other's. Players on the original XMage client, and every server not hosted with
Archmage, still see the built-in avatar each player picked.

Before sending anything, a player's Archmage asks the server's first port + 1 whether it shares pictures; only then
does it send its picture and fetch the others'. The first Archmage to put up a picture for a name keeps that name's
picture until hosting stops.

## What hosting changes

### On this computer

- The server's files live in the `server` folder of Archmage's data folder (`%LOCALAPPDATA%\Archmage\server` on
  Windows, `~/Library/Application Support/Archmage/server` on macOS, `~/.local/share/Archmage/server` on Linux): its
  configuration, its own card database and its log, `server.log`. The first start builds the card database, which
  takes a minute or two.
- Firewall, once (the rule stays, and only lets in what a running server listens for):
  - **Windows**: an inbound Windows Defender Firewall rule named **Archmage server** that allows TCP on the three ports.
    Windows asks for permission (UAC). Windows may also ask whether Java may communicate on networks: choose
    **Allow**.
  - **Linux**: when ufw or firewalld is active, `ufw allow <port>/tcp` for each port, or `firewall-cmd
--add-port` (now and permanently). A password prompt (pkexec) asks first. With neither active, nothing changes.
  - **macOS**: when the application firewall is on, the server's Java is added to it and allowed
    (`socketfilterfw --add` and `--unblockapp`), after an administrator password prompt. If you skip that, macOS asks
    whether Java may accept incoming connections when the server starts: click **Allow**.

### On your router

Three port forwards, TCP, from the same ports on the router to this computer, named "Archmage". They are made through
UPnP (Universal Plug and Play) and removed when you stop hosting or quit Archmage. Archmage asks for a permanent
forward; a router that only gives timed ones gets a day's forward, renewed while you host.

If Archmage closes unexpectedly, the forwards may stay until you host again (which reuses them) or the router
restarts. A server left running is stopped the next time you host.

## When it doesn't work

The host panel shows each step's result and, when something is wrong, what to do in plain words.

### "Your router didn't answer" (no UPnP)

Your router has UPnP turned off, or doesn't support it. Friends on your home network can still join. For friends
elsewhere, either:

- turn on UPnP in your router's settings (often under "Advanced", "NAT forwarding" or "UPnP"), then host again; or
- forward the ports by hand: in your router's settings, add three port forwards (also called "virtual servers"), TCP,
  external port 17171 to internal port 17171, 17179 to 17179 and 17172 to 17172, all to this computer's local address (the one
  under "Friends on your home network"). Giving this computer a fixed local address (a DHCP reservation) keeps the
  forwards working after a restart; or
- have a friend whose router does this host instead.

### "Another device already uses this port" (UPnP error 718)

The router already forwards that port to a different computer, perhaps one that hosted before. Stop hosting there,
or choose other ports in the host panel.

### Carrier-grade NAT (an internet address starting with 100.64 to 100.127)

Your internet provider shares one public address between many customers, so nobody on the internet can open a
connection to your computer, whatever your router does. Friends on your home network can still join. To play with
friends elsewhere, have one of them host, or ask your provider for a public IPv4 address (some provide one on
request, sometimes for a fee).

### Double NAT (a private internet address such as 192.168.x.x or 10.x.x.x)

Your router is connected through another router, usually your provider's modem-router, so the forwards only reach
halfway. Either forward the two ports on the outer device too (to your router's address), or put the provider's
device in bridge mode (or your own router in access-point mode), or have a friend host.

### The firewall step needs you

If you declined the permission prompt, friends on other computers may be blocked by this computer's firewall. Host
again and accept it, or run the script that does the same by hand, from the `scripts` folder of the download:

| System  | Script                                                               |
| ------- | -------------------------------------------------------------------- |
| Windows | `open-ports-windows.cmd` (double-click; it asks for permission)      |
| Linux   | `open-ports-linux.sh` (uses sudo in a terminal, or pkexec)           |
| macOS   | `open-ports-macos.command` (double-click; it asks for your password) |

Each takes other ports as two arguments, for example `open-ports-linux.sh 17271 17279`. Other firewalls (antivirus
suites, for example) need the same two TCP ports allowed by hand.

### The server doesn't start

- "Port … is already in use": another program, often another XMage server, uses that port. Choose other ports.
- Anything else: the panel names the server's log, `server.log` in the server folder. Its last lines say what went
  wrong.

### Checking from outside

Most routers can't connect to their own internet address from inside the home network, so testing the internet
address from this computer, or from a phone on the same Wi-Fi, can fail even when it works for friends. Test from a
phone on mobile data, or ask a friend to try.

## For developers

- The bridge's `host` RPC target (`archmage.bridge.host.HostService`): `status()`, `start({port?, secondaryPort?})`,
  `stop()`; each change is pushed as a `hostStatus` event. The UI is `ui/src/features/host`.
- The server runs with the bridge's own Java from `<data dir>/server`, from the XMage server distribution in
  `<archmage.home>/server` (or `-Darchmage.serverDist=<dir>` in development). Its `config/config.xml` is the
  distribution's with only `serverAddress` (`0.0.0.0`), `port` and `secondaryBindPort` changed, and it runs with
  `-Dremoting.bind_by_host=false`, so other XMage clients on the network are told an IP address rather than this
  computer's host name. Archmage clients always open the callback connection to the address they connected to
  (`ControlSocketFactory`), which is what makes hosting behind a router work.
- `-Darchmage.host.dryRun=true` makes the router and firewall steps read-only (discovery and the internet address
  only), for testing.
- UPnP discovery sends the SSDP search to the multicast group and, unicast, to the default gateway: host firewalls
  such as ufw drop a router's answers to a multicast search, but let in its answers to a unicast one.
