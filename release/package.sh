#!/usr/bin/env bash
# Builds the double-click Archmage bundle for one OS: a trimmed Java runtime (jlink), a native launcher app image
# (jpackage) holding the bridge jar and the unzipped XMage server, and the archive users download.
#
# Runs on Linux, macOS and Windows (Git Bash), on the OS it packages for: jlink and jpackage cannot cross-build.
# Needs JDK 21+ (JAVA_HOME or PATH).
#
# Usage:
#   release/package.sh --jar bridge/target/archmage-bridge.jar --server-zip engine/server/target/mage-server.zip \
#       [--os linux|macos|windows] [--arch x64|arm64] [--version 1.2.3] [--label v1.2.3] [--out deploy] [--smoke]
#
#   --os/--arch  default to this machine
#   --version    numeric app version for the launcher metadata (default 1.0.0)
#   --label      version text in the archive name (default: the version)
#   --smoke      after packaging, start the bundle with its own launcher on port 17480 (no browser, temporary data
#                directory) and check the bridge answers and serves the UI
#
# Output in --out: Archmage-<label>-<os>-<arch>.{zip,tar.gz} and its .sha256; work files in --out/work-<os>-<arch>.
set -euo pipefail

REPO=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
JAR="" SERVER_ZIP="" OS="" ARCH="" VERSION="1.0.0" LABEL="" OUT="deploy" SMOKE=0

die() { echo "package.sh: $*" >&2; exit 1; }
step() { echo; echo "==> $*"; }

while [ $# -gt 0 ]; do
    case "$1" in
        --jar) JAR=$2; shift 2 ;;
        --server-zip) SERVER_ZIP=$2; shift 2 ;;
        --os) OS=$2; shift 2 ;;
        --arch) ARCH=$2; shift 2 ;;
        --version) VERSION=$2; shift 2 ;;
        --label) LABEL=$2; shift 2 ;;
        --out) OUT=$2; shift 2 ;;
        --smoke) SMOKE=1; shift ;;
        -h|--help) sed -n '2,20p' "$0"; exit 0 ;;
        *) die "unknown argument: $1" ;;
    esac
done

if [ -z "$OS" ]; then
    case "$(uname -s)" in
        Linux*) OS=linux ;;
        Darwin*) OS=macos ;;
        MINGW*|MSYS*|CYGWIN*) OS=windows ;;
        *) die "unknown OS $(uname -s); pass --os" ;;
    esac
fi
if [ -z "$ARCH" ]; then
    case "$(uname -m)" in
        x86_64|amd64) ARCH=x64 ;;
        arm64|aarch64) ARCH=arm64 ;;
        *) die "unknown architecture $(uname -m); pass --arch" ;;
    esac
fi
case "$OS" in linux|macos|windows) ;; *) die "--os must be linux, macos or windows" ;; esac
[ -n "$JAR" ] && [ -f "$JAR" ] || die "--jar: bridge jar not found (${JAR:-not given}); build it with: make ui bridge"
[ -n "$SERVER_ZIP" ] && [ -f "$SERVER_ZIP" ] || die "--server-zip: not found (${SERVER_ZIP:-not given}); build it with:
    cd engine/server && mvn -B package assembly:single -DskipTests"
unzip -l "$JAR" ui/index.html > /dev/null 2>&1 || jar tf "$JAR" | grep -qx 'ui/index.html' \
    || die "$JAR has no UI (ui/index.html); run 'make ui' before building the bridge"

# jpackage wants a numeric version; macOS also wants its first number above zero
APP_VERSION=$(printf '%s' "$VERSION" | sed -E 's/^v//; s/^([0-9]+(\.[0-9]+){0,2}).*/\1/')
if ! printf '%s' "$APP_VERSION" | grep -Eq '^[1-9][0-9]*(\.[0-9]+){0,2}$'; then
    echo "package.sh: '$VERSION' is not usable as an app version; using 1.0.0 for the launcher metadata" >&2
    APP_VERSION=1.0.0
fi
LABEL=${LABEL:-$VERSION}

# Windows: hand the JDK tools native paths, and keep Git Bash from rewriting arguments
if [ "$OS" = windows ]; then
    export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*'
    native() { cygpath -w "$1"; }
    EXE=.exe
else
    native() { printf '%s' "$1"; }
    EXE=
fi
if [ -n "${JAVA_HOME:-}" ]; then
    JDK_BIN="$JAVA_HOME/bin"
    [ "$OS" = windows ] && JDK_BIN=$(cygpath -u "$JDK_BIN")
else
    JDK_BIN=$(dirname "$(command -v jlink)") || die "no JDK: set JAVA_HOME or put jlink on PATH"
fi
for tool in jlink jpackage jdeps java; do
    [ -x "$JDK_BIN/$tool$EXE" ] || die "$JDK_BIN/$tool$EXE not found (JDK 21+ needed)"
done
"$JDK_BIN/java$EXE" -version 2>&1 | head -1

mkdir -p "$OUT"
OUT=$(cd "$OUT" && pwd)
WORK="$OUT/work-$OS-$ARCH"
NAME="Archmage-$LABEL-$OS-$ARCH"
rm -rf "$WORK"
mkdir -p "$WORK"

# Modules of the bridge and of the XMage server, which the bridge's Host button runs on this same runtime.
# From jdeps --print-module-deps over the bridge jar and every server lib/plugin jar, plus what jdeps cannot see
# (TLS ciphers for HTTPS image downloads, extra charsets, zip filesystems, JMX extras). Checked by running both.
MODULES=java.base,java.compiler,java.datatransfer,java.desktop,java.instrument,java.logging,java.management
MODULES=$MODULES,java.naming,java.net.http,java.prefs,java.rmi,java.scripting,java.security.jgss
MODULES=$MODULES,java.security.sasl,java.sql,java.sql.rowset,java.xml,jdk.unsupported
MODULES=$MODULES,jdk.crypto.ec,jdk.charsets,jdk.zipfs,jdk.management,jdk.net,jdk.security.auth,jdk.localedata
MODULES=$MODULES,jdk.httpserver
if [ "$OS" = windows ]; then
    MODULES=$MODULES,jdk.crypto.mscapi
fi

# The bridge's own needs, checked here: a module left out only fails when that feature runs (v1.1.0's Host button
# hung on a missing jdk.httpserver). The server's jars change rarely and were checked when the list was made.
step "Java modules (jdeps)"
NEEDED=$("$JDK_BIN/jdeps$EXE" --ignore-missing-deps --multi-release 21 --print-module-deps "$(native "$JAR")")
for module in ${NEEDED//,/ }; do
    case ",$MODULES," in
        *",$module,"*) ;;
        *) die "the bridge needs Java module $module: add it to MODULES" ;;
    esac
done

step "Java runtime (jlink)"
"$JDK_BIN/jlink$EXE" \
    --add-modules "$MODULES" \
    --include-locales=en,de,es,fr,it,ja,ko,pt,ru,zh \
    --strip-debug --no-header-files --no-man-pages --compress=zip-6 \
    --output "$(native "$WORK/runtime")"

step "Application files"
# The launcher's own input: only the jar (jpackage puts every jar under --input on the launcher's class path, so
# the server goes in after jpackage).
mkdir -p "$WORK/input" "$WORK/extra/server"
cp "$REPO/release/icons/splash.png" "$WORK/input/splash.png"
if command -v unzip > /dev/null; then
    unzip -q "$SERVER_ZIP" -d "$WORK/extra/server"
else
    zip_path=$(native "$(cd "$(dirname "$SERVER_ZIP")" && pwd)/$(basename "$SERVER_ZIP")")
    (cd "$WORK/extra/server" && "$JDK_BIN/jar$EXE" xf "$zip_path")
fi
[ -n "$(ls "$WORK/extra/server/lib/"mage-server-*.jar 2> /dev/null)" ] || die "$SERVER_ZIP has no lib/mage-server-*.jar"
# The bridge jar bundles the engine and card sets, which the server ships too (byte for byte, from the same build):
# leave those out of the jar and load the server's copies (its manifest Class-Path), some 80 MB less to download.
"$JDK_BIN/java$EXE" "$(native "$REPO/release/SlimBridge.java")" "$(native "$JAR")" \
    "$(native "$WORK/extra/server")" "$(native "$WORK/input/archmage-bridge.jar")"
if [ -d "$REPO/release/scripts" ]; then
    cp -R "$REPO/release/scripts" "$WORK/extra/scripts"
else
    echo "package.sh: warning: release/scripts/ missing; the bundle has no port helper scripts" >&2
fi

# shellcheck disable=SC2088,SC2016 # literal text for README-FIRST.txt
case "$OS" in
    windows) DATA_DIR='%LOCALAPPDATA%\Archmage' ;;
    macos) DATA_DIR='~/Library/Application Support/Archmage' ;;
    linux) DATA_DIR='~/.local/share/Archmage  (or $XDG_DATA_HOME/Archmage)' ;;
esac
README="$WORK/README-FIRST.txt"
{
    cat "$REPO/release/readme/$OS.txt"
    sed "s|@DATA_DIR@|    $DATA_DIR|" "$REPO/release/readme/common.txt"
    printf '\nVersion: %s\n' "$LABEL"
} > "$README"
HOSTING=""
if [ -f "$REPO/docs/hosting.md" ]; then
    HOSTING="$REPO/docs/hosting.md"
else
    echo "package.sh: warning: docs/hosting.md missing; README-FIRST.txt points at a HOSTING.md that is not there" >&2
fi
if [ "$OS" = windows ]; then
    sed -i 's/$/\r/' "$README" # Notepad-friendly line ends
fi
cp "$README" "$WORK/extra/README.txt"
[ -n "$HOSTING" ] && cp "$HOSTING" "$WORK/extra/HOSTING.md"

step "App image (jpackage)"
case "$OS" in
    windows) ICON=archmage.ico ;;
    macos) ICON=archmage.icns ;;
    linux) ICON=archmage.png ;;
esac
# shellcheck disable=SC2016 # $APPDIR is jpackage's token for the app directory, expanded by the launcher
SPLASH_OPTION='-splash:$APPDIR/splash.png'
JPACKAGE_ARGS=(
    --type app-image
    --name Archmage
    --app-version "$APP_VERSION"
    --vendor Archmage
    --description "Archmage: play Magic with friends in your browser (XMage)"
    --copyright "MIT licensed; based on XMage"
    --input "$(native "$WORK/input")"
    --main-jar archmage-bridge.jar
    --main-class archmage.bridge.launcher.Launcher
    --runtime-image "$(native "$WORK/runtime")"
    --icon "$(native "$REPO/release/icons/$ICON")"
    --dest "$(native "$WORK/image")"
    # The launcher JVM only checks for a running bridge, starts one (its own JVM, with -jar: the jar manifest's
    # Add-Opens apply there) and opens the browser, so it needs no --add-opens; a small, fast-starting JVM.
    --java-options '-Xmx128m'
    --java-options '-XX:+UseSerialGC'
    --java-options '-XX:TieredStopAtLevel=1'
    --java-options "$SPLASH_OPTION"
)
if [ "$OS" = macos ]; then
    JPACKAGE_ARGS+=(--mac-package-identifier org.archmage.app --mac-package-name Archmage)
fi
"$JDK_BIN/jpackage$EXE" "${JPACKAGE_ARGS[@]}"

case "$OS" in
    windows)
        IMAGE="$WORK/image/Archmage"
        APPDIR="$IMAGE/app"
        RUNTIME="$IMAGE/runtime"
        LAUNCHER="$IMAGE/Archmage.exe"
        ;;
    macos)
        IMAGE="$WORK/image/Archmage.app"
        APPDIR="$IMAGE/Contents/app"
        RUNTIME="$IMAGE/Contents/runtime/Contents/Home"
        LAUNCHER="$IMAGE/Contents/MacOS/Archmage"
        ;;
    linux)
        IMAGE="$WORK/image/Archmage"
        APPDIR="$IMAGE/lib/app"
        RUNTIME="$IMAGE/lib/runtime"
        LAUNCHER="$IMAGE/bin/Archmage"
        ;;
esac
[ -x "$LAUNCHER" ] || die "jpackage made no launcher at $LAUNCHER"
[ -f "$APPDIR/archmage-bridge.jar" ] || die "no archmage-bridge.jar in $APPDIR"

# install layout (the bridge's archmage.home): archmage-bridge.jar, server/, scripts/, README.txt, HOSTING.md
cp -R "$WORK/extra/." "$APPDIR/"

# The launcher starts the bridge with the runtime's own java (javaw on Windows): make sure the image kept it.
for tool in java javaw; do
    [ "$tool" = javaw ] && [ "$OS" != windows ] && continue
    if [ ! -f "$RUNTIME/bin/$tool$EXE" ]; then
        echo "package.sh: the app image's runtime has no bin/$tool$EXE; copying it from the jlink output" >&2
        mkdir -p "$RUNTIME/bin"
        cp -p "$WORK/runtime/bin/$tool$EXE" "$RUNTIME/bin/"
    fi
done
"$RUNTIME/bin/java$EXE" --list-modules > "$WORK/modules.txt"
grep -q '^java.desktop@' "$WORK/modules.txt" || die "bundled runtime is missing java.desktop"

# The download's own scripts/ folder (HOSTING.md points users there): this OS's open-ports helper.
top_level_scripts() {
    [ -d "$WORK/extra/scripts" ] || return 0
    mkdir -p "$1/scripts"
    local found=0 script
    for script in "$WORK/extra/scripts/"*"-$OS".*; do
        [ -e "$script" ] || continue
        cp -p "$script" "$1/scripts/"
        found=1
    done
    [ "$found" = 1 ] || cp -p "$WORK/extra/scripts/"* "$1/scripts/"
    if [ "$OS" != windows ]; then
        chmod +x "$1/scripts/"*
    fi
}

step "Archive"
mkdir -p "$WORK/dist"
case "$OS" in
    linux)
        cp "$README" "$IMAGE/README-FIRST.txt"
        [ -n "$HOSTING" ] && cp "$HOSTING" "$IMAGE/HOSTING.md"
        top_level_scripts "$IMAGE"
        ln -s bin/Archmage "$IMAGE/Archmage" # double-click this (or bin/Archmage)
        cp "$REPO/release/linux/Archmage.desktop" "$IMAGE/Archmage.desktop"
        chmod +x "$IMAGE/Archmage.desktop"
        ARCHIVE="$OUT/$NAME.tar.gz"
        tar -C "$WORK/image" -czf "$ARCHIVE" Archmage
        ;;
    windows)
        cp "$README" "$IMAGE/README-FIRST.txt"
        [ -n "$HOSTING" ] && cp "$HOSTING" "$IMAGE/HOSTING.md"
        top_level_scripts "$IMAGE"
        ARCHIVE="$OUT/$NAME.zip"
        rm -f "$ARCHIVE"
        if command -v 7z > /dev/null; then
            (cd "$WORK/image" && 7z a -tzip -mx=7 "$(native "$ARCHIVE")" Archmage > /dev/null)
        else
            (cd "$WORK/image" && "$JDK_BIN/jar$EXE" -c -M -f "$(native "$ARCHIVE")" Archmage)
        fi
        ;;
    macos)
        # the launcher is the JDK's (an x64 JDK on Apple silicon makes an Intel app): make sure it is the one asked for
        WANT=$([ "$ARCH" = x64 ] && echo x86_64 || echo arm64)
        file "$IMAGE/Contents/MacOS/Archmage" | grep -q "$WANT" \
            || die "the launcher is not $WANT: $(file "$IMAGE/Contents/MacOS/Archmage")"
        # ad-hoc signature: unsigned arm64 code does not run at all ("damaged"); users approve it once (README)
        codesign --force --deep --sign - "$IMAGE"
        codesign --verify --deep --strict "$IMAGE"
        STAGE="$WORK/dist/$NAME"
        mkdir -p "$STAGE"
        ditto "$IMAGE" "$STAGE/Archmage.app"
        cp "$README" "$STAGE/README-FIRST.txt"
        [ -n "$HOSTING" ] && cp "$HOSTING" "$STAGE/HOSTING.md"
        top_level_scripts "$STAGE"
        ARCHIVE="$OUT/$NAME.zip"
        rm -f "$ARCHIVE"
        ditto -c -k --keepParent "$STAGE" "$ARCHIVE"
        ;;
esac
(cd "$OUT" && if command -v sha256sum > /dev/null; then sha256sum "$(basename "$ARCHIVE")"; else shasum -a 256 "$(basename "$ARCHIVE")"; fi) \
    > "$ARCHIVE.sha256"

if [ "$SMOKE" = 1 ]; then
    step "Smoke test: the launcher starts the bundled bridge"
    PORT=17480
    SMOKE_DATA="$WORK/smoke-data"
    mkdir -p "$SMOKE_DATA"
    health() { curl -fsS -m 3 "http://127.0.0.1:$PORT/api/health" 2> /dev/null || true; }
    [ -z "$(health)" ] || die "something already answers on port $PORT"
    ARCHMAGE_PORT=$PORT ARCHMAGE_NO_BROWSER=1 ARCHMAGE_DATA_DIR="$(native "$SMOKE_DATA")" \
        "$LAUNCHER" < /dev/null > "$WORK/smoke-launcher.out" 2>&1 &
    LAUNCHER_PID=$!
    ANSWER=""
    for _ in $(seq 1 180); do
        ANSWER=$(health)
        case "$ANSWER" in *'"app":"archmage"'*) break ;; esac
        sleep 1
    done
    show_logs() { tail -n 60 "$WORK/smoke-launcher.out" "$SMOKE_DATA/logs/"*.log 2> /dev/null || true; }
    case "$ANSWER" in *'"appMode":true'*) ;; *) show_logs; die "smoke: no app-mode bridge on port $PORT (got: $ANSWER)" ;; esac
    BRIDGE_PID=$(printf '%s' "$ANSWER" | sed -nE 's/.*"pid":([0-9]+).*/\1/p')
    curl -fsS -m 10 "http://127.0.0.1:$PORT/" | grep -qi '<html' || { show_logs; die "smoke: the UI is not served"; }
    for _ in $(seq 1 60); do [ -d "$SMOKE_DATA/db" ] && break; sleep 1; done
    [ -d "$SMOKE_DATA/db" ] || { show_logs; die "smoke: no card database in the data directory"; }
    if [ "$OS" != windows ]; then
        wait "$LAUNCHER_PID" || { show_logs; die "smoke: the launcher failed"; }
    fi
    echo "bridge pid $BRIDGE_PID answers: $ANSWER"
    if [ "$OS" = windows ]; then
        taskkill /PID "$BRIDGE_PID" /F > /dev/null # MSYS_NO_PATHCONV is set: no //-escaping
    else
        kill "$BRIDGE_PID"
    fi
    # a first start builds the card database; on a slow runner (the Intel Mac) the bridge can still be at it, and
    # finish that before it stops: give it time, then stop it hard (the smoke test is about starting)
    for _ in $(seq 1 90); do [ -z "$(health)" ] && break; sleep 1; done
    if [ -n "$(health)" ]; then
        echo "smoke: the bridge was still busy 90s after being asked to stop; stopping it hard"
        kill -9 "$BRIDGE_PID" 2> /dev/null || true
        for _ in $(seq 1 10); do [ -z "$(health)" ] && break; sleep 1; done
        [ -z "$(health)" ] || die "smoke: the bridge did not stop"
    fi
    wait "$LAUNCHER_PID" 2> /dev/null || true
    echo "smoke test passed"
fi

step "Done"
du -sh "$IMAGE" "$ARCHIVE" 2> /dev/null || true
echo "$ARCHIVE"
