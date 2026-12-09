#!/bin/sh
# Archmage: let friends on other computers reach the server you host.
#
# The macOS firewall allows programs rather than ports. When it is on, this allows incoming connections for the
# Java that runs Archmage's server (it listens on TCP 17171, the port friends connect to, and 17179, its callback
# port; Archmage itself shares players' pictures on 17172 with the same Java), as Archmage's "Host a server" does when you enter your password in its prompt. Double-click it, or run it
# with the path of that java: ./open-ports-macos.command \
#   /Applications/Archmage.app/Contents/runtime/Contents/Home/bin/java
# To undo: sudo /usr/libexec/ApplicationFirewall/socketfilterfw --remove <that java>
#
# Your router must forward the two ports (TCP) to this Mac too; Archmage does that through UPnP when the router
# allows it. See docs/hosting.md.
set -eu

FW=/usr/libexec/ApplicationFirewall/socketfilterfw
HERE="$(cd "$(dirname "$0")" && pwd)"

if ! "$FW" --getglobalstate | grep -q enabled; then
    echo "The macOS firewall is off: nothing to change."
    exit 0
fi
if "$FW" --getblockall | grep -q enabled; then
    echo "The firewall blocks all incoming connections. Turn off \"Block all incoming connections\" in"
    echo "System Settings > Network > Firewall > Options, then run this again."
    exit 1
fi

JAVA="${1:-}"
if [ -z "$JAVA" ]; then
    # the bundled runtime: from the download's scripts/ folder (beside Archmage.app), from the copy inside the app
    # (Archmage.app/Contents/app/scripts), or the app moved to Applications
    for candidate in "$HERE/../Archmage.app/Contents/runtime/Contents/Home/bin/java" \
                     "$HERE/../../runtime/Contents/Home/bin/java" \
                     "/Applications/Archmage.app/Contents/runtime/Contents/Home/bin/java"; do
        [ -x "$candidate" ] && JAVA="$candidate" && break
    done
fi
if [ -z "$JAVA" ] || [ ! -x "$JAVA" ]; then
    echo "Couldn't find Archmage's java. Run: $0 /path/to/Archmage.app/Contents/runtime/Contents/Home/bin/java" >&2
    exit 1
fi

echo "Allowing incoming connections for $JAVA (you'll be asked for your password)..."
sudo "$FW" --add "$JAVA"
sudo "$FW" --unblockapp "$JAVA"
echo "Done. Friends can now reach the server on ports 17171, 17179 and 17172."
