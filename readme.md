# Archmage

A new desktop-class client for [XMage](https://xmage.today/). The XMage rules engine and server are unchanged
(see `UPSTREAM` for the exact commit). The Swing client is replaced by a web UI that talks to XMage servers through
a small local bridge, so Archmage plays on the public servers and on your own.

```text
 browser (ui/)  ──WebSocket JSON──▶  bridge (Java, localhost:17380)  ──XMage protocol──▶  XMage server
```

## Download and play

Get the archive for your system from the [Releases](../../releases) page. Java is included; nothing else to install.

| System | Download | Start |
|---|---|---|
| Windows (x64) | `Archmage-<version>-windows-x64.zip` | Extract, then double-click `Archmage\Archmage.exe` |
| macOS (Apple silicon / Intel) | `Archmage-<version>-macos-arm64.zip` / `-macos-x64.zip` | Extract, then open `Archmage.app` |
| Linux (x64) | `Archmage-<version>-linux-x64.tar.gz` | Extract, then double-click `Archmage/Archmage` |

Archmage opens in your browser at <http://127.0.0.1:17380/>. The builds are not signed with paid certificates, so the
first start needs one extra click: on Windows "More info" then "Run anyway"; on macOS right-click the app and choose
Open (or System Settings, Privacy & Security, Open Anyway). Each archive has a `README-FIRST.txt` with the details.
Use the Host button to play with friends: see `HOSTING.md` in the download.

Your decks, card database and logs are kept in `%LOCALAPPDATA%\Archmage` (Windows),
`~/Library/Application Support/Archmage` (macOS) or `~/.local/share/Archmage` (Linux), so updating is just extracting
the new version. Archmage quits by itself a few minutes after its last browser tab closes, or from Quit.

## Repository layout

| Path | What it is |
|---|---|
| `engine/core` | Rules engine (`mage`) |
| `engine/common` | Client/server shared code: session API, views, card repository (`mage-common`) |
| `engine/sets` | Card implementations and set definitions (`mage-sets`) |
| `engine/server` | Game server (`mage-server`) |
| `engine/server-plugins/*` | Game types, AI and human players, tournaments, deck validators |
| `engine/server-console` | Server admin console |
| `engine/tests` | Engine test suite |
| `engine/verify` | Card data checker against MTGJSON (dev only; downloads data) |
| `engine/reports` | JaCoCo coverage aggregation |
| `engine/maven-repo` | Jars missing from public Maven repositories |
| `bridge/` | Local bridge: wraps the XMage session API and serves the UI, card catalog and image proxy |
| `ui/` | React + TypeScript web UI (Vite, Tailwind) |
| `assets/sample-decks` | Sample decks shipped with XMage |
| `tools/` | Dev scripts: UI type generator, DB cleanup; `tools/cards` holds the card-authoring scripts |
| `docs/design` | UI design brief and research |
| `docs/spec` | Behavior contracts the UI must match (ported from the old client) |

Maven artifact ids, Java packages and jar names are the upstream ones, so server configs and plugins work unchanged.

## Prerequisites

- JDK 17 or newer with `javac` (CI uses Temurin 21). The engine compiles to Java 8 bytecode; the bridge needs 17.
- Maven 3.9+
- Node.js 24 and npm (for `ui/`)
- Python 3 (type generator and card tools); Perl for the older card scripts

Give Maven enough memory for `engine/sets` (about 33k classes), for example `export MAVEN_OPTS=-Xmx4g`.

## Build and run

```sh
make build        # mvn install -DskipTests: engine, bridge, verify
make ui           # npm ci && npm run build in ui/ (the bridge jar bundles ui/dist when present)
make bridge       # rebuild bridge/target/archmage-bridge.jar
make run          # start the bridge in ./bridge-data, then open http://127.0.0.1:17380
```

The bridge stores its card database (`db/`), image cache (`images/`) and decks (`decks/`) in its working directory.
Start it with the `--add-opens` flags listed in its manifest if you run it from an IDE.

For UI work, run the bridge and then `make ui-dev` (Vite on <http://localhost:5173>, proxied to the bridge).
After changing engine view classes, run `make ui-types` to regenerate `ui/src/bridge/generated.ts`.

To host a local XMage server, package it with `make package` and unzip `deploy/mage-server.zip`.

`make release` builds the download for the current OS into `deploy/` (`release/package.sh`: jlink runtime, jpackage
launcher, bridge and server). The Release workflow builds all of them on a `v*` tag and attaches them to the
GitHub Release.

## Tests and checks

```sh
make test-engine        # engine suite: core, common, server, tests
make test               # every Maven test, including engine/verify
make lint               # UI lint and format checks (oxlint, prettier)
cd ui && npm run typecheck
```

CI runs the Maven build and tests, the UI checks, and [MegaLinter](https://megalinter.io/) (`.mega-linter.yml`)
on Archmage's own code. The vendored engine keeps its upstream formatting.

## License

MIT, see `LICENSE.txt`. XMage is developed by the [XMage team](https://github.com/magefree/mage).
