#!/bin/sh
# Archmage: let friends on other computers reach the server you host.
#
# Allows inbound TCP on three ports in the active firewall (ufw or firewalld), as Archmage's "Host a server" does
# when you enter your password in its prompt:
#   17171  the port friends connect to
#   17179  the server's callback port (each player's client also opens a connection here)
#   17172  the first port + 1: players' own avatar pictures, shared between Archmage players
# With neither ufw nor firewalld active there is nothing to do. Other ports: ./open-ports-linux.sh 17271 17279
# To undo: sudo ufw delete allow 17171/tcp; sudo ufw delete allow 17179/tcp; sudo ufw delete allow 17172/tcp
#      or: sudo firewall-cmd --permanent --remove-port=17171/tcp --remove-port=17179/tcp --remove-port=17172/tcp && sudo firewall-cmd --reload
#
# Your router must forward the same three ports (TCP) to this computer too; Archmage does that through UPnP when the
# router allows it. See docs/hosting.md.
set -eu

PORT="${1:-17171}"
SECONDARY="${2:-17179}"
case "$PORT$SECONDARY" in *[!0-9]*) echo "Ports must be numbers." >&2; exit 2 ;; esac
PICTURES=$((PORT + 1))

# as root already, or through sudo (a terminal) or pkexec (a desktop password prompt)
if [ "$(id -u)" -eq 0 ]; then
    AS_ROOT=""
elif [ -t 0 ] && command -v sudo >/dev/null 2>&1; then
    AS_ROOT="sudo"
elif command -v pkexec >/dev/null 2>&1; then
    AS_ROOT="pkexec"
else
    echo "Run this as root (sudo $0 $PORT $SECONDARY)." >&2
    exit 1
fi

UFW=""
for candidate in /usr/sbin/ufw /sbin/ufw; do
    [ -x "$candidate" ] && UFW="$candidate" && break
done

if [ -n "$UFW" ] && grep -qE '^[[:space:]]*ENABLED[[:space:]]*=[[:space:]]*yes' /etc/ufw/ufw.conf 2>/dev/null; then
    echo "ufw is active: allowing TCP ports $PORT, $SECONDARY and $PICTURES..."
    $AS_ROOT /bin/sh -c "$UFW allow $PORT/tcp comment Archmage && $UFW allow $SECONDARY/tcp comment Archmage && $UFW allow $PICTURES/tcp comment Archmage"
elif command -v firewall-cmd >/dev/null 2>&1 && firewall-cmd --state 2>/dev/null | grep -q running; then
    echo "firewalld is active: allowing TCP ports $PORT, $SECONDARY and $PICTURES (now and after a restart)..."
    $AS_ROOT /bin/sh -c "firewall-cmd --add-port=$PORT/tcp --add-port=$SECONDARY/tcp --add-port=$PICTURES/tcp && firewall-cmd --permanent --add-port=$PORT/tcp --add-port=$SECONDARY/tcp --add-port=$PICTURES/tcp"
else
    echo "No active firewall (ufw or firewalld) on this computer: nothing to change."
    exit 0
fi
echo "Done. Friends can now reach ports $PORT, $SECONDARY and $PICTURES on this computer."
