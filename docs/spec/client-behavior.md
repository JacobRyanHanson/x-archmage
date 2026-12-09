# XMage client behavior spec (everything except the in-game screen)

> **Paths.** Source references use upstream XMage's layout at the commit in `UPSTREAM`. In this repo the engine modules live under `engine/`: `Mage/` → `engine/core/`, `Mage.Common/` → `engine/common/`, `Mage.Server/` → `engine/server/`, `Mage.Server.Plugins/Mage.X.Y/` → `engine/server-plugins/x-y/` (kebab-case), `Mage.Sets/` → `engine/sets/`, `Mage.Tests/` → `engine/tests/`, `Utils/` → `tools/cards/`. `Mage.Client/` was removed; read it in upstream.

Status: reference contract for the web UI that replaces `Mage.Client` (Swing). The web UI calls `mage.remote.SessionImpl` methods 1:1 through the bridge and receives each `ClientCallback` as JSON. "Identical behavior" means: the same server calls, in the same order, with the same arguments and defaults, and the same reaction to every callback.

The in-game screen (`GamePanel`, `PlayAreaPanel`, the `GAME_*` and `REPLAY_*` callbacks) is out of scope. It is covered by a separate spec.

## 0. Conventions and reading guide

- **Client paths** (old Swing client, read-only copy) are relative to `Mage.Client/src/main/java/`. Sections 5, 10 and 11 prefix them with `C:`.
- **Engine and server paths** use upstream's layout (`Mage/`, `Mage.Common/`, `Mage.Server/`, ...; see the path note above). Sections 5, 10 and 11 prefix them with `E:`, `R:` or `S:`; each of those sections defines its prefixes at its top.
- `file:N` or `file:N-M` gives line numbers in the current sources.
- **Preferences** means the Java `Preferences.userNodeForPackage(MageFrame.class)` node, i.e. `/mage/client` (`mage/client/MageFrame.java:151-156`). Most reads go through a write-through cache, `PreferencesDialog.getCachedValue(key, default)` (`mage/client/dialog/PreferencesDialog.java:3826-3849`). A web UI should keep an equivalent per-user key/value store with the **same keys and defaults**, because several defaults are behavior, not cosmetics.
- **"Bridge call"** means a `SessionImpl` method. When the old client went through `SessionHandler` (`mage/client/SessionHandler.java`), that wrapper is noted only if it adds behavior, for example swallowing exceptions or auto-saving.
- **Server-side text.** Where the server produces user-visible text, the text is quoted so the UI does not duplicate or override it.

---

## 1. Connect, login, register, reset password

### 1.1 Startup sequence (before any connection)

Source: `mage/client/MageFrame.java:204-399` (constructor) and `:1527-1645` (`main`).

1. `main` handles client-only flags: `-lite`, `-gray`, `-skipDoneSymbols`, `-debug`, and the system properties `xmage.fullScreen` and `xmage.guiModalMode`. On first run (`settingsVersion == 0`) it picks a GUI-size preset and then saves `settingsVersion=1` (`:1587-1607`).
2. Card DB: `RepositoryUtil.bootstrapLocalDb()`, then `CardScanner.scan()` if the DB is empty (`:245-251`). See section 11.
3. Broken local image files are checked, then `ConstructedFormats.ensureLists()` builds the format/set lists, mana symbols are loaded, and plugins are loaded (`:253-266`).
4. `SessionHandler.startSession(this)` creates **one** `SessionImpl(MageFrame)` for the whole app lifetime (`:296`; `SessionHandler.java:44-47`). It sets `session.setJsonLogActive(pref gameLogJsonAutoSave, default "true")`.
5. `callbackClient = new CallbackClientImpl(this)` is created (`:297`).
6. **Ping timer:** `PING_SENDER_EXECUTOR.scheduleAtFixedRate(SessionHandler::ping, 20, 20, SECONDS)` (`:138-143, :313`; `TablesPanel.PING_SERVER_SECS = 20` at `mage/client/table/TablesPanel.java:70`). It runs for the whole app lifetime. See 1.7.
7. The lobby pane (`TablesPane`) is created hidden (`:316-318`).
8. After the window is shown (`:382-391`):
   - If pref `autoConnect` is `"true"` (default `"false"`), call `startAutoConnect()` (1.5).
   - Otherwise open `ConnectDialog`.
9. The "What's new" check loads `https://jaydi85.github.io/xmage-web-news/news_version.html` and auto-shows `news.html` when the version number increases. It uses prefs `newsPageLastVersion` and `newsPageCookiesV2` (`mage/client/dialog/WhatsNewDialog.java:39-40, 97-101`). This is cosmetic.

### 1.2 Connect dialog (`mage/client/dialog/ConnectDialog.java`)

**Fields on open** (`showDialog`, `:65-95`):

| Field | Source | Default |
|---|---|---|
| Server name | pref `serverAddress` | `"localhost"` (`ClientDefaultSettings.serverName`, `mage/client/util/ClientDefaultSettings.java:22`) |
| Port | pref `serverPort` (int) | `17171` (`ClientDefaultSettings.port`) |
| Username | pref `<serverAddress>/userName`; falls back to the legacy un-prefixed `userName` (`mage/client/preference/MagePreferences.java:62-71`) | `""` |
| Password | pref `<serverAddress>/password`, stored in **plain text** (`MagePreferences.java:94-100`) | `""` |
| "Automatically connect to this server next time" | pref `autoConnect` | `false` |
| User's flag | pref `connectFlag`: a country code matching the flag image name, for example `world`, `us`, `de` | `"world"` |

Label under the password field: "(use empty password for servers without registration)".

**Quick server buttons** (`:771-793`, enabled state from `initComponents` `:304-370`):

| Button | Host | Port | Enabled? | Password field |
|---|---|---|---|---|
| `X` (xmage.de) | `xmage.de` | 17171 | **disabled** | loaded from prefs |
| `EU` | `eu.xmage.today` | 17171 | **disabled** | cleared |
| `US` | `us.xmage.today` | 17171 | **disabled** | cleared |
| `BETA` | `beta.xmage.today` | 17171 | enabled | cleared |
| `LOCAL, AI` | `localhost` | 17171 | enabled | cleared |
| `Other...` | none: the server list is empty, so it shows "Couldn't find any server." (`:133-163`) | | **disabled** | |
| "Check online status" | opens `http://xmage.today/servers/` | | **disabled** | |

`setServerSettings(address, port, needRegistration)` always reloads the username from `<address>/userName` (`:122-131`).

**Other controls:**

- The port field accepts only digits (`keyTyped`, `:686-691`).
- Pressing Enter in any of the four text fields triggers Connect (`:49-52`).
- Esc or Cancel calls `onCancel` (`:97-108`), which saves `autoConnect` and `connectFlag`. If a connect task is running, it cancels it (and so cancels the remote task). Otherwise it hides the dialog.
- "Proxy Settings..." opens Preferences on the connection tab. Proxy support is disabled, see 1.3.
- "Register new user..." opens 1.8. "Forgot password..." opens 1.9.

**Connect button** (`btnConnectActionPerformed`, `:567-614`), in order:

1. **Validation** shows `JOptionPane` messages:
   - empty server: "Please provide a server address";
   - empty port: "Please provide a port number";
   - empty username: "Please provide a user name";
   - port outside 1..65535: "Invalid port number", and the port is reset to the saved/default value.
   - The password is **not** required, because auth may be disabled on the server.
2. Build a `Connection` (`mage.remote.Connection`):
   - `host = server.trim()`, `port = int(port.trim())`;
   - `username = username.trim()`, `password = password.trim()`;
   - `userIdStr = System.getProperty("user.name") + ":" + System.getProperty("os.name") + ":" + MagePreferences.getUserNames() + ":" + allMACs`.
     - `getUserNames()` concatenates `","+value` for every pref key ending in `userName` or containing `DeckPath` (`MagePreferences.java:73-88`).
     - `allMACs` is `XX-XX-..;` for every network interface (`Connection.getMAC()`, `Mage.Common/src/main/java/mage/remote/Connection.java:236-252`).
   - Save pref `connectFlag`.
   - `PreferencesDialog.setProxyInformation(connection)`, see 1.3.
   - `connection.setUserData(PreferencesDialog.getUserData())`, see 1.4 (`MageFrame.setUserPrefsToConnection`, `MageFrame.java:984-986`).
3. Start `ConnectTask` (`:622-676`):
   - Set the status to "Connecting..." and disable Connect/Register/Forgot.
   - `MageFrame.connect(connection)` → `SessionHandler.connect(connection)` (1.6), then refresh the window title.
   - **Success:** status "Connected", then `doAfterConnected()` (`:678-684`):
     - `saveSettings()` saves `serverAddress`, `serverPort`, `<server>/userName`, `<server>/password` and `autoConnect`, then `MagePreferences.saveLastServer()` (`:110-120`);
     - hide the dialog;
     - `MageFrame.prepareAndShowServerLobby()` (section 2).
   - **Failure:** status `"Could not connect: " + SessionHandler.getLastConnectError()`, then `MageFrame.stopConnecting()` (`connectAbort`) and re-enable the buttons.
   - **Cancel:** status "Connect was canceled".

**Settings are saved only after a successful connect.** A failed attempt does not persist the typed server, user or password, except the flag.

### 1.3 `Connection` fields actually set

Source: `Mage.Common/src/main/java/mage/remote/Connection.java`.

| Field | Login (ConnectDialog / auto) | Register | Send auth token | Reset password |
|---|---|---|---|---|
| `host`, `port` | yes | yes | yes | yes |
| `username` | yes | yes | – | – |
| `password` | yes | yes (typed, but the **server ignores it**, see 1.8) | – | new password |
| `email` | – (null) | yes | yes | yes |
| `authToken` | – | – | – | yes |
| `adminPassword` | **null**, which selects `connectUser` rather than `connectAdmin` (`SessionImpl.java:267-272`) | – | – | – |
| `proxyType` | always `NONE`, see below | `NONE` | `NONE` | `NONE` |
| `proxyHost/Port/Username/Password` | not set | – | – | – |
| `userIdStr` | yes (1.2) | **not set** | not set | not set |
| `userData` | `PreferencesDialog.getUserData()` | **not set** | not set | not set |
| `clientCardDatabaseVersion` | **never set (0)**. It has no getter and nothing reads it (section 11) | – | – | – |
| `socketWriteTimeout` | 10000 ms (constructor default, `Connection.java:51-54`) | same | same | same |

**Proxy:** `PreferencesDialog.NETWORK_ENABLE_PROXY_SUPPORT = false` (`PreferencesDialog.java:54`). Because of this, `setProxyInformation` always sets `ProxyType.NONE` (`:3356-3387`) and auto-connect does the same (`MageFrame.java:960-968`). The proxy prefs (`proxyType` default `"None"`, `proxyAddress`, `proxyPort`, `proxyUsername`, `proxyRemember`, `proxyPassword`) are dead. The web UI must not send a proxy.

### 1.4 `UserData` sent at login

`PreferencesDialog.getUserData()` (`PreferencesDialog.java:4018-4040`) builds `new UserData(...)`. The constructor is at `Mage/src/main/java/mage/players/net/UserData.java:44-79`. The server then:

- stores it via `connectSetUserData(sessionId, userData, clientVersion.toString(), userIdStr)` right after a successful `connectUser`, unless the username is `Admin` (`SessionImpl.java:286-288`);
- updates it later via `updatePreferencesForServer` (section 9).

| # | `UserData` field | Source pref key | Effective default on a fresh install | Notes |
|---|---|---|---|---|
| 1 | `groupId` | constant `UserGroup.PLAYER` (1) | 1 | `Mage/src/main/java/mage/players/net/UserGroup.java:9` |
| 2 | `avatarId` | `selectedId` | 10 | Clamped to 10..32, otherwise 10 (`PreferencesDialog.java:3631-3642`; `Mage.Common/.../mage/constants/Constants.java:42-44`). The server also clamps, and maps id 11 to special per-name avatars (`Mage.Server/src/main/java/mage/server/Session.java:423-464`). |
| 3 | `allowRequestShowHandCards` | `gameAllowRequestShowHandCards` | true | |
| 4 | `confirmEmptyManaPool` | `gameConfirmEmptyManaPool` | true | |
| 5 | `userSkipPrioritySteps` | see the table below | see the table below | Built by `getUserSkipPrioritySteps()` (`:3644-3673`). If the Preferences dialog is not visible, it first calls `loadPhases(prefs)`. |
| 6 | `flagName` | `connectFlag` (read directly, not through the cache) | `"world"` | |
| 7 | `askMoveToGraveOrder` | `gameAskMoveToGraveORder` (sic) | **false** | The cache default is "false". The Preferences checkbox shows `true` when unset (`:3454`), but that load does not write the cache. |
| 8 | `manaPoolAutomatic` | `gameManaAutopayment` | true | |
| 9 | `manaPoolAutomaticRestricted` | `gameManaAutopaymentOnlyOne` | true | |
| 10 | `passPriorityCast` | `passPriorityCast` | **false** (see note) | |
| 11 | `passPriorityActivation` | `passPriorityActivation` | **false** (see note) | |
| 12 | `autoOrderTrigger` | `autoOrderTrigger` | true | |
| 13 | `autoTargetLevel` | `autoTargetLevel` (int: 0 disable, 1 non-feel-bad, 2 all; `mage/client/constants/Constants.java:93-95`) | 1 | |
| 14 | `useSameSettingsForReplacementEffects` | `useSameSettingsForSameReplacementEffects` | true | |
| 15 | `useFirstManaAbility` | `useFirstManaAbility` | false | Only set from the in-game menu (`mage/client/game/PlayAreaPanel.java:273`). |
| 16 | `userIdStr` | `System.getProperty("user.name")` | OS user | Different from `Connection.userIdStr`. |

**Note on 10/11.** `getUserData()` reads them with cache default `"true"`. But Java evaluates constructor arguments left to right, so `getUserSkipPrioritySteps()` (argument 5) runs first. It calls `loadPhases`, whose 5-argument `load(...)` writes the cache with `prefs.get(key, "false")` (`:3494-3495, 3722-3726`). On a fresh install the values actually sent are therefore `passPriorityCast=false` and `passPriorityActivation=false`. The same mechanism decides all values in the next table.

**`UserSkipPrioritySteps`** (`loadPhases`, `:3472-3497`). The checkboxes are stored as `"on"`/`"off"`; the stop options as `"true"`/`"false"`.

| Field | Pref key | Default |
|---|---|---|
| yourTurn.upkeep / draw / main1 / beforeCombat / endOfCombat / main2 / endOfTurn | `upkeepYou`, `drawYou`, `mainYou`, `beforeCombatYou`, `endOfCombatYou`, `main2You`, `endOfTurnYou` | all `on` (true) |
| opponentTurn.(same 7) | `upkeepOthers`, `drawOthers`, `mainOthers`, `beforeCombatOthers`, `endOfCombatOthers`, `main2Others`, `endOfTurnOthers` | all `on` (true) |
| stopOnDeclareAttackers | `stopDeclareAttacksStep` | true |
| stopOnDeclareBlockersWithAnyPermanents | `stopDeclareBlockersStepWithAny` | true |
| stopOnDeclareBlockersWithZeroPermanents | `stopDeclareBlockersStepWithZero` | false |
| stopOnAllMainPhases | `stopOnAllMainPhases` | false |
| stopOnAllEndPhases | `stopOnAllEndPhases` | false |
| stopOnStackNewObjects | `stopOnNewStackObjects` | false |

The engine's own defaults differ (`Mage/src/main/java/mage/players/net/UserSkipPrioritySteps.java:13-18`, for example stopOnAllMainPhases=true). The client **always** sends its own values, so the client defaults above are the ones that apply.

### 1.5 Auto-connect and reconnect (`MageFrame.startAutoConnect` / `performConnect`)

- `startAutoConnect()` (`MageFrame.java:915-932`) sets the toolbar button text to `"AUTO-CONNECT to " + lastServerAddress`, then runs `performConnect(false)`. On failure the text goes back to `"CONNECT TO SERVER"`.
- `performConnect(reconnect)` (`:934-982`):
  - If `currentConnection == null || !reconnect`, build a **new** `Connection` from the "last server" values: `MagePreferences.getLastServerAddress/Port/User/Password` (`MagePreferences.java:162-183`). These are the values cached by `saveLastServer()` at the last successful dialog connect, otherwise the prefs. `userIdStr` is set as in 1.2, proxy is NONE, and `UserData` is fresh.
  - On reconnect with an existing `currentConnection`, that **same object** is reused, including its UserData from back then.
  - **Caveat:** a connect through `ConnectDialog` never sets `currentConnection`. So after a dialog login, the first reconnect builds a fresh connection from the last-server prefs.
  - On success: `prepareAndShowServerLobby()`. On failure: message dialog `"Unable connect to server: " + lastConnectError`.
- Reconnect is triggered only by the user. When the connection is lost, the client asks "Connection lost" / `"The connection to server was lost. Reconnect to <lastServerAddress>?"` with buttons [No] [Yes → `CLIENT_RECONNECT`]. Yes calls `performConnect(true)` (`MageFrame.java:1768-1774, 1854-1856`). There is no automatic retry loop.

### 1.6 `SessionHandler.connect` (session restore) and what `connectStart` does

`SessionHandler.connect(connection)` (`SessionHandler.java:65-85`):

1. `restoreSessionId = MagePreferences.findRestoreSession(host, username)`. The pref node is `restoreSessionsListString/<host>`, key `<username>` (`MagePreferences.java:149-160`). If it is non-empty, call `session.setRestoreSessionId(restoreSessionId)`.
2. Call `session.connectStart(connection)`.
3. **Success:** `saveRestoreSession(host, username, session.getSessionId())`. This also writes `lastUpdated`.
4. **Failure:** `lastConnectError = session.getLastError()`, then `disconnect(false, true)`. With keep=true, the stored restore id is **not** cleared.

`SessionImpl.connectStart` (`Mage.Common/src/main/java/mage/remote/SessionImpl.java:259-299`). The bridge does this; it is listed so the UI knows the failure modes.

1. `doRemoteConnection`:
   - If already connected, first `connectStop(true,false)`.
   - Open the transport and callback channel. The client-side validator pings every 4 s with a 3 s timeout.
   - Get `sessionId`.
   - Call `client.onNewConnection()`, which **resets the callback message-ordering state** (12.1).
2. Call `server.connectUser(username, password, sessionId, restoreSessionId, clientVersion, userIdStr)`.
   - The server rejects a version mismatch with `MageVersionException` (`Mage.Server/src/main/java/mage/server/MageServerImpl.java:157-174`).
   - Login errors come back as a **SHOW_USERMESSAGE callback** with title "Error while connecting to server" (`Mage.Server/.../Session.java:657-669`). On failure the client therefore sleeps 3 s (`mustWaitServerMessageOnFail`) so that the message can arrive before the socket closes (`SessionImpl.java:146-155`).
   - Server messages include:
     - "Wrong username or password. You must register your account first."
     - "Your profile has been deactivated by admin."
     - "User X already connected or your IP address changed - try another user"
3. `serverState = server.getServerState()`. If it is null, or `clientVersion.compareTo(serverState.version) != 0`, throw `MageVersionException`. This shows `"Remote task error: " + ex` and disconnects (`:276-284, 193-198`).
   - The version check compares major, minor and release, plus `releaseInfo`, which must be equal (`Mage.Common/src/main/java/mage/utils/MageVersion.java:18-27, 72-89`; currently 1.4.63 "V2").
   - **The bridge must report the exact client `MageVersion` the server expects.**
4. Unless the username is `"Admin"`: `server.connectSetUserData(sessionId, userData, clientVersion.toString(), userIdStr)`.
5. `client.connected(username@host:port)` sets the toolbar button text to `"<user>@<host>:<port> "` (`MageFrame.java:1744-1749`).

**Server-side session restore semantics** (`Mage.Server/src/main/java/mage/server/Session.java:283-412`). If a user with the same name is already online, the server takes over that user instance (keeping its tables) when any of these hold:

- auth is enabled (same user); or
- anonymous mode and the same host; or
- `restoreSessionId` equals that user's stored restore id.

Otherwise it rejects with "User X already connected or your IP address changed - try another user". After a takeover the server re-sends active state (`User.onReconnect`, `Mage.Server/src/main/java/mage/server/User.java:427-490`):

- `JOINED_TABLE` for **every** table in the user's table map, even started ones; the waiting dialog closes itself for non-waiting states (section 4);
- `START_TOURNAMENT`, `START_GAME` and `START_DRAFT` for active ones, plus the booster;
- `CONSTRUCT` with time 0;
- `SIDEBOARD` with the remaining time.

The server auto-joins the lobby chat at login, but the client also calls `joinChat` for it (2.2).

**Errors from the remote task** are all shown through `client.showMessage("Remote task error: ...")` (`SessionImpl.java:130-138`). Special texts:

- "Probably the server version is not compatible with the client or connection blocked by ISP/VPN."
- "Maybe the server version is not compatible."

`CannotConnectException` shows `"Unable connect to server. " + reason`, where reason is one of (`:486-533`):

- "Server is likely offline."
- "Check your internet connection."
- "Server is not responding."
- "Wrong java version..."
- "Wrong client-server protocol..."

### 1.7 Ping, disconnect detection, `disconnected()` handling

**Ping.** Every 20 s the client calls `session.ping()` (`SessionImpl.java:1744-1781`):

- It is a no-op unless connected with a `sessionId` and `serverState`.
- It calls `server.ping(sessionId, lastPingInfo)`. `lastPingInfo` looks like `"12ms (avg: 15ms)"`: the last value and the average of the last 10 pings. The server shows it in the lobby users "Ping" column (`MageServerImpl.java:438-440`).
- If ping returns false or throws: show the error, then `connectStop(true, true)`.

The server expires users who don't ping. Per the comment, `PING_SERVER_SECS` must stay below the server's `USER_CONNECTION_TIMEOUTS_CHECK_SECS` (`TablesPanel.java:69-70`).

**`connectStop(askForReconnect, keepMySessionActive)`** (`SessionImpl.java:540-582`):

- If keep=true, set the callback client's session id to the magic string `"keep_my_old_session"` before disconnecting. The server then does not treat this as a user disconnect, and the user's tables/games stay alive until the server timeout.
- If `askForReconnect`, show the error `"Network error. Can't connect to <host>"`.
- Always call `client.disconnected(askForReconnect, keep)`.

**Lost connection** (jboss `ConnectionListener`) → `connectReconnect` → `client.disconnected(true, true)` (`:585-588, 656-664`).

**`MageFrame.disconnected(askToReconnect, keep)`** (`MageFrame.java:1751-1783`), on the UI thread:

1. `SessionHandler.disconnect(false, keep)`. If `keep == false`, this clears the stored restore session for `(serverHost, userName)` (`SessionHandler.java:95-105`).
2. Toolbar text becomes `"CONNECT TO SERVER"`.
3. `hideGames()` (`:1352-1379`) closes every game pane, draft pane and tournament pane, and every deck editor in mode LIMITED_BUILDING, SIDEBOARDING, LIMITED_SIDEBOARD_BUILDING or VIEW_LIMITED_DECK. The offline FREE_BUILDING editor stays open.
4. `hideServerLobby()` (2.6) closes all table-waiting dialogs, stops lobby polling and leaves the lobby chat.
5. If `askToReconnect`, show the "Connection lost" dialog (1.5).

**User-initiated disconnect/exit** (`tryDisconnectOrExit`, `MageFrame.java:1298-1325`):

- **Connected:** title `"Confirm disconnect"` (or `"Confirm exit"`), text `"You are connected and has N active table(s). You can quit from all your tables (concede) or ask server to wait a few minutes for reconnect. What to do?"`. N counts visible panes with `isActiveTable()`. Buttons:
  - [Cancel]
  - [Wait for me → `CLIENT_DISCONNECT_KEEP_GAMES` / `CLIENT_EXIT_KEEP_GAMES`]
  - [`"Quit"` + `" from N table(s)"` if N > 0 → `CLIENT_DISCONNECT_FULL` / `CLIENT_EXIT_FULL`]
  - Window width ratio 1.3.
- **Not connected:** "Are you sure you want to disconnect/exit?" with [Cancel] [Yes → `*_FULL`].
- Handlers (`:1808-1885`):
  - `CLIENT_DISCONNECT_FULL` → `disconnect(false, false)`, clear the lobby chat, then message "You have disconnected".
  - `CLIENT_DISCONNECT_KEEP_GAMES` → `disconnect(false, true)` → "You have disconnected and have few minutes to reconnect".
  - `CLIENT_EXIT_*` → the same disconnect, then close the card DB and exit.

### 1.8 Register (`mage/client/dialog/RegisterUserDialog.java`)

- **Opening:** Server and Port are pre-filled from the connect dialog's **current text**. Fields: User name, Password, Password (confirmation), Email ("used for password reset and sending initial password").
- **Register** (`:187-201`):
  - If the passwords differ, show the error "Passwords don't match.".
  - Otherwise build a `Connection`: host, port, username, password, email, proxy NONE.
  - Then call `SessionHandler.register(connection)` → `session.sendAuthRegister(connection)`. This does `doRemoteConnection` and then `server.authRegister(sessionId, username, password, email)`, and **always closes the connection afterwards** (`SessionImpl.java:220-230`).
- **Server behavior** (`Mage.Server/.../Session.java:130-189`):
  - If auth is disabled → error `REGISTRATION_DISABLED_MESSAGE`.
  - The name and email are validated.
  - **The typed password is discarded**: the server generates a random 10-character password and emails it.
  - Results arrive as SHOW_USERMESSAGE: "Information about connecting to the server" or "Error while connecting to server". In test mode, when mail fails, the generated password is included in the info message.
- **Client on success** (`:218-247`):
  - saves `serverAddress`, `serverPort`, `<host>/userName`, `<host>/password` (the typed password, which is wrong; see Gotchas) and `<host>/email`;
  - shows "Registration succeeded";
  - hides the dialog.
- **Client on failure:** status "Could not register". On cancel: "Registration was canceled (but an account might have been actually created)".
- `MageFrame.stopConnecting()` is called in `finally`.

### 1.9 Reset password (`mage/client/dialog/ResetPasswordDialog.java`)

- **Opening:** Server and Port come from the connect dialog. Email comes from pref `<server>/email` (`:31-40`).
- **Step 1, "Get auth token"** (`:247-261`):
  - Requires an email ("Please enter an email address.").
  - Builds a Connection with host, port and email, then calls `session.sendAuthSendTokenToEmail` → `server.authSendTokenToEmail(sessionId, email)`.
  - On success: saves `<host>/email` and shows "Auth token is emailed. Please check your inbox."
  - On failure: "There was an issue while requesting an auth token."
- **Step 2, "Submit new password"** (`:263-291`):
  - Requires an email, an auth token ("Please enter an auth token.") and a non-empty new password ("Please enter a new password."). Passwords must match.
  - Connection: host, port, email, authToken, password.
  - Calls `session.sendAuthResetPassword` → `server.authResetPassword(sessionId, email, authToken, password)`.
  - On success: saves `<host>/password`, shows "Password is reset successfully.", hides the dialog.
- Both steps open a temporary connection and close it afterwards. Server errors arrive as SHOW_USERMESSAGE, for example "Invalid auth token", "User with that email doesn't exists", "No user was found with the email address X" (`MageServerImpl.java:95-144`).

### 1.10 Other toolbar items (not in-game)

- **Feedback** (`mage/client/dialog/FeedbackDialog.java:198-226`). Only when connected; otherwise show "You may send us feedback only when connected to server." (`MageFrame.java:1239-1245`).
  - Type is one of `""`, `bug`, `feature`, `thank`, `question`, mapped from the combo text.
  - Title is required, max 100 characters. Message is required, max 300. Email is trimmed to 100.
  - Calls `session.sendFeedback(title, type, message, email)` → `server.serverAddFeedbackMessage`.
  - Result: "Feedback was sent. Thank you!" or "Couldn't sent feedback.".
- **About**: shows the client `MageVersion`. It opens only once (`MageFrame.java:1218-1229`).
- **Download** menu: "symbols" or "images" (section 10). Also `downloadAdditionalResources()` asks "Download additional resources" with [No] [Yes → `CLIENT_DOWNLOAD_SYMBOLS`] (`:1247-1252`).

---

## 2. Lobby (server tables room)

### 2.1 Showing the lobby

`MageFrame.prepareAndShowServerLobby()` (`MageFrame.java:1338-1350`) → `TablesPane.showTables()` (`mage/client/table/TablesPane.java`):

1. `roomId = session.getMainRoomId()` (`server.serverGetMainRoomId()`). If it is null, nothing happens.
2. Pane title "Server's lobby". Then `TablesPanel.showTables(roomId)` (`TablesPanel.java:761-797`):
   1. Quick-start buttons "2 player", "4 player" and "MCTS" are visible **only if** `session.isTestMode()` (2.7).
   2. `chatId = session.getRoomChatId(roomId)` (`chatFindByRoom`).
   3. Create the New Table, New Tournament and Join dialogs once.
   4. If `chatId != null`: `chat.connect(chatId)` (`joinChat`, 8.1), then `startUpdateTasks(true)`, then show. Otherwise `hideTables()`.
   5. `reloadServerMessages()` (2.4).
3. The lobby is activated, but if another pane (game, draft, ...) was on top it is re-activated afterwards (`MageFrame.java:1342-1348`).

### 2.2 Polling (only while the lobby pane is the active pane)

`startUpdateTasks(refreshImmediately)` (`TablesPanel.java:720-747`) runs three loops. Each loop does one call, publishes, then sleeps `randomizeTimout(base) = base + random[0, 0.8*base)` seconds (`:265-269`).

| Task | Call | Base interval | Actual interval | Start condition |
|---|---|---|---|---|
| `UpdateTablesTask` (`:1845-1896`) | `session.getTables(roomId)` (`roomGetAllTables`) | 5 s (`REFRESH_ACTIVE_TABLES_SECS`) | 5–9 s | always |
| `UpdateMatchesTask` (`:1937-1973`) | `session.getFinishedMatches(roomId)` | 30 s | 30–53 s | only if the "Finished" toggle is selected; otherwise the task is cancelled |
| `UpdatePlayersTask` (`:1898-1935`) | `session.getRoomUsers(roomId)` | 10 s | 10–17 s | always |

- **Server messages** are reloaded inside `UpdateTablesTask.process()` on the first publish and then whenever `++count > 60`, i.e. about every 61 table refreshes, roughly every 5–9 minutes (`:1873-1885`).
- `SessionHandler` turns `MageRemoteException` into an empty list (`SessionHandler.java:331-364`).
- **Lifecycle:**
  - `TablesPane.activated()` → `startUpdateTasks(false)`, which starts only tasks that are not running.
  - `TablesPane.deactivated()` → `stopTasks()`, which cancels all three (`TablesPane.java` activated/deactivated).
  - When the user switches to a game, draft or deck editor pane, **all lobby polling stops**. It also stops on `hideTables()`.
- Toggling "Finished" calls `startUpdateTasks(true)`, which restarts all three tasks immediately (`:1758-1765`).

**In Archmage the bridge runs these loops, not the UI** (`bridge/src/main/java/archmage/bridge/Feeds.java`), with the same calls, cadence and randomization; each delay starts when the previous call has finished. The UI only says what it shows:

- `feeds.watch(topic)` and `feeds.unwatch(topic)` RPCs, counted per socket. A topic's query runs while at least one socket watches it, and all of a socket's watches end with the socket (the UI re-sends them when it reconnects).
- The bridge pushes `{"event": "feed", "payload": {"topic": ..., "data": ...}}` only when the data changed. A new watcher gets the latest data at once. A failed call keeps the last data.
- Lobby topics: `tables:<roomId>`, `users:<roomId>` and, while "Finished" is on, `finished:<roomId>`. The server messages are read with the tables (first run, then every 61st) and pushed to the `tables:` watchers as topic `serverMessages:<roomId>`.
- The lobby watches them from the moment its chat is joined until it leaves the screen. Toggling "Finished" calls `feeds.refresh(topic)` for each topic, which runs the query at once and restarts its cadence from there.

### 2.3 Tables list (active tables)

Model: `mage/client/table/TablesTableModel.java`. Data: `TableView` from the server.

| # | Header | Value | Notes |
|---|---|---|---|
| 0 | M/T | icon: tourney if `isTournament()`, else match | |
| 1 | Deck Type | `getDeckType()` | |
| 2 | Name | `getTableName()` | |
| 3 | Seats | `getSeatsInfo()` (`"occupied/total"`) | Light green (`#9CF092`) if occupied != total |
| 4 | Owner / Players | `getControllerName()` (owner first, then the others joined with `", "`) | |
| 5 | Game Type | `getGameType()` | For tournaments this is the tournament type name |
| 6 | Info | `getAdditionalInfoShort()`; tooltip `getAdditionalInfoFull()` | |
| 7 | Status | `getTableStateText()` | |
| 8 | Password | `"YES"` if `isPassworded()`, else `""` | |
| 9 | Created / Started | `getCreateTime()` | Rendered as "time ago" |
| 10 | Skill Level | `*`, `**`, `***` for Beginner, Casual, Serious | Rendered as yellow stars |
| 11 | Rated | `"YES"` / `""` | |
| 12 | Quit % | `getQuitRatio()` | |
| 13 | Min Rating | `getMinimumRating()` | |
| 14 | Action | button text, see below | |

Hidden model columns: 15 = `isTournament`, 16 = first game id or null, 17 = tableId (`:183-192`). Column tooltips are defined at `TablesPanel.java:80-138`.

**Action column logic** (`TablesTableModel.java:151-181`):

- `WAITING`: `""` if owner == my username, else **"Join"**.
- `CONSTRUCTING` / `DRAFTING`: **"Show"** for tournaments. For a non-tournament it falls through to DUELING.
- `DUELING`:
  - tournament → **"Show"**;
  - else `""` if owner == me;
  - else **"Watch"** if `getSpectatorsAllowed()`, else `""`.
- Any other state: `""`. "Remove" and "Replay" are never produced, so those handlers are dead code.

**Sorting:**

- Default sort: Seats ascending (free seats first, by a custom comparator), then Created descending.
- Clicking Seats or Created toggles between that 2-key sort and no sort (`TablesPanel.java:302-358`).
- Column widths and order are persisted: prefs `tablePanelColumnWidth` / `tablePanelColumnSort`, defaults `{35,150,100,50,120,180,80,120,80,60,40,40,60}`.

**Selection:** the selection is preserved across refreshes by the row id `tableId;firstGameId` (`:537-571`). A double click on a row triggers its action (`:573-586`).

### 2.4 Server messages bar

- `reloadServerMessages()` (`TablesPanel.java:799-819`) calls `session.getServerMessages()`. This is `server.serverGetPromotionMessages(sessionId)`, a **compressed** `List<String>` that the bridge must decompress (`SessionImpl.java:1578-1590`).
- If the list is empty, hide the bar. Otherwise show message 0.
- A "next" button is shown if there is more than one message. It cycles through them with wrap-around (`:1740-1752`).
- Rendering (`mage/client/util/URLHandler.java:24-102`): the text is split on whitespace. Each token that parses as a URL, or starts with `www.`, becomes a link. The **last** URL token detected becomes the click target of the whole label and opens the system browser (`http://` is prefixed for `www.`).

Server *broadcast* messages arrive separately as the `SERVER_MESSAGE` callback (12.3).

### 2.5 Filters (client-side only)

Toggle buttons, all selected by default (`TablesPanel.java:1102-1495`). They are persisted in pref `tablePanelFilterSettings` as an `x`/`-` string in this exact order (`:378-381`; `mage/client/util/gui/TableUtil.java:25-45`). A missing position means selected.

`[Waiting, Active, Finished, Match, TourneyConstructed, TourneyLimited, Block, Standard, Modern, Legacy, Vintage, Premodern, Commander, TinyLeader, Limited, Other, Beginner, Casual, Serious, Rated, Unrated, Open, Password, Oathbreaker, Pioneer]`

Filter semantics (`setTableFilter`, `:844-1010`):

- **Groups.** Inside a group, the selected buttons are combined with OR (regex against a column). The groups are combined with AND.
- **If any group has no selection, nothing is shown.** This uses the regex "Nothing" on the skill column.

| Group | Button → regex (column) |
|---|---|
| State (Status col) | Waiting → `Waiting`; Active → `Dueling\|Constructing\|Drafting\|Sideboard`. "Finished" is **not** a row filter: it only shows/hides the finished-matches table and its polling. |
| Type (Game Type col) | Match → `Two\|Commander\|Free\|Tiny\|Momir`; Constructed tourney → `Constructed`; Limited tourney → `Booster\|Sealed\|Jumpstart` |
| Format (Deck Type col) | Block → `^Constructed.*Block`; Standard → `^Constructed - Standard`; Modern → `^Constructed - Modern`; Pioneer → `^Constructed - Pioneer`; Legacy → `^Constructed - Legacy`; Vintage → `^Constructed - Vintage`; Premodern → `^Constructed - Premodern`; Commander → `^Commander\|^Duel Commander\|^Centurion Commander\|^Penny Dreadful Commander\|^Freeform Commander\|^Freeform Unlimited Commander\|^MTGO 1v1 Commander\|^Duel Brawl\|^Brawl`; Tiny Leader → `^Tiny`; Oathbreaker → `^Oathbreaker`; Limited → `^Limited`; Other → `^Momir Basic\|^Constructed - Pauper\|^Constructed - Frontier\|^Constructed - Extended\|^Constructed - Eternal\|^Constructed - Historical\|^Constructed - Super\|^Constructed - Freeform\|^Constructed - Freeform Unlimited\|^Australian Highlander\|^European Highlander\|^Canadian Highlander\|^Constructed - Old\|^Constructed - Historic` |
| Skill (Skill col) | `^\*$`, `^\*\*$`, `^\*\*\*$` |
| Rated (Rated col) | Rated → `^YES`; Unrated → `^((?!YES).)*$` |
| Password (Password col) | Password → `^YES`; Open → `^((?!YES).)*$` |
| Ignore list | Tables are hidden if the **exact** Owner/Players string is in the ignore list for the current server host (8.4) |

Note that the Deck Type column is `TableView.deckType` = `Table.getDeckType()` = the deck validator's own name (`"Commander"`, `"Brawl"`, `"Constructed - Amonkhet Block"`, …; for tournaments followed by the booster info), **not** the `"Variant Magic - …"` / `"Block Constructed - …"` labels of `config.xml`. So `^Commander` does match Commander tables (verified against upstream `TablesPanel.java:867-903` and `Mage/src/main/java/mage/game/Table.java:168`).

### 2.6 Hiding the lobby

`hideTables()` (`TablesPanel.java:821-838`):

1. Save divider locations.
2. Call `doClose()` on every open `TableWaitingDialog`.
3. Stop polling.
4. Clean up the chat panel (`leaveChat`).
5. Hide the pane.

It is called on disconnect and when `getRoomChatId` fails.

### 2.7 Table actions

`openTableAction` (`TablesPanel.java:407-490`):

- **Join** (`:424-465`):
  - If owner == me, or owner starts with `me + ","`: bring the "Waiting for players" internal frame to the front and do nothing else. See Gotchas: this title check breaks after the waiting dialog's first update.
  - **Tournament:**
    - `gameType` does **not** start with "Constructed" (i.e. limited):
      - password column `YES` → open the Join dialog (tournament=true, limited=true: deck fields hidden);
      - else **direct join**: `session.joinTournamentTable(roomId, tableId, myUserName, PlayerType.HUMAN, 1, null, "")`. The deck is **null** and the password `""`.
    - Constructed → open the Join dialog (tournament=true, limited=false).
  - **Match:** open the Join dialog (tournament=false, limited=false).
- **Show** (tournament only): `session.watchTable(roomId, tableId)` (`roomWatchTable`). The server answers with `SHOW_TOURNAMENT` (12.4).
- **Watch** (match only): `session.watchTable(roomId, tableId)`. The server answers with `WATCHGAME`.
- **Remove** is unreachable. If it were reached, it would ask "Removing table" / "Are you sure you want to remove table?" with [No] [Yes → `CLIENT_REMOVE_TABLE`], whose handler calls `removeTable(msg.roomId, msg.tableId)`, but this message never sets roomId/tableId.

**Finished matches table** (`mage/client/table/MatchesTableModel.java`):

- Columns: Deck Type, Players, Game Type, Rating (`YES`/`""`), Result, Duration, Start Time (`HH:mm:ss`), End Time (`HH:mm:ss`), Action.
- Duration is `end - start` rendered with PrettyTime ("approximate duration"), or empty if `endTime` is null.
- Default sort: End Time descending.
- Action:
  - "Show" if tournament → `watchTable(roomId, tableId)`;
  - else "Replay" if `isReplayAvailable()` → `replayGame(gameId)`, or a popup menu to choose when there are several games;
  - else "None" (`TablesPanel.java:492-523`).

### 2.8 Join dialog (`mage/client/dialog/JoinTableDialog.java`)

- **Fields:**
  - Name: my username, not editable.
  - Deck file: a `.dck`-only file chooser that starts in pref `lastDeckFolder` and saves the folder back (`mage/client/table/NewPlayerPanel.java:35-52`).
  - Password: initial value from pref `newTablePasswordJoin` (default `""`).
  - No skill control.
- **The dialog instance is reused for the whole lobby lifetime.** The last chosen deck path stays in the field.
- **OK** (`:120-137`):
  1. Save pref `newTablePasswordJoin = password`.
  2. `deck = DeckImporter.importDeckFromFile(deckPath, true)`. This is engine code: an empty or unknown path gives an **empty** `DeckCardLists`, not null; `true` means save an auto-fixed file (`Mage/src/main/java/mage/cards/decks/importer/DeckImporter.java:79-90`).
  3. Then either `session.joinTournamentTable(roomId, tableId, myName, PlayerType.HUMAN, 1, deck, password)` or `session.joinTable(...same...)`.
  4. Hide the dialog. There is no client-side message on failure: the server sends SHOW_USERMESSAGE "Join Table" with the reason (12.3).
- **Join argument summary for a human:** `playerType = HUMAN`, `skill = 1`, `name = username`. `SessionImpl.joinTable/joinTournamentTable` null out `cardLayout`/`sideboardLayout` before sending (`SessionImpl.java:813-852`).
- **Success:** the server sends `JOINED_TABLE` (section 4).

### 2.9 Users list (right/top of lobby chat)

`mage/client/table/PlayersChatPanel.java`. Data: the first `RoomUsersView` of `getRoomUsers`.

- **Columns:**
  - Flag (`flagName` icon from `/flags/<code>.png`);
  - Players;
  - Constructed Rating, Limited Rating;
  - Matches (`matchHistory`), MQP (`matchQuitRatio`);
  - Tourneys (`tourneyHistory`), TQP (`tourneyQuitRatio`);
  - Games (`infoGames`);
  - Ping (`infoPing`).
- **Dynamic headers:**
  - `"Players (<n>)"`;
  - `"Games <activeGames>"` + (`" (T:<threads>"` if it differs from active games, else `" ("`) + `" limit: <max>)"`.
- Widths and order are in prefs `userPanelColumnWidth` / `userPanelColumnSort`.
- Not selectable. No actions.
- Tabs below the users list: "Talk" (the lobby chat) and "System" (STATUS/GAME-type messages, 8.3).

### 2.10 Test-mode quick start (`TablesPanel.createTestGame`, `:1683-1734`)

Visible only when `isTestMode()`. All three buttons:

1. Load deck `test.dck` from the working directory. If it is missing, use a temp deck of 5 each of Swamp, Forest, Island, Mountain and Plains.
2. `MatchOptions(name, gameType, multiPlayer = numPlayers > 2)`:
   - playerTypes `[HUMAN, ai, ...]`; deckType `"Variant Magic - Freeform Commander"`;
   - attack MULTIPLE, range ONE, winsNeeded 2;
   - time NONE, buffer NONE, freeMulligans 2;
   - skill CASUAL, rollback true, quitRatio 100, minRating 0;
   - bannedUsers = ignore list, spectators true.
3. `createTable`.
4. `joinTable("Human", HUMAN, 1, deck, "")`.
5. `joinTable("Computer" (+" 2" if multi), ai, 1, deck, "")`, then "Computer 3", "Computer 4" for 4 players.
6. `startMatch`.

The buttons:

- "2 player": `"Test 2 player"`, `"Commander Free For All"`, AI `COMPUTER_MAD`, 2 players.
- "4 player": `"Test 4 player"`, same game type, 4 players.
- "MCTS": `"Test Monte Carlo AI"`, `"Two Player Duel"`, AI `COMPUTER_MONTE_CARLO`, 2 players.

### 2.11 AI player types

`session.getPlayerTypes()` returns `serverState.getPlayerTypes()`: the types configured in the server's `config.xml`. Enum: `HUMAN "Human"`, `COMPUTER_DRAFT_BOT "Computer - draftbot"`, `COMPUTER_MONTE_CARLO "Computer - monte carlo"`, `COMPUTER_MAD "Computer - mad"` (`Mage/src/main/java/mage/players/PlayerType.java:11-14`). `toString()` returns the description. `getByDescription` throws if the description is unknown, which matters for pref parsing.

The combo for each extra seat is filled with this array:

- The **default selection is index 1** (`ClientDefaultSettings.otherPlayerIndex = "1"`), clamped to the last index.
- That default is then overridden by the saved player type.
- When a non-human type is selected, the name becomes `"Computer " + <last 2 chars of "Player N">.trim()`, i.e. "Computer 2", "Computer 3", ..., and is **not editable**. The skill spinner is 1..10, default 2 (`mage/client/table/TablePlayerPanel.java:26-58, 128-139`; `NewPlayerPanel.java:124`).

---

## 3. New table / new tournament dialogs

### 3.1 New table (`mage/client/dialog/NewTableDialog.java`)

**On open** (`showDialog`, `:834-856`). The first time per sessionId:

- player 1 name = my username;
- Game Type combo = `session.getGameTypes()` (`List<GameTypeView>`); Deck Type combo = `session.getDeckTypes()` (`String[]`), with "Limited" selected by default;
- combos for `MatchTimeLimit`, `MatchBufferTime`, `RangeOfInfluence`, `MultiplayerAttackOption` and `SkillLevel` values.

**Every open:** `onLoadSettings(0)` loads the "last used" profile.

**Controls → `MatchOptions`** (`getMatchOptions`, `:594-626`; engine class `Mage/src/main/java/mage/game/match/MatchOptions.java`):

| MatchOptions field | Control | Range / values | Load default (pref key) |
|---|---|---|---|
| `name` (ctor) | Name text | free | `"Game"` (`newTableName`) |
| `gameType` (ctor) | Game Type combo → `GameTypeView.getName()` | server list | `"Two Player Duel"` (`newTableGameType`) |
| `multiPlayer` (ctor) | constant **false** | | |
| `playerTypes` | `[HUMAN]` + each extra seat's type | | `newTablePlayerTypes` (joined by `,`), default `"Human"` |
| `deckType` | Deck Type combo | server list | `"Limited"` (`newTableDeckType`) |
| `matchTimeLimit` | Time limit combo: NONE, MIN___5 ... MIN_120 (seconds 0, 300, ..., 7200) | | 1500 → `MIN__25` (`newTableTimeLimit`, stored as seconds) |
| `matchBufferTime` | Buffer combo: NONE, 1, 2, 3, 5, 10, 15, 20, 25, 30 s | | 0 → NONE (`newTableBufferTime`) |
| `attackOption` | combo MULTIPLE "Attack Multiple Players" / LEFT / RIGHT; enabled only if `gameType.isUseAttackOption()` | | `"Attack Multiple Players"` (`newTableAttackOption`, **never saved**) |
| `skillLevel` | combo Beginner / Casual / Serious | | `"Casual"` (`newTableSkillLevel`) |
| `range` | combo ONE(1) / TWO(2) / ALL(0); enabled only if `gameType.isUseRange()` | | 0 → ALL (`newTableRange`, **never saved**) |
| `winsNeeded` | spinner 1..5 | | 2 (`newTableNumberOfWins`) |
| `rollbackTurnsAllowed` | checkbox | | `"Yes"` (`newTableRollbackTurnsAllowed`) |
| `spectatorsAllowed` | checkbox | | `"Yes"` (`newTableSpectatorsAllowed`) |
| `rated` | checkbox | | `"No"` (`newTableRated`) |
| `password` | text | | `""` (`newTablePassword`) |
| `quitRatio` | spinner 0..100 step 5 | | 100 (`newTableQuitRatio`) |
| `minimumRating` | spinner 0..3000 step 10 | | 0 (`newTableMinimumRating`) |
| `edhPowerLevel` | spinner 0..100 step 5 (model default 100) | | **0** (`newTableEdhPowerLevel`) |
| `bannedUsers` | the ignore list for the current server host (8.4) | | |
| `limited` | `deckType.startsWith("Limited")`, **or** deckType starts with `"Variant Magic - Freeform Unlimited Commander"` | | |
| custom options | `CustomOptionsDialog.writeMatchOptionsTo` (3.3) | | |
| *number of players* (not in MatchOptions) | spinner `[gameType.minPlayers..maxPlayers]`; disabled if min == max | | 2 (`newTableNumberPlayers`) |

Fields **not set by the dialog**, so they keep the MatchOptions defaults: `multiPlayer=false`.

The multiplayer options row (players, range, attack) is hidden when none of those controls is enabled (`:739-763`).

**Extra seats** (`createPlayers`, `:765-817`): `numPlayers - 1` `TablePlayerPanel`s labelled "Player 2", "Player 3", .... For each seat `i`:

- type = `prefPlayerTypes[i]`, else HUMAN;
- skill = `prefPlayerSkills[i]` (pref `newTablePlayerSkills`, joined by `@@@`), else 2;
- deck = `prefPlayerDecks[i]` (pref `newTablePlayerDecks`, joined by `@@@`, default `"Human"`). If the file does not exist, the previous seat's existing deck is used.

**Validation** (`checkMatchOptions`, `:634-737`). Each failure shows an error and aborts.

Deck type → game type:

| Deck type | Game type must start with | Error text |
|---|---|---|
| `Variant Magic - Commander`, `- Duel Commander`, `- MTGO 1v1 Commander`, `- Centurion Commander`, `- Penny Dreadful Commander` | `"Commander"` | "Deck type Commander needs also a Commander game type" |
| `Variant Magic - Freeform Commander` | `"Freeform Commander"` | "Deck type Freeform Commander needs also a Freeform Commander game type" |
| `Variant Magic - Freeform Unlimited Commander` | `"Freeform Unlimited Commander"` | "Deck type Freeform+ Commander needs also a Freeform Unlimited Commander game type" |
| `Variant Magic - Brawl`, `- Duel Brawl` | `"Brawl"` | "Deck type Brawl needs also a Brawl game type" |
| `Variant Magic - Tiny Leaders` | `"Tiny Leaders"` | "Deck type Tiny Leaders needs also a Tiny Leaders game type" |
| `Variant Magic - Momir Basic` | `"Momir Basic"` | "Deck type Momir Basic needs also a Momir Basic game type" |
| `Variant Magic - Oathbreaker` | `"Oathbreaker"` | "Deck type Oathbreaker needs also a Oathbreaker game type" |

Game type → deck type (exact match):

| Game type | Allowed deck types | Error text |
|---|---|---|
| `Commander Two Player Duel`, `Commander Free For All` | one of the 5 Commander deck types above, or `Variant Magic - Freeform Commander` | "Deck type Commander needs also a Commander game type" |
| `Freeform Commander Two Player Duel`, `Freeform Commander Free For All` | `Variant Magic - Freeform Commander` | "Deck type Freeform Commander needs also a Freeform Commander game type" |
| `Freeform Unlimited Commander` | `Variant Magic - Freeform Unlimited Commander` | "Deck type Freeform Unlimited Commander needs also a Freeform Unlimited Commander game type" |
| `Brawl Two Player Duel`, `Brawl Free For All` | Brawl or Duel Brawl | "Deck type Brawl needs also a Brawl game type" |
| `Tiny Leaders Two Player Duel` | Tiny Leaders | "Deck type Tiny Leaders needs also a Tiny Leaders game type" |
| `Oathbreaker Two Player Duel`, `Oathbreaker Free For All` | Oathbreaker | "Deck type Oathbreaker needs also a Oathbreaker game type" |

No deck legality or deck presence check happens on the client; the server checks the deck on join.

**OK sequence** (`btnOKActionPerformed`, `:500-547`). The order matters:

1. `options = getMatchOptions()`. If `checkMatchOptions` fails, return.
2. `onSaveSettings(0, options, player1DeckFile)` saves the "last" profile **before** the server call (3.4).
3. `table = session.createTable(roomId, options)` (`roomCreateTable`). On null: "Error creating table." and stop. The server can refuse with SHOW_USERMESSAGE "Create table" / "You have already N not started tables. You can't create another." (`MageServerImpl.java:230`).
4. **For each extra seat whose type is not HUMAN**, in seat order: `session.joinTable(roomId, tableId, seatName ("Computer N"), seatType, seatSkill, DeckImporter.importDeckFromFile(seatDeckFile, true), "")`.
   - On false: `removeTable(roomId, tableId)`, `table = null`, return with the dialog still open. The server sends the reason.
   - Human extra seats are left empty for other people to join.
5. Join myself: `session.joinTable(roomId, tableId, player1Name, HUMAN, 1, DeckImporter.importDeckFromFile(player1DeckFile, true), passwordText)`.
   - true → close the dialog. The waiting dialog opens later via the `JOINED_TABLE` callback.
   - false or exception → `removeTable(roomId, tableId)`, `table = null`, and the dialog stays open. The exception path shows the error dialog "CLIENT - error on join table".

**The owner joins with the table password**, the same text as `options.password`.

### 3.2 New tournament (`mage/client/dialog/NewTournamentDialog.java`)

**On open** (`:96-123`). The first time per sessionId:

- Tournament Type combo = `session.getTournamentTypes()` (`TournamentTypeView`);
- Game Type combo = `session.getTournamentGameTypes()`; Deck Type combo = `session.getDeckTypes()`;
- time/buffer/skill enums; Draft Cube combo = `session.getDraftCubes()`;
- Draft Timing combo = `TimingOption` values **except NONE**, i.e. BEGINNER "Beginner (x2.0)", REGULAR "Regular (x1.5)", PROFESSIONAL "Professional (x1.0)";
- "Allow spectators" checked.

**Every open:** `onLoadSettings(0)`.

**Panel visibility per tournament type** (`activatePanelElements`, `:1011-1053`):

- Draft options panel only if `isDraft()`.
- Number of rounds hidden if `isElimination()`.
- Construction time only if `isLimited()`.
- Deck type, game type and the player-1 deck chooser only if **not** limited.
- Limited packs area:
  - Cube → Draft Cube combo;
  - Random, RichMan or Reshuffled → the random-packs text plus a "Select sets to be included in the pool" button;
  - otherwise → `numBoosters` set combos.

**Controls → `TournamentOptions`** (`getTournamentOptions`, `:1313-1438`; engine `Mage/src/main/java/mage/game/tournament/TournamentOptions.java`, `LimitedOptions.java`, `Mage/src/main/java/mage/game/draft/DraftOptions.java`):

| Field | Value | Load default (pref) |
|---|---|---|
| `name` | Name text | `"Tournament"` (`newTournamentName`) |
| `matchOptions` | `new MatchOptions("", "", isSingleMultiplayerGame)`, then filled below | |
| `tournamentType` | `TournamentTypeView.getName()` | `"Sealed Elimination"` (`newTournamentType`) |
| `password` | text | `""` (`newTournamentPassword`) |
| `playerTypes` | `[HUMAN]` + each extra seat's type | `newTournamentPlayerTypes` (joined by `@@@`), default `"Human"` |
| `watchingAllowed` | "Allow spectators" | `"Yes"` (`newTournamentAllowSpectators`) |
| `quitRatio` | spinner 0..100 step 5 | 100 |
| `minimumRating` | spinner 0..3000 step 10 | 0 |
| `numberRounds` | spinner 2..10; set only if **not** elimination. The minimum is raised to 3 when there are more than 4 players (`setNumberOfSwissRoundsMin`, `:995-1005`) | model default 2 |
| `limitedOptions` | Draft: `DraftOptions` with `timing` = combo. Otherwise `new LimitedOptions()` | timing: see Gotchas |
| `limitedOptions.constructionTime` | limited: spinner minutes **× 60**. Spinner 6..30 step 2, model default 10; a loaded value outside 6..30 becomes 6. Not limited: 0 | `newTournamentConstructionTime`, stored in **seconds**, default 600 |
| `limitedOptions.isRandom/isReshuffled/isRichMan/isJumpstart` | from `TournamentTypeView` | |
| `limitedOptions.jumpstartPacks` | Jumpstart: the contents of the file chosen when the type was selected (`.*Jumpstart.*Custom.*` triggers a `.txt` chooser). More than 300000 characters → error "Chosen file too big", then empty. | |
| `limitedOptions.draftCubeName` (cube types) | Draft Cube combo text | |
| `limitedOptions.cubeFromDeck` | if the cube name starts with `"Cube From Deck"`: `Deck.load(importDeckFromFile(file, true), true, true)` with layouts cleared. The file is chosen when the combo changes. | |
| `limitedOptions.setCodes` | Random/RichMan: the selected packs **shuffled**, cut to `3 × (players)` (RichMan: 36) with the info "More sets were selected than needed. N sets will be randomly chosen.". Reshuffled: all selected packs. Otherwise one set code per pack combo. | `newTournamentPacksSealed` / `newTournamentPacksDraft` (`List.toString()`, e.g. `[M10, M10, M10]`); random: `newTournamentPacksRandomDraft` joined by `;`, default **all** sets with boosters |
| `matchOptions.deckType` / `gameType` / `limited` | limited: `"Limited"`, `"Two Player Duel"`, true. Constructed: the combos; `limited` follows the same rule as for tables. Constructed also sets `constructionTime=0`, `numberBoosters=0`, `draftCube=null`, `draftCubeName=""`. | |
| `matchOptions.bannedUsers` | ignore list | |
| `matchOptions.matchTimeLimit` / `matchBufferTime` / `skillLevel` | combos | 1500 s / 0 / "Casual" |
| `matchOptions.winsNeeded` | spinner 1..5, model default 2; **forced to 1** when single-multiplayer-game is checked | `"2"` (`newTournamentNumberOfWins`) |
| `matchOptions.attackOption` / `range` | **always** MULTIPLE / ALL | |
| `matchOptions.rollbackTurnsAllowed` / `rated` | checkboxes | `"Yes"` / `"No"` |
| `matchOptions` custom options | `CustomOptionsDialog(TOURNEY).writeMatchOptionsTo` | |
| *number of players* | spinner `[type.minPlayers..maxPlayers]`. The default is 4 for drafts, 2 otherwise | `newTournamentNumberPlayers` = `playerTypes.size()` |
| *single multiplayer game* (`matchOptions.multiPlayer`) | checkbox | `"No"` |

**Never set by this dialog:** `matchOptions.name` (stays `""`), `spectatorsAllowed`, `password` inside matchOptions, `quitRatio`/`minimumRating`/`edhPowerLevel` inside matchOptions (0), `TournamentOptions.planeChase` (false).

**Extra seats** (`createPlayers`, `:1210-1250`; `mage/client/table/TournamentPlayerPanel.java`): type combo plus skill 1..10 (default 2).

- Name: the hidden name field becomes "Computer N" for AI.
- **Changing one seat's type sets the same type on all seats below it** (`playerActionPerformed`, `:1267-1282`).
- No per-seat deck.

**Validation** (`btnOkActionPerformed`, `:674-771`):

1. Random/RichMan/Reshuffled with 0 selected sets → "Warning, you must select at least one set for the pool".
2. Draft with timing NONE → "Warning, you must select draft timing option". This is unreachable, because NONE is not in the combo.
3. Single-game tourney (`matchOptions.isSingleGameTourney()`) with more than **6** "workable" players (HUMAN, MAD, MONTE_CARLO; draft bots do not count) → `"Warning, in single game mode you can choose 6 human/ai players but selected N"`.
4. Draft whose cube name contains "Cube From Deck" with a null or empty `cubeFromDeck` → "Found empty cube. You must choose Cube From Deck again and select existing deck file."

**OK sequence:**

1. `onSaveSettings(0, tOptions)`.
2. `table = session.createTournamentTable(roomId, tOptions)` (`roomCreateTournament`). On null, return silently; the server sends the message, e.g. "Create tournament" / "It's only allowed to use a maximum of N AI players.".
3. **For each non-HUMAN seat**: `session.joinTournamentTable(roomId, tableId, "Computer N", type, skill, DeckImporter.importDeckFromFile(player1DeckFile, true), "")`. **AI players get the human's deck file.** On false: `removeTable` and return.
4. Join myself: `joinTournamentTable(roomId, tableId, myName, HUMAN, 1, importDeckFromFile(player1DeckFile, true), tOptions.password)`.
   - true → close.
   - false → "Error joining tournament.", then `removeTable`.
   - For limited types the deck chooser is hidden, but whatever path is stored is still imported and sent.

### 3.3 Custom options sub-dialog (`mage/client/dialog/CustomOptionsDialog.java`)

Shared by tables (keys `newTable*`) and tournaments (keys `newTournament*`). `writeMatchOptionsTo` (`:540-588`):

| MatchOptions field | Control | Range | Load default |
|---|---|---|---|
| `freeMulligans` | spinner | 0..5 | 0 |
| `mulliganType` | combo GAME_DEFAULT "Game Default", VANCOUVER, PARIS, LONDON, SMOOTHED_LONDON, CANADIAN_HIGHLANDER | | `"Game Default"` (matched by `MulliganType.valueByName`) |
| `customStartLifeEnabled` / `customStartLife` | checkbox + spinner (enabled only when checked) | 1..100 | No / 20 |
| `customStartHandSizeEnabled` / `customStartHandSize` | checkbox + spinner | 0..20 | No / 7 |
| `planeChase` | "Planechase" | | No |
| `perPlayerEmblemCards` / `globalEmblemCards` | "Emblem Cards (Experimental)" + "Per-Player File" / "Starting Player File" | | No / `""` |

Emblem handling:

- If the emblem checkbox is on and a file path is non-empty: `Deck.load(DeckImporter.importDeckFromFile(path, true), true, true)` → `clearLayouts()` → `prepareCardsOnlyDeck().getCards()`.
- A load error shows "Error loading deck" and sets an empty set.
- If the checkbox is off, both sets are empty.

The button label is `"Custom Options..."`, or `"Custom Options (N)"` with N = the number of non-default options (`:590-603`).

### 3.4 Saved settings profiles (both dialogs)

- **Profiles:** "last" (suffix `""`, auto-saved on OK and auto-loaded on open), "1", "2" (Save/Load menus), and "default" (load suffix `"-1"`, which reads keys that never exist, so all defaults apply).
- Every pref key above gets the suffix appended (`NewTableDialog.java:876-988`; `NewTournamentDialog.java:1440-1582`; `CustomOptionsDialog.onLoadSettings/onSaveSettings`, `:484-538`).
- Booleans are stored as `"Yes"`/`"No"`, times as seconds.

### 3.5 How a deck file becomes `DeckCardLists`

- The only conversion used by create/join is the **engine** `DeckImporter.importDeckFromFile(path, true)`. It picks an importer by file extension and resolves cards through the local `CardRepository` (section 5.6 has the importer list).
- The client never sends a `Deck`; it always sends `DeckCardLists`, with `cardLayout`/`sideboardLayout` set to null by `SessionImpl`.
- **For the web UI**, the deck has to be produced as `DeckCardLists` (`Mage/src/main/java/mage/cards/decks/DeckCardLists.java`: name, author, `cards` and `sideboard` as lists of `DeckCardInfo{cardName, setCode, cardNumber, amount}`) and passed to `joinTable` / `joinTournamentTable`.
- Path choosers use pref `lastDeckFolder`. The `.dck` filter applies to table/join/tournament choosers.

---

## 4. Table waiting dialog (`mage/client/dialog/TableWaitingDialog.java`)

### 4.1 Opening

- Trigger: the `JOINED_TABLE` callback (12.2) → `MageFrame.showTableWaitingDialog(roomId, tableId, isTournament)`. This **always creates a new dialog** (`MageFrame.java:899-903`).
- `showDialog` (`:125-156`):
  1. `chatId = session.getTableChatId(tableId)` (`chatFindByTable`).
  2. `isOwner = session.isTableOwner(roomId, tableId)` (`tableIsOwner`). Start, Move Up and Move Down are **visible only for the owner**, and they start disabled.
  3. If chatId is present: `chat.connect(chatId)` (`joinChat`), start polling, show the dialog as non-modal at (100,100), and restore the divider (pref `tablePanelDividerLocation4`). Otherwise `doClose()` immediately.
- Title: "Waiting for players". After the first update it becomes `"Waiting for players - <deckType> / <gameType>"` (`:111-114`).
- Size comes from prefs `tableWaitingPanelWidth`/`tableWaitingPanelHeight` (defaults 500×400, used if both > 40).

### 4.2 Polling

`UpdateSeatsTask` (`:381-460`) loops, **every 1 s, fixed**:

- `session.getTable(roomId, tableId)` (`roomGetTableById`).
- If it is empty, `dialog.doClose()`. Otherwise publish it.
- In Archmage the bridge runs this loop while the dialog watches topic `table:<roomId>:<tableId>` (see 2.2); a table that is gone is pushed as `null`.

`update(TableView)` (`:91-123`):

| `TableState` | Effect |
|---|---|
| `READY_TO_START` | Start, Move Up and Move Down **enabled** |
| `WAITING` | those three disabled |
| any other (STARTING, DUELING, DRAFTING, CONSTRUCTING, ...) or null or exception | `doClose()` |

The client does not navigate away by itself: the start of a game, draft or tournament arrives as a separate `START_*` callback.

**Join/leave notifications.** The task counts **seats with a HUMAN player** (`getPlayersCount`, `:439-449`). On the first publish it only records the count. On later publishes, when the count changes and the previous count was > 0:

- count == total seats → tray message "The game can start." + `GameCanStart.wav`;
- count increased → "New player joined your game." + `OnPlayerJoined.wav`;
- count decreased → "A player left your game." + `OnPlayerLeft.wav`;
- then the tray icon blinks.

Sounds are in the "other sounds" group, pref `soundsOtherOn`, default true.

### 4.3 Seats table

Columns (`TableWaitModel`, `:302-367`): **Seat**, **Loc**, **Player Name**, **Rating**, **Player Type**, **History**.

| Column | Value | Empty seat |
|---|---|---|
| Seat | 1-based index | shown |
| Loc | flag icon from `flagName` | `""` |
| Player Name | `playerName` | `""` |
| Rating | `limitedRating` if `table.isLimited()`, else `constructedRating` | `""` |
| Player Type | `playerType` | `""` |
| History | `history` | `""` |

Selection is single-row and is kept across refreshes. Default column widths: `{20,50,100,100,100,100}`, persisted in prefs `tableWaitingPanelColumnWidth`/`tableWaitingPanelColumnSort`.

### 4.4 Buttons

- **Move Up / Move Down** (`:272-290`, owner only, enabled only in READY_TO_START):
  - `session.swapSeats(roomId, tableId, row, row ± 1)` with 0-based row indices; there is no action at the top or bottom edge;
  - then the selection moves with the row.
  - There is no reordering in WAITING state, because the buttons are disabled.
- **Start** (`:250-258`, owner only, enabled in READY_TO_START):
  - match: `session.startMatch(roomId, tableId)`;
  - tournament: `session.startTournament(roomId, tableId)`;
  - true → `doClose()`.
- **Cancel** (`:260-270`):
  - `session.leaveTable(roomId, tableId)` (`roomLeaveTableOrTournament`).
  - false means "already started, can't leave", and the dialog **stays open**. Exceptions are swallowed and the dialog closes.
  - Server semantics (`MageServerImpl.java:591-612`; `Mage.Server/src/main/java/mage/server/TableController.java:582-620`):
    - leaving is allowed only in WAITING or READY_TO_START, otherwise the result is false;
    - if the leaver is the **owner**, the whole table is removed;
    - otherwise the player is removed from the seat (match `quitMatch` / tournament `removePlayer`), and a chat message is broadcast.
- **`doClose()`** (`:158-167`):
  1. Cancel polling.
  2. Chat cleanup (`leaveChat`).
  3. Remove the dialog.
  4. Save column widths, frame bounds and the divider.

  There is no server call. Closing the window by any other path (e.g. lobby hide) **does not leave the table**.
- AI seats are **not** added here; they are joined by the create dialogs (3.1/3.2).

---

## 5. Deck editor

Path conventions in this section:

- `C:` = old client, `Mage.Client/src/main/java/` (read-only copy).
- `E:` = engine, `Mage/src/main/java/` in this repo.
- `S:` = `Mage.Server/src/main/java/`, `R:` = `Mage.Common/src/main/java/`, `P:` = `Mage.Server.Plugins/`.

### 5.1 Entry points, window identity, and modes

Modes are listed in `C:mage/client/constants/Constants.java:101-117`. Each has a title suffix that is used in the window name:

| Mode | Title | Opened by |
|---|---|---|
| `FREE_BUILDING` | "" | the "Deck Editor" main-menu button: `MageFrame.showDeckEditor(FREE_BUILDING, null, null, null, 0)` (`C:mage/client/MageFrame.java:1207`) |
| `LIMITED_BUILDING` | "building" | the `CONSTRUCT` callback (`C:mage/client/remote/CallbackClientImpl.java:486-492`, `:718-720`) |
| `LIMITED_SIDEBOARD_BUILDING` | "sideboard building" | the `SIDEBOARD` callback when `TableClientMessage.getFlag()==true` (`CallbackClientImpl.java:460-470`, `:722-724`) |
| `SIDEBOARDING` | "sideboarding" | the `SIDEBOARD` callback when `getFlag()==false` (`CallbackClientImpl.java:714-716`) |
| `VIEW_LIMITED_DECK` | "view" | the `VIEW_LIMITED_DECK` callback (`CallbackClientImpl.java:472-478`, `:726-728`) |

- **Meaning of the `SIDEBOARD` flag.** The server sets it to `MatchOptions.isLimited()`: `S:mage/server/TableController.java:797` and `S:mage/server/User.java:486`, which re-sends the callback on reconnect with the remaining time. `true` means a limited match, which uses the construct-style UI with "Add land".
- **`CONSTRUCT` sender.** `S:mage/server/tournament/TournamentSession.java:80`, with `time = remaining` seconds.
- **`VIEW_LIMITED_DECK` sender.** `S:mage/server/game/GameController.java:778`. The `time` argument carries `requestsOpen`, not a time. The UI ignores it because VIEW mode starts no timer.
- **`VIEW_SIDEBOARD`.** This callback does not open the deck editor. It calls `GamePanel.openSideboardWindow(playerId)` (`CallbackClientImpl.java:480-484`, `:730-737`), which belongs to the in-game spec.
- **Payload.** Every callback that opens the editor carries a `TableClientMessage` with:
  - `getDeck()`, a `DeckView`
  - `getCurrentTableId()`
  - `getParentTableId()`
  - `getTime()`, in seconds
  - `getFlag()`

**DeckView to client Deck conversion** (`C:mage/client/util/DeckUtil.java:22-45`, `DeckUtil.construct`):

- A new `Deck` is created with `name = view.getName()`.
- For every `SimpleCardView` in `view.getCards().values()` and `view.getSideboard().values()`, the client calls `CardRepository.instance.findCard(setCode, cardNumber)` and then `.createMockCard()`.
- **Card ids are not preserved.** New mock cards get new UUIDs.
- A card that is missing from the local DB is silently dropped, with only a `log.fatal`. See gotcha G1.

**Window identity** (`C:MageFrame.java:1381-1434`):

- Name format: `"Deck Editor"` (FREE mode) or `"Deck Editor - " + mode.title`, then `+ " - " + deck.name` if the name is non-empty, then `+ " - table " + tableId` if a table id is set.
- If a `DeckEditorPane` with exactly that title already exists, it is only brought to front. **No re-init and no timer reset.** This is what happens when the server re-sends `SIDEBOARD` on reconnect.
- Otherwise a new `DeckEditorPane` is created and `show(mode, deck, name, currentTableId, parentTableId, visibleTimer)` is called (`C:mage/client/deckeditor/DeckEditorPane.java:43-49`).
- `DeckEditorPane.isActiveTable()` is `currentTableId != null`. The sort table id is `parentTableId ?? currentTableId` (`DeckEditorPane.java:51-62`).

**On disconnect**, `MageFrame.hideGames()` closes every online editor: LIMITED_BUILDING, SIDEBOARDING, LIMITED_SIDEBOARD_BUILDING and VIEW_LIMITED_DECK. The FREE editor stays open. See `C:MageFrame.java:1352-1377`, called from the disconnect handler at `:1767`.

### 5.2 Per-mode UI configuration (`C:mage/client/deckeditor/DeckEditorPanel.java:238-333`)

`showDeckEditor` always:

- sets `this.deck = deck` when the deck is non-null;
- stores both table ids and the mode;
- hides `btnAddLand`;
- restores the divider and deck-area settings (see 5.10);
- then switches on the mode.

| Control | FREE_BUILDING | LIMITED_BUILDING / LIMITED_SIDEBOARD_BUILDING | SIDEBOARDING | VIEW_LIMITED_DECK |
|---|---|---|---|---|
| Card selector (search panel) | visible, `loadCards()` (full DB search) | hidden | hidden | `loadCards()` called but hidden |
| Deck area orientation | horizontal split (`setOrientation(false)`) | vertical "limited" (`true`) | horizontal (`mode != SIDEBOARDING` → false) | vertical (`true`) |
| Sideboard grid | shown | shown | shown | shown |
| Submit / "Submit in 1 min" | hidden | visible | visible | hidden |
| Time remaining field | hidden | visible | not explicitly set (the form default applies) | hidden |
| Add Land | visible | visible | hidden | hidden |
| Legality | visible | hidden | not explicitly hidden | not explicitly changed |
| Exit | visible | hidden | hidden | visible |
| Import, Generate | visible | hidden | hidden | hidden |
| Load | visible | hidden unless `SessionHandler.isTestMode()` | same | hidden |
| New | visible (form default) | visible ("move all to sideboard") | visible | hidden |
| Save / Export | visible | visible | visible | Save visible |
| Deck name field | visible | visible | visible | visible |

Notes:

- The fall-through from LIMITED_* into SIDEBOARDING is intentional (`:254-293`).
- After the switch, the panel calls `init()` (`:352-615`), which wires card events, does the first `refreshDeck(true,false)` (with layout, without validation), and in FREE mode only installs an OS drag-and-drop target. Then it calls `deckArea.setDeckEditorMode(mode)`.

**OS drag-and-drop** (FREE mode only, `:597-612`):

- A dropped file goes to `loadDeck(path, saveAutoFixedFile=true)`.
- Dropped plain text is written to a temp `.txt` file with `mage.util.DeckUtil.writeTextToTempFile` (`E:mage/util/DeckUtil.java:54-71`), then `loadDeck(tmp, false)`.

### 5.3 Timers, autosave to server, submit (the server-visible contract)

All of this happens only in LIMITED_BUILDING, LIMITED_SIDEBOARD_BUILDING and SIDEBOARDING (`DeckEditorPanel.java:270-292`).

1. **Countdown.**
   - `timeout = visibleTimer`, which comes from the callback's `message.getTime()`, in seconds. `setTimeout(timeout)` renders it as `MM:SS` in `txtTimeRemaining` (`:754-777`).
   - When the displayed value is exactly 60, the client plays `AudioManager.playOnCountdown1()`.
   - If `timeout != 0`, a 1000 ms Swing timer starts (`:111-123`). Each tick runs `--timeout`; while the result is greater than 0 it re-renders.
   - **At 0:** the client stops `updateDeckTimer`, renders `00:00`, stops the countdown and calls `removeDeckEditor()`.
   - **The client does NOT submit at timeout.** The server finalizes using the last deck it received through `updateDeck`. For tournaments, `TournamentPlayer.generateDeck(minDeckSize)` adds basic lands if the deck is short (`E:mage/game/tournament/TournamentPlayer.java:117-130`).
2. **Server autosave.**
   - If `timeout != 0`, a second repeating 1000 ms timer is started (`:282-291`). Every second it calls `SessionHandler.updateDeck(currentTableId, deck.prepareCardsOnlyDeck())`, which goes to `SessionImpl.updateDeck(tableId, DeckCardLists)` (`C:mage/client/SessionHandler.java:394-396`).
   - `SessionImpl.updateDeck` nulls `cardLayout` and `sideboardLayout` before `server.deckSave` (`R:mage/remote/SessionImpl.java:1375-1393`).
   - Exceptions are only logged.
   - **The rate is 1 call per second, not per minute.**
   - The lambda captures the `deck` *parameter* of `showDeckEditor`, not the field (see G3).
   - If `time == 0`, neither the countdown nor autosave runs, so the editor never auto-closes.
3. **Server-side check for `updateDeck`** (`S:mage/server/TableController.java:497-535`):
   - The call is ignored unless the table state is `SIDEBOARDING` or `CONSTRUCTING`.
   - The deck is loaded with `Deck.load(list, false, false)`. Unknown cards make it throw, which the client shows as "Game error: ...".
   - `MatchPlayer.updateDeck` and `TournamentPlayer.updateDeck` compare `Deck.getDeckHash(ignoreMainBasicLands)`:
     - The hash is the sorted list of names from main + sideboard (`E:mage/cards/decks/Deck.java:257-263`, `E:mage/util/DeckUtil.java getDeckHash`).
     - `ignoreMainBasicLands = table.isTournament() || isTournamentSubTable()`.
   - **On a hash mismatch the server CLEARS both main and sideboard** and treats the player as cheating (`E:mage/game/match/MatchPlayer.java:100-118`, `TournamentPlayer.java:95-109`).
   - So the UI must only move cards between main and side, plus add or remove basic lands in tournament or limited contexts. Adding basics during a non-tournament match's sideboarding wipes the deck.
4. **Submit button** (`:1588-1596`):
   - Stops `updateDeckTimer`.
   - Calls `SessionHandler.submitDeck(mode, currentTableId, deck.prepareCardsOnlyDeck())`.
   - If that returns true, calls `removeDeckEditor()`.
   - On false the editor stays open. The server has already sent `SHOW_USERMESSAGE` "Submit deck" with the validator errors (`TableController.java:476-489`).
   - **The countdown is not stopped on a failed submit, but `updateDeckTimer` is.** Autosave never resumes for this editor.
5. **`SessionHandler.submitDeck`** (`C:SessionHandler.java:274-281`):
   - Calls `session.submitDeck(tableId, deckCardLists)`. The layout is nulled in `SessionImpl.submitDeck`, `R:SessionImpl.java:1354-1372`.
   - Then, **only in LIMITED_BUILDING mode** and regardless of success, it runs `autoSaveLimitedDeck` (`:260-272`):
     - Runs only if preference `draftLimitedAutoSave` (`KEY_LIMITED_DECK_AUTO_SAVE`, default `"true"`) equals `"true"`.
     - Writes `gamelogs/<yyyyMMdd_HHmmss>_limited.dck` with `XMAGE.getExporter().writeDeck(new File("gamelogs"), name, list)`, which creates the directory (`E:mage/cards/decks/exporter/DeckExporter.java:18-24`).
6. **"Submit in 1 min" button** (`:1598-1617`):
   - Sets `timeToSubmit = 60` and disables itself.
   - Schedules a single-thread executor to run after 60 s. That task stops `updateDeckTimer`, calls `SessionHandler.submitDeck(...)` with the deck *at that moment*, and on true runs `removeDeckEditor()` on the EDT.
   - The label "Submit (N)" and tooltip "Submit your deck in N seconds!" only tick down inside `setTimeout`, which is driven by the countdown. If `time==0`, the label does not update, but the submit still fires after 60 s.
   - The button cannot be cancelled.
7. **Server-side `submitDeck`** (`TableController.java:435-492`):
   - Returns `true` with no action if the player has already quit, so the client closes the editor.
   - Returns `false` if the state is not `SIDEBOARDING` or `CONSTRUCTING`.
   - In `SIDEBOARDING` the server keeps the previous deck name (Tiny Leaders workaround).
   - Validates with `table.getValidator()` unless the server is in test mode.

**`removeDeckEditor()`** (`:709-720`) hides popups, runs `cleanUp()` and removes the pane. `cleanUp()` (`:174-202`):

- saves the divider and deck-area settings;
- stops and drops both timers;
- runs `cardSelector.cleanUp()`, which persists the search checkboxes;
- runs `deckArea.cleanUp()`.

**No server call happens on Exit or close.** The online modes have no Exit button. The FREE editor never calls the server.

### 5.4 Deck mutation rules (card movement)

These handlers are wired in `init()` (`DeckEditorPanel.java:352-595`).

**Top area: the card selector (search results)** (`:359-391`):

- **Double-click.**
  - Game modes (any mode other than FREE) call `moveSelectorCardToDeck`. The selector acts as the sideboard: the real card is taken from `deck.getSideboard()` by id, moved to main, removed from the selector, and the count is updated (`:650-683`).
  - FREE mode: a plain double-click adds a new mock card from `CardRepository.findCard(set, number).createMockCard()` to main. Alt+double-click adds it to the sideboard (`:685-703`).
- **"Remove from main/side"** buttons fire `DECK_REMOVE_SELECTION_MAIN` / `_SIDEBOARD`, which run `removeSelectedCards()` on the deck grids.

**Main deck grid** (`:396-485`):

- FREE mode: double-click deletes the card from main; Alt+double-click moves it main → sideboard.
- Game modes: double-click always moves main → sideboard and reloads the hidden selector's sideboard list.
- Drag between grids fires `DECK_REMOVE_SPECIFIC_CARD` (the card is held in `temporaryCards`) followed by `DECK_ADD_SPECIFIC_CARD`, which restores the same `Card` object so its id is preserved.

**Sideboard grid** (`:490-592`):

- FREE mode: double-click deletes; Alt+double-click moves side → main.
- Game modes: double-click moves side → main. Cards can never be deleted.

**Legacy `SET_NUMBER`** (`setCardNumberToCardsList`, `:618-648`): adds or removes copies to reach N, matching by name + number + set. Only `table/TableModel.setNumber` fires it, and the deck grids do not use that model, so it is effectively dead code.

**"New" button** (`:1542-1557`):

- Game modes: moves all main cards to the sideboard.
- FREE: `deck = new Deck()`.
- Then `refreshDeck(false, true)`, which includes validation.

**Grid context menu** (`C:mage/client/cards/DragCardGrid.java:1977-1999`, `C:mage/client/deckeditor/DeckArea.java:85-160`):

- **"Hide (hidden in sideboard)".** In the main grid this MOVES the card to the sideboard (it fires removed + added) and hides it. In the sideboard grid it only hides. "Show all" clears the hidden set. Hidden cards are still in the deck that is sent to the server.
- **"Invert selection"** and **"Select same cards"** (matches by name).
- **"Duplicate selected cards"** (FREE only): adds new mock copies.

**Toolbar-only features (FREE mode):**

- Bling (`DragCardGrid.java:1602`) and "oldest printing" (`:1752`) are both no-ops outside FREE mode.
- Mana analyser.
- Card type counters.
- Sort, chosen from `DragCardGrid.Sort`: NONE, CARD_TYPE, CMC, COLOR, COLOR_IDENTITY, RARITY, EDH_POWER_LEVEL (`:441-462`).
- "Separate creatures" toggle.
- Card size slider.
- Search box.

**Deck name**: `txtDeckName` is copied into `deck.setName` **only when Save is clicked** (`:1419`). A submit therefore sends the name from the server's `DeckView`, or from the loaded file.

### 5.5 Card search and filters (FREE mode card selector)

File: `C:mage/client/deckeditor/CardSelector.java`.

**Controls and their defaults.** All toggles are initially selected (`:618-1030`):

- Colors: R, G, U, B, W, Colorless.
- Types: Land, Creatures, Artifacts, Sorceries, Instants, Enchantments, Planeswalkers.
- Rarities: Common, Uncommon, Rare, Mythic, Special.
- Set/format combobox, default index 0, `"- All Sets"`.
- "Penny Dreadful Only" checkbox.
- Search text field with checkboxes:
  - Names: pref `deckEditorSearchNames`, default true.
  - Types: `deckEditorSearchTypes`, default true.
  - Rules: `deckEditorSearchRules`, default true.
  - Unique: `deckEditorSearchUnique`, default false.
  - These are loaded at `:139-142` and saved on `cleanUp()` at `:167-170`, in `MageFrame.getPreferences()`.
- List/Grid view toggle. List is the default; the grid is refused above `CardGrid.MAX_IMAGES = 350` cards (`C:mage/client/cards/CardGrid.java:43`). The view auto-switches back to list when there are more results than that (`:493-495`).
- Sort combobox and "Piles" checkbox, both enabled only in grid view.

**When a search runs:**

- A color, type or rarity toggle refilters immediately.
- **Alt+click** a toggle to select *only* that one; **Ctrl+click** selects all *others* (`:404-452`).
- Enter in the search field or the Search button calls `filterCards()`. The Clean button clears the text and refilters.
- Changing the set combobox refilters.
- **The Names/Types/Rules/Unique checkboxes do not refilter**; their handlers are empty.
- **The Penny Dreadful checkbox is wired to `chkPilesActionPerformed`** (`:756-760`). It only redraws and does not refilter; the filter takes effect on the next search.

**Query built for FREE mode** (`buildCriteria()`, `:346-401`, plus `filterCards()`, `:454-508`):

```text
CardCriteria c = new CardCriteria();         // defaults: nightCard=false, all colors true, no limit
c.black(tbBlack).blue(tbBlue).green(tbGreen).red(tbRed).white(tbWhite).colorless(tbColorless);
if tbLand        -> c.types(LAND)
if tbArtifacts   -> c.types(ARTIFACT)
if tbCreatures   -> c.types(CREATURE)
if tbEnchantments-> c.types(ENCHANTMENT)
if tbInstants    -> c.types(INSTANT)
if tbSorceries   -> c.types(SORCERY)
if tbPlaneswalkers-> c.types(PLANESWALKER)
if tbCommon      -> c.rarities(COMMON); c.rarities(LAND)
if tbUncommon    -> c.rarities(UNCOMMON)
if tbRare        -> c.rarities(RARE)
if tbMythic      -> c.rarities(MYTHIC)
if tbSpecial     -> c.rarities(SPECIAL); c.rarities(BONUS)
if getFilteredSets() non-empty -> c.setCodes(sets...)
List<CardInfo> found = CardRepository.instance.findCards(c);   // no start/count/orderBy
```

The SQL semantics come from `E:mage/cards/repository/CardCriteria.java:216-371`:

- The query always includes `nightCard = false` (constructor default, `:59`) and `splitCardHalf = false`.
- Rarities are ORed together.
- Set codes are ORed together.
- Types: when exactly 7 types are selected, **no type clause** is added (`:289`). Otherwise the clause is `types LIKE %TYPE%`, ORed.
- Colors: each selected color adds `color=true`, and colorless adds `all five = false`. These are ORed together.
- **If no color is selected, no color clause is added, so every color matches.** The same holds for types (0 selected means no clause).
- With 0 rarities the rarity clause is skipped, so every rarity matches.

After the DB query, filtering continues on the client for each `CardInfo`:

1. If Penny Dreadful is checked, the card's name must be in `PennyDreadfulLegalityUtil.getLegalCardList()`. That list is loaded from the engine classpath resource `/pennydreadful.properties` (`E:mage/cards/decks/PennyDreadfulLegalityUtil.java:8-22`) and cached in a static map.
2. `card = cardInfo.createMockCard()`.
3. `FilterCard.match(card)` with `CardTextPredicate(text.trim(), names, types, rules, unique)` (`buildFilter()`, `:232-296`). Its semantics, from `E:mage/filter/predicate/card/CardTextPredicate.java`:
   - **Tokenizing.** Text is lowercased. `"quoted phrases"` count as one token; everything else is split on whitespace.
   - **Name scope** (when enabled): the full name, including `A // B` forms, plus the second face, flip name and meld name.
   - **Rules scope** (when enabled): all rule lines, including both halves and faces.
   - **Types scope** (when enabled): **subtypes and supertypes only**, not card types.
   - **Matching.** ALL tokens must appear within one scope. A card matches if any enabled scope matches. Matching is a plain substring search over `text + "@" + text.replace(", "," ")`, plus its lowercase form, so `{W}`-style symbols in rules can be searched.
   - **Empty text** matches everything.
   - **Unique** keeps only the first card seen per name, in DB order.

**Opening the FREE editor runs this query with every filter on, so it loads the entire card DB** (every non-night, non-split-half card) as mock cards. The result count is shown in `cardCount`.

**Limited or "booster" pool mode** (`limited == true`). This is set by `loadSideboard()`, which is not used visibly in the current UI, or by "Open Booster":

- Filtering runs over the in-memory `cards` list using predicates only (`:238-293`):
  - an OR of `ColorPredicate` for each selected color, plus `ColorlessPredicate`;
  - an OR of `CardType.X.getPredicate()`;
  - an OR of `ExpansionSetPredicate` per filtered set;
  - plus the text predicate.
- **Rarity toggles are ignored in this mode.**
- **"Open Booster"** (`:1300-1316`) requires exactly one set from `getFilteredSets()`. It calls `Sets.getInstance().get(code).createBooster()` and accumulates boosters into `cards`. Otherwise it shows "An expansion set must be selected to be able to generate a booster."
- **"Clear"** (`:1294-1298`) empties the pool and returns to DB mode.

**Set/format combobox** (`C:mage/client/util/sets/ConstructedFormats.java`):

- Entries are `ConstructedFormats.getTypes(false)`, which excludes `"- XMAGE"`.
- Order: `"- All Sets"`, `"- Standard"`, `"- Extended"`, `"- Frontier"`, `"- Pioneer"`, `"- Modern"`, `"- Vintage / Legacy"`, `"- Historic"`, `"- Joke Sets"`, `"- Custom"`. Then come block entries (`"* <block> Block"`) and every set by name, sorted by set type and release date (`:182-276`).

How each format maps to set codes (`buildLists()`, `:93-180`):

| Format | Sets included |
|---|---|
| All Sets | empty list, meaning no set filter |
| Standard | `new mage.deck.Standard().getSetCodes()` |
| Extended | standard-legal set types released after 2009-08-19 |
| Frontier | standard-legal set types released after 2014-07-17 |
| Pioneer | standard-legal set types released after 2012-10-04 |
| Modern | modern-legal set types released after 2003-07-27 |
| Historic | historic-legal set types released after 2017-09-28 |
| Vintage/Legacy | every non-custom, non-joke set |
| Joke | joke set types |
| Custom | custom set types |
| A block | EXPANSION sets with that block name |
| A single set | that set's code |

The lists are rebuilt on `ExpansionRepository` `DB_UPDATED`.

**Multi-set selection** (`btnExpansionSearch`, `:1458-1497`):

- The fast-search checkbox list allows several entries.
- The combobox shows a synthetic first item `"Multiple sets selected: N"`.
- `getFilteredSets()` takes the union of the set codes of every checked entry (`:310-344`).
- If the combobox is hidden, no set filter applies.

**List-view columns** (`C:mage/client/deckeditor/table/TableModel.java:54`): Qty, Name, Cost, Color, Type, Stats, Rarity, Set, Card number, Draft Rating (`RateCard.rateCard(card, emptyList)`), Color Identity.

- Double-click a row: add to main. Alt+double-click: add to sideboard (`CardSelector.java:144-159`).
- Buttons: "Add to main", "Add to sideboard", "Remove from main", "Remove from sideboard".

### 5.6 Deck file formats: import, export, load, save

**Everything here is engine code** (`E:mage/cards/decks/importer/*`, `exporter/*`, `DeckFormats`). The client only:

- chooses files;
- applies the `ImportFilter` UI filter (`C:DeckEditorPanel.java:1673-1706`);
- writes clipboard text to temp files;
- shows errors.

The engine importers take a **file path**, not a stream. A new UI has to write text to a temp file on the bridge side, or call the importer subclasses with a path.

**Importer dispatch is by extension**, using a case-insensitive `endsWith` (`E:mage/cards/decks/importer/DeckImporter.java:50-77`):

| Extension | Importer | Notes |
|---|---|---|
| `dec` | `DecDeckImporter` | plain text |
| `mwdeck` | `MWSDeckImporter` | Magic Workstation |
| `txt` | `TxtDeckImporter(haveSideboardSection(file))` | MTGO-like `N Name`. A line `//sideboard` or `SB: N Name` switches to the sideboard. If no such marker exists, the first empty line switches to the sideboard (`TxtDeckImporter.java:38-140`). |
| `dck` | `DckDeckImporter` | the XMage native format (below) |
| `dek` | `DekDeckImporter` | MTGO XML lines `<Cards Quantity=".." Sideboard="true/false" Name=".."/>` |
| `cod` | `CodDeckImporter` | Cockatrice XML |
| `o8d` | `O8dDeckImporter` | OCTGN XML |
| `json` | `MtgjsonDeckImporter` | MTGJSON deck |
| `draft` | `DraftLogImporter` | draft log: picks go to main |
| `mtga` | `MtgaImporter` | MTGA / moxfield / archidekt: `N Name (SET) num`, sections `Deck/Commander/Sideboard/...` |
| anything else | `null` | `importDeckFromFile` returns an **empty `DeckCardLists`**, not an error (`:83-90`) |

`.dck_info` does NOT match `dck` (it ends in `info`). Loading a `.dck_info` file through the Load button therefore produces an empty deck. Because no importer runs, no error message is shown either. See G5.

**PlainTextDeckImporter behaviour** (`PlainTextDeckImporter.java:31-90`):

- Lines are trimmed and passed to `readLine`.
- If `saveAutoFixedFile` is true and every line can be fixed and something changed, the file is **rewritten in place** with the fixed lines.
- If no cards are found, it appends "ERROR, unknown deck format, can't find any cards".
- Messages go to the caller's `errorMessages`.

**`.dck` grammar** (`DckDeckImporter.java:24-30`, `:139-200`):

- Card line regex: `(SB:)?\s*(\d*)\s*\[([^]:]+):([^]:]+)\]\s*(.*)\s*$`, i.e. `N [SET:NUM] Name`, with an `"SB: "` prefix for sideboard cards.
- Lookup is by set + number via `CardRepository.findCard(set, num, true)`.
  - If the found card's name differs from the file, or nothing is found, it falls back to `findPreferredCoreExpansionCard(name, set)`.
  - Night cards are rejected with an error.
  - Successful fixes are remembered and also applied to the LAYOUT lines.
- `NAME:<text>` and `AUTHOR:<text>` lines are read.
- `LAYOUT MAIN:(rows,cols)<settings>|([SET:NUM],[SET:NUM])(...)...` and `LAYOUT SIDEBOARD:...` lines store the grid layout.
- `#` starts a comment.

**Exporters** (`E:mage/cards/decks/DeckFormats.java:16-125`):

| `DeckFormats` enum | Exporter | Ext | Description string |
|---|---|---|---|
| `XMAGE` | `XmageDeckExporter` | `dck` | "XMage's deck format (*.dck)" |
| `XMAGE_INFO` | `XmageInfoDeckExporter` | `dck_info` | "XMage's deck format with information (*.dck_info)" |
| `MTG_ONLINE` | `MtgOnlineDeckExporter` | `dek` | "MTG Online's deck format (*.dek)" |
| `MTG_ARENA` | `MtgArenaDeckExporter` | `mtga` | "MTG Arena's deck format (*.mtga)" |

- `XmageDeckExporter` (`exporter/XmageDeckExporter.java`):
  - writes `NAME:`, then `AUTHOR:`;
  - writes main lines `%d [%s:%s] %s`, aggregated by `setCode+cardNumber`, in first-seen order;
  - writes sideboard lines with the same format behind an `"SB: "` prefix;
  - writes the `LAYOUT MAIN:` and `LAYOUT SIDEBOARD:` lines only when `cardLayout != null`.
- `XmageInfoDeckExporter` writes the same lines plus `" ;; <color> ;; <types> ;; <manaValue>"`.
- **`MtgOnlineDeckExporter` writes plain text** (`N Name`, a blank line, then the sideboard), not the XML that `DekDeckImporter` reads. A `.dek` export therefore does not round-trip (G6).

**Load** (button "Load", `:1488-1540`):

- File chooser filters: `*.dck` and `*.dck_info`. "All files" is off.
- Start folder: pref `lastDeckFolder` (`MageFrame.getPreferences()`).
- Runs `Deck.load(DeckImporter.importDeckFromFile(path, errors, saveAutoFixedFile=true), ignoreErrors=true, mockCards=true)`, shows errors, then `refreshDeck(useLayout=true, validate=true)`.
- Saves the canonical path of the *file* (not its folder) to `lastDeckFolder`.

**Save** (`:1414-1486`):

- Sets `deck.name` from the text field.
- Pre-fills the file name with the deck name.
- Shows an overwrite confirmation.
- Appends `.dck` unless the name ends in `.dck` or `.dck_info`.
- Builds `deck.prepareCardsOnlyDeck()`, adds `setCardLayout(deckArea.getCardLayout())` and `setSideboardLayout(...)`, and writes with `XMAGE` or `XMAGE_INFO`.
- An IOException shows "...Try ensuring that the selected directory is writable."
- Saves `lastDeckFolder`.

**Import** (`:779-894`) offers a choice of "From file", "From clipboard (new deck)" or "From clipboard (append cards)".

- **From file:**
  - Filter is `ImportFilter`: dec, mwdeck, txt, dek, cod, o8d, json, draft, mtga. **It excludes dck.**
  - Start folder: pref `lastImportFolder`.
  - Runs `DeckImporter.getDeckImporter(path)`. Null shows "Unknown deck format". Otherwise it runs `Deck.load(importer.importDeck(path, errors, true))`.
    - **Note:** this is the 1-argument `Deck.load`, meaning `ignoreErrors=false, mockCards=true`. An unknown card throws `GameException`, which is caught by the generic `catch(Exception)` and only logged (G7).
  - Then `refreshDeck(false, true)`. Saves `lastImportFolder`.
- **Clipboard (new deck)** uses `DeckImportClipboardDialog` (`C:mage/client/deckeditor/DeckImportClipboardDialog.java`):
  - The text area is pre-filled with a help header plus the current clipboard.
  - On Import, the header is stripped and the text trimmed.
  - If `MtgaImporter.isMTGA(text)` (`E:.../MtgaImporter.java:88-115`; the first line starts with deck/mainboard/sideboard/commander/maybeboard, or matches `N Name (SET) num`), the text goes to a temp `cbimportdeck*.mtga` file. Otherwise to a temp `cbimportdeck*.txt` file.
  - Then `loadDeck(tmp, false)`.
- **Clipboard (append):** same temp file, then `Deck.append(loaded, current)`, which copies the cards (`E:Deck.java:53-62`).

**Export** (`:896-968`) offers "To file" or "To clipboard".

- **To file:** the chooser filters are `DeckFormats.getFileFilters()`. The default extension is appended if missing. Writes with `DeckFormats.writeDeck(path, deck.prepareCardsOnlyDeck())`, which picks the format by extension. **No layout is written.** Pref `lastExportFolder`.
- **To clipboard:** a combobox of the 4 exporter descriptions (first one selected) and a text preview from `exporter.writeDeck(baos, deck.prepareCardsOnlyDeck())`. Copy puts it on the clipboard (`DeckExportClipboardDialog.java:29-85`).

**Deck to DeckCardLists** (`E:mage/cards/decks/Deck.java:173-186`, `prepareCardsOnlyDeck`):

- Sets `name`.
- Adds one `DeckCardInfo(card.getName(), card.getCardNumber(), card.getExpansionSetCode())` with amount 1 per physical card, to `cards` and to `sideboard`.
- No author, no layout.
- This is the exact payload of every `updateDeck`, `submitDeck` and `joinTable` call.
- **`DeckCardLists`** fields: `name`, `author`, `List<DeckCardInfo> cards`, `sideboard`, `DeckCardLayout cardLayout`, `sideboardLayout`.
- **`DeckCardInfo`** fields: `cardName`, `setCode`, `cardNumber` (a String), and `amount`, with a maximum of 99 enforced.

**DeckCardLists to Deck** (`Deck.load`, `Deck.java:77-122`):

- Each `DeckCardInfo` is expanded `amount` times.
- Lookup is by `findCard(setCode, cardNumber)`. **Name is ignored.**
- At most 2000 cards (`MAX_CARDS_PER_DECK`, `:25`).
- A missing card either throws `GameException("Card not found - name - set - num in deck ...")` or, when `ignoreErrors` is set, is skipped.
- The client always uses mock cards.

### 5.7 Deck legality panel (client-side only, no server call)

**There is no Session method for validation.** Legality is computed locally with the server plugin validator classes, which the client links against. These are `mage.deck.*` in `P:Mage.Deck.Constructed/src/mage/deck/`.

**When it runs** (`DeckEditorPanel.refreshDeck(useLayout, useDeckValidation)`, `:736-747`):

- The "Legality" button, which is visible in FREE mode only.
- Load, Import, New, Generate, and Add Land, all of which call `refreshDeck(..., true)`.
- Double-click moves **do not** revalidate.

**How** (`C:mage/client/deckeditor/DeckLegalityPanel.java`):

- If the deck contains mock cards, it is converted first with `Deck.load(deck.prepareCardsOnlyDeck(), true, false)`, which creates real cards.
- Each label then runs `validator.validate(deck)`.

**Labels, in order** (`initDeckLabels`):

- Standard, Pioneer, Modern, Legacy, Vintage, Pauper, Historic, Commander, Oathbreaker, Brawl, Frontier, HistoricalType2, PennyDreadfulCommander, EuropeanHighlander, CanadianHighlander. Each shows the validator's `getShortName()`.
- `EdhPowerLevelLegalityLabel`: "EDH Power Level: N", from `Commander.getEdhPowerLevel(deck, foundCards, info)`, with the top 25 hints in the tooltip.
- `BracketLegalityLabel` B1 through B5 (`C:mage/client/components/BracketLegalityLabel.java`). Per-level limits for Game Changers / two-card combos / mass land destruction / extra turns:
  - levels 1-2: 0/0/0/0
  - level 3: 3/0/0/3
  - levels 4-5: unlimited
  - Game Changers is a hard-coded name list. Combos come from the client resource `brackets/infinite-combos.txt`. MLD and extra turns are rule-text heuristics.
- A "Hide" button.

**Label states and colors** (`C:mage/client/components/LegalityLabel.java`):

| State | RGB |
|---|---|
| unknown | 174,174,174 |
| legal | 117,152,110 |
| partly legal (`validator.isPartlyValid()`) | 191,176,80 |
| not legal | 191,84,74 |

- The tooltip lists up to 20 sorted errors (`getErrorsListSorted(20)`).
- Clicking a label selects the offending cards in both grids by name (`label.selectCards()`, which returns the errors' `getCardName()`; `DeckEditorPanel.java:139-169`).

### 5.8 Add Land dialog (`C:mage/client/dialog/AddLandDialog.java`)

**Availability:** FREE, LIMITED_BUILDING and LIMITED_SIDEBOARD_BUILDING. Not available in SIDEBOARDING or VIEW.

**Set list** (`:47-106`):

- **Default set (non-FREE modes):** the first set in `deck.getExpansionSetCodes()` that has basic lands and no snow basics.
- Otherwise it looks at block sets. Note the bug at `:70-71`: it tests `blockSet.hasBasicLands()` but checks snow and takes the name from the deck's own `expansionInfo`.
- The combobox holds every `ExpansionRepository.getSetsWithBasicLandsByReleaseDate()` set, sorted alphabetically by name in a TreeSet. Snow-basic sets are excluded outside FREE mode.
- `"<Random lands>"` is added when there are more than 1 set. Because of TreeSet ordering it sorts first.
- If no sets are found, it throws "No set with basic land was found".

**Spinners:** Forest, Island, Mountain, Plains, Swamp, each with min 0 and default 0. Deck size defaults to 40. "Only full art lands" checkbox.

**"Suggest lands":** runs `DeckBuildUtils.landCountSuggestion(deckSize, deck.getMaindeckCards())` and fills the spinners in the order P, I, S, M, F (`E:mage/util/DeckBuildUtils.java:25`; `:478-487`).

**"Add lands"** (`:143-223`). For each basic, in the order Forest, Island, Mountain, Plains, Swamp:

- Build `CardCriteria`:
  - A specific set gives `setCodes(code)`. Random gives `ignoreSetsWithSnowLands()`.
  - In FREE mode with a snow-only set: `nameContains(name)`. Otherwise `name(name)`.
  - Always `rarities(LAND)`.
- If nothing is found, fall back to `name` + `LAND` + `setCodes("M15")`.
- Pick random printings, as mock cards, until N are added.
- With full art, only frame styles `BFZ/UGL/UNH/UST/ZEN_FULL_ART_BASIC` count. After 1000 consecutive misses it shows "Unable to add enough ...".
- Cards go into **main**, and the editor runs `refreshDeck(false, true)`.

### 5.9 Deck generator (FREE mode, `C:mage/client/deck/generator/*`)

`DeckGenerator.generateDeck()` (`DeckGenerator.java:43-81`):

- Shows the modal `DeckGeneratorDialog`.
- **Colors** come from `ColorsChooser`, using pref `newDeckGeneratorDeckColors` (default "u"). `X` means a random color.
- **Format/set** comes from `ConstructedFormats.getTypes(false)`, using pref `newDeckGeneratorSet`. An empty set list means all `ExpansionRepository` set codes.
- **Deck size** is one of 40/60/100, using pref `newDeckGeneratorDeckSize` (default "60"). It is only applied if a saved set pref exists.
- Checkboxes, each with its own pref:
  - Singleton
  - Artifacts
  - Non-basic lands
  - Colorless
  - Commander
  - Advanced, which unlocks the creature, non-creature and land percentages and the CMC curve (`DeckGeneratorCMC`)
- These prefs are listed at `C:mage/client/dialog/PreferencesDialog.java:266-278`.

The generator then:

- builds the deck from `CardCriteria` queries (creatures, non-creatures, and non-basic lands with `notSupertypes(BASIC)`) through `DeckGeneratorPool`;
- writes it to `<java.io.tmpdir>/Generated-Deck-<timestamp>.dck` with the XMAGE exporter;
- has the editor load it with `Deck.load(DeckImporter.importDeckFromFile(path, false), true, true)` (`DeckEditorPanel.java:1570-1586`).

Errors appear as "Error loading generated deck" or "Generator error".

### 5.10 Preferences used by the deck editor

All of these are purely client-side. None of them are sent to the server.

| Key | Default | Used for |
|---|---|---|
| `lastDeckFolder` (`MageFrame.getPreferences()`) | "" | Load/Save chooser dir; stores the last file's canonical path |
| `lastImportFolder` | "" | Import from file |
| `lastExportFolder` | "" | Export to file |
| `draftLimitedAutoSave` (`KEY_LIMITED_DECK_AUTO_SAVE`) | "true" | write `gamelogs/*_limited.dck` on LIMITED_BUILDING submit |
| `deckEditorSearchNames` / `Types` / `Rules` / `Unique` | true/true/true/false | search scope checkboxes |
| `deckEditorLastSort`, `deckEditorLastSeparateCreatures` | NONE, false | deck grid sort (`DragCardGrid.java:917-970`) |
| `editorHorizontalDividerLocationNormal` / `...Limited` | "" | selector/deck split, keyed by FREE vs other modes |
| `editorDeckAreaSettings` | "" | `DeckArea.Settings`: `main grid settings\|side grid settings\|dividerNormal\|dividerLimited` (`DeckArea.java:43-70`) |
| `newDeckGenerator*` | see 5.9 | generator |

### 5.11 Gotchas

- **G1.** `DeckUtil.construct` silently drops cards that are missing from the client DB. The deck sent back by autosave or submit then has a different name hash, and the server **wipes the deck** as cheating (`MatchPlayer.updateDeck`). The client card DB must match the server's.
- **G2.** Autosave (`updateDeck`) runs **every 1 s** while a timer is active. There is no autosave when `time == 0`. **At timeout the client closes the editor without submitting**; the server uses the last autosaved deck.
- **G3.** The autosave lambda references the `deck` parameter captured in `showDeckEditor`, while Submit uses the `this.deck` field. They differ only if `this.deck` was reassigned, which is possible in test mode via Load. Edits are in place otherwise.
- **G4.** Submit failure (`false`) leaves the editor open, but autosave is already stopped permanently. The error text arrives separately as `SHOW_USERMESSAGE` "Submit deck".
- **G5.** The Load dialog offers `*.dck_info`, but `DeckImporter.getDeckImporter` has no importer for it, so the result is a silently empty deck. Import-from-file excludes `.dck` entirely; use Load for it.
- **G6.** The MTGO `.dek` exporter writes plain text, while the `.dek` importer expects XML. They do not round-trip.
- **G7.** Import-from-file uses `Deck.load(list)` with `ignoreErrors=false`. A single unknown card aborts the import, and the only trace is a log line, with no dialog. Load, clipboard import and drag-and-drop use `ignoreErrors=true`.
- **G8.** `SessionImpl.submitDeck/updateDeck` null the layouts before sending. Layouts exist only in `.dck` files.
- **G9.** The Penny Dreadful checkbox does not trigger a refilter. The text-scope checkboxes also do not refilter. The "Types" text scope matches only sub- and supertypes. Deselecting all colors or all types means no filter, not an empty result.
- **G10.** "Hide" in the main deck grid moves the card to the sideboard, which changes the submitted deck.
- **G11.** `VIEW_LIMITED_DECK`'s `time` field is actually `requestsOpen` and must be ignored. Repeated `SIDEBOARD` callbacks (e.g. after reconnect) for an already-open editor with the same title only focus it. The timer is not reset.

---

Path conventions for this section: client paths are relative to the old client tree `Mage.Client/src/main/java/` (read-only copy at `/tmp/.../mage-src/Mage.Client/src/main/java`); engine/server paths are relative to the repo root (`Mage/`, `Mage.Common/`, `Mage.Server/`). Line numbers are from the current sources.

## 6. Draft panel

### 6.1 Callbacks and lifecycle

| Callback (`ClientCallbackMethod`) | objectId | data | Client handling |
|---|---|---|---|
| `START_DRAFT` | draftId | `TableClientMessage` (`currentTableId` = tableId, `playerId`) | `draftStarted()` → `MageFrame.showDraft(tableId, draftId)` (`mage/client/remote/CallbackClientImpl.java:494-498, 665-672`) |
| `DRAFT_INIT`, `DRAFT_PICK` | draftId | `DraftClientMessage{draftView, draftPickView}` | `MageFrame.getDraft(draftId)?.loadBooster(messageId, draftView, draftPickView)` (`CallbackClientImpl.java:505-513`). Same handler for both. Ignored if no panel registered. |
| `DRAFT_UPDATE` | draftId | `DraftClientMessage{draftView, draftPickView=null}` | `panel.updateDraft(draftView)` (`CallbackClientImpl.java:515-522`) |
| `DRAFT_OVER` | draftId | none | `MageFrame.removeDraft(draftId)` → closes the draft pane (`CallbackClientImpl.java:500-503`, `mage/client/MageFrame.java:1716-1722`) |
| `TOURNAMENT_INIT` | tournamentId | `TournamentView` | explicitly ignored (`CallbackClientImpl.java:524-526`) |
| `TOURNAMENT_UPDATE`, `TOURNAMENT_OVER` | | | not handled (fall to `default`, `CallbackClientImpl.java:533-536`; marked "unused on client" in `Mage.Common/src/main/java/mage/interfaces/callback/ClientCallbackMethod.java:24-26`) |

All callback types above are `ClientCallbackType.TABLE_CHANGE` (`ClientCallbackMethod.java:23-38`), i.e. NOT "can come in any order" and NOT "ignore on outdated": the generic out-of-order filter in `CallbackClientImpl.java:87-113` processes them even when their messageId is older than the newest seen, and records their messageId. Outdated boosters are filtered by DraftPanel itself (6.3).

Server sources (for reference): `DRAFT_INIT` from `DraftSession.init()` with `timeout = draft.getPickTimeout(playerId)` (remaining seconds of current pick, or full time before first pick) (`Mage.Server/src/main/java/mage/server/draft/DraftSession.java:41-58`); `DRAFT_UPDATE` with `draftPickView=null` (`DraftSession.java:60-71`); `DRAFT_PICK` only while the player is picking (`DraftSession.java:81-93`); `START_DRAFT` from `TableController.java:784` and on reconnect `User.java:463` (followed by `init()`+`update()` and a forced booster re-send, `User.java:461-474`).

**Opening** (`MageFrame.showDraft`, `mage/client/MageFrame.java:850-856`): always creates a NEW `DraftPane` (no de-duplication by draftId, unlike tournaments), adds it to the desktop, calls `DraftPane.showDraft(tableId, draftId)` and makes it the active pane. `DraftPane.showDraft` sets title `"Draft - " + draftId` (`mage/client/draft/DraftPane.java:46-51`) and calls `DraftPanel.showDraft(draftId)`:

`DraftPanel.showDraft` (`mage/client/draft/DraftPanel.java:184-198`):

1. stores draftId, registers panel in static map `MageFrame.DRAFTS` (`MageFrame.addDraft`, `MageFrame.java:1724-1726`) — this map is what routes DRAFT_* callbacks;
2. calls `SessionHandler.joinDraft(draftId)` → `session.joinDraft(draftId)` → `server.draftJoin(draftId, sessionId)` (`mage/client/SessionHandler.java:311-313`, `Mage.Common/src/main/java/mage/remote/SessionImpl.java:1161-1173`). If it returns false, the pane is closed via `hideDraft()` (map entry is NOT removed);
3. creates the draft logger (6.8).

`joinDraft` is mandatory: server-side `DraftController.join` marks the player joined and the draft only starts when all players joined (`Mage.Server/src/main/java/mage/server/draft/DraftController.java:92-102, 130-140`); `startDraft` then sends `DRAFT_INIT` to every session.

**Closing**:

- `DRAFT_OVER` → `MageFrame.removeDraft(draftId)`: removes from `DRAFTS`, then `DraftPanel.hideDraft()` walks up to the `DraftPane` and calls `removeDraft()` → `DraftPanel.cleanUp()` (stops & clears countdown/protection timers, clears picks and booster grids) + `removeFrame()` (`DraftPanel.java:156-173, 516-524`, `DraftPane.java:58-61`). DRAFT_OVER is also sent to a player that was replaced by a bot (`DraftController.java:111-121`).
- On connection loss, `MageFrame.hideGames()` removes all `DraftPane`s (but does not clear `DRAFTS`) (`MageFrame.java:1352-1366`, called from disconnect handler `MageFrame.java:1767`).
- The pane has no "close window" button; leaving is only via "Quit Tournament" (6.7).
- After the draft ends, the server moves the tournament to construction and sends `CONSTRUCT` (`Mage.Server/src/main/java/mage/server/tournament/TournamentSession.java:80` → `User.ccConstruct`) which opens the deck editor in `LIMITED_BUILDING` mode (`CallbackClientImpl.java:486-492, 718-720`) — see section 5. Before that the server calls `DraftPlayer.prepareDeck()` (`Mage.Server/src/main/java/mage/server/TableController.java:973-982`): every picked card that is NOT in the player's last-sent hidden set is moved from sideboard to main deck (`Mage/src/main/java/mage/game/draft/DraftPlayer.java:48-61`). So "hidden" cards start in the sideboard of the limited deck.

### 6.2 Data views

- `DraftView` (`Mage.Common/src/main/java/mage/view/DraftView.java`): `setNames`, `setCodes` (per booster; for cube: cube name/code repeated `numberBoosters` times), `boosterNum` (1-based pack), `cardNum` (1-based pick), `isCube`, `players` (player names in seat order). `getBoosterInfo(i)` = `"error"` if index out of range or sizes mismatch; cube → set name; else `"<CODE> - <Name>"` (`DraftView.java:28-62`).
- `DraftPickView` (`Mage.Common/src/main/java/mage/view/DraftPickView.java:25-31`): `booster: SimpleCardsView`, `picks: SimpleCardsView` (ALL picked cards, i.e. the deck's sideboard — hidden cards included), `picking: boolean`, `timeout: int` seconds (0 = unlimited), `pickSuggests: List<DraftPickSuggest>` (empty unless picking).
- `SimpleCardsView` = `LinkedHashMap<UUID, SimpleCardView>` (order = server order) with `SimpleCardView{id, expansionSetCode, cardNumber, usesVariousArt, gameObject}` (`Mage.Common/src/main/java/mage/view/SimpleCardsView.java:15-24`, `SimpleCardView.java`).
- `DraftPickSuggest{cardId, info, source, rank}` (`Mage/src/main/java/mage/game/draft/DraftPickSuggest.java:15-18`).

Card rendering: `CardsViewUtil.convertSimple(SimpleCardsView)` looks every card up in the local card DB by `CardRepository.instance.findCard(setCode, cardNumber)` and builds a mock `CardView`; cards not found in the local DB are SILENTLY DROPPED from the display (`mage/client/util/CardsViewUtil.java:16-28`). A web UI must resolve (setCode, cardNumber) itself (e.g. through a bridge/card DB lookup); the pick/mark calls only need the `SimpleCardView.id`.

### 6.3 `loadBooster` (DRAFT_INIT / DRAFT_PICK) — exact algorithm (`DraftPanel.java:365-467`)

1. **Outdated filter**: `newPack = draftView.boosterNum`, `newPick = draftView.cardNum`. If `newPack < lastBoosterPackNo || (newPack == lastBoosterPackNo && newPick <= lastBoosterPickNo)` → log a warning and return (nothing shown, no timer change, no confirm). Only when `draftPickView.booster` is non-empty are `lastBoosterPackNo/PickNo` updated to (newPack,newPick) (`:370-385`). Rationale (comment `:366-369`): the server re-sends an unconfirmed booster every 2 s (`BOOSTER_LOADING_INTERVAL_SECS = 2`, `Mage/src/main/java/mage/game/draft/DraftImpl.java:36, 391-400, 424-467`), and messages may arrive out of order.
2. `packNo = newPack; pickNo = newPick; setCodes = draftView.setCodes` (`:390-392`).
3. Draft log: `logLastPick(draftPickView)` (6.8).
4. Picks area: `loadCardsToPickedCardsArea(draftPickView.picks)` (6.5).
5. Registers (once) the picks-area listener (popup menu, 6.6) and the booster listener (pick/mark, 6.4) (`:399-413, 419-438`).
6. Booster area: `boosterView = convertSimple(draftPickView.booster)`; for each `pickSuggest` whose cardId is in the booster, adds a card icon `CardIconType.DRAFT_PICK_SUGGEST` with text = `String.valueOf(rank)` and hint `"Suggested pick #<rank> by <source>: <info>"` (`:352-363, 416-418`; icon def `Mage/src/main/java/mage/abilities/icon/CardIconType.java:43`). `draftBooster.loadBooster(boosterView, bigCard)`.
7. `setMessage("Pick a card")` (bottom label) — set even if the booster is empty (e.g. DRAFT_INIT before boosters are dealt). If the app window is not focused: tray message `"Pick the next card."` + tray icon blink (`:440-444`).
8. **Timer** (`:446-455`): `newTimeout = draftPickView.timeout`. Only if `pickNo != timeoutPickNo || newTimeout < timeout` (i.e. new pick, or a re-send that would SHORTEN the timer; never lengthen it for the same pick): `timeoutPickNo = pickNo; countdown.stop(); timeout = newTimeout; setTimeout(timeout); if (timeout != 0) countdown.start()`.
9. **Confirm + click protection** (`:457-466`): if the booster grid is non-empty: `SessionHandler.setBoosterLoaded(draftId)` (→ `server.draftSetBoosterLoaded`, `SessionImpl.java:1069-1080`; stops server re-sends for this booster). Then if `pickNo != protectionPickNo && !protectionTimer.isRunning()`: `protectionPickNo = pickNo; protectionTimer.restart()`.

Important: on reconnect the server marks the booster "not loaded" and re-sends it (`Mage.Server/src/main/java/mage/server/User.java:468-473`), so the client must confirm every newly displayed booster or it will keep receiving it every 2 s.

### 6.4 Picking and marking (`DraftGrid` + `DraftPanel`)

Booster grid = `DraftGrid` (`mage/client/draft/DraftGrid.java`).

- Mouse events: `MageActionCallback.mouseClicked` fires `CARD_CLICK` or `CARD_DOUBLE_CLICK` for left OR right button (and popup trigger) (`mage/client/plugins/adapters/MageActionCallback.java:119-140`). A double click therefore always produces a single click first (→ a mark) and then a double click (→ a pick).
- `DraftGrid` listener (`DraftGrid.java:46-86`):
  - `CARD_DOUBLE_CLICK` AND `parentPanel.isAllowedToPick()` (protection timer not running) → fire `DRAFT_PICK_CARD`, hide card popup, play `OnDraftSelect.wav`.
  - otherwise (single click, or double click during protection) → unselect previously marked card, fire `DRAFT_MARK_CARD`, visually select clicked card (`setSelected(true)`).
- Click protection: `PROTECTION_CLICKS_TIMEOUT_MS = 1500` ms after a new non-empty booster is shown (100 ms in server test mode, `SessionHandler.isTestMode()`), double clicks only mark (`DraftPanel.java:53, 149-153, 512-514`).
- `DRAFT_MARK_CARD` → `SessionHandler.sendCardMark(draftId, card.id)` → `server.sendDraftCardMark(draftId, sessionId, cardId)` — fire-and-forget, return value ignored (`DraftPanel.java:431-435`, `SessionHandler.java:319-321`, `SessionImpl.java:1055-1066`). Server stores it as the player's marked card only if the player is still picking and the card is in the current booster (`Mage/src/main/java/mage/game/draft/DraftImpl.java:233-259`). The marked card is what the server auto-picks on timeout (priority: marked card → first suggestion → rarest card, `DraftImpl.java:191-218`).
- `DRAFT_PICK_CARD` → `view = SessionHandler.sendCardPick(draftId, card.id, cardsHidden)` (synchronous; `cardsHidden` = the full current hidden-card id set, 6.6) (`DraftPanel.java:421-430`, `SessionImpl.java:1041-1052` → `server.sendDraftCardPick`). If `view != null`: reload picks area from `view.picks`, clear the booster grid (`EMPTY_VIEW`), hide open popups, `setMessage("Waiting for other players")`. If null: nothing changes (booster stays).
  - Server answer (`DraftSession.sendCardPick`, `Mage.Server/src/main/java/mage/server/draft/DraftSession.java:105-119`): accepted → `DraftPickView(snapshot, 0)`; rejected because the player already picked (e.g. late click after auto-pick) → current snapshot (picks without the rejected card); else null. The server replaces its stored hidden set with the sent set on every accepted pick (`DraftPlayer.java:67-76`; `null` = keep — the auto-pick passes null).
- There is NO client-side auto-pick: when the countdown reaches 0 the client only shows `00:00`; the server auto-picks and the next `DRAFT_PICK` arrives.

Sounds: `OnDraftSelect.wav` on a successful double-click pick (`DraftGrid.java:74`) and in `DraftGrid.loadBooster` when a non-empty booster replaces a non-empty grid (`DraftGrid.java:98-106`); both in the "draft sounds" group gated by pref `soundsDraftOn` (default `"true"`) (`mage/client/util/audio/AudioManager.java:196-201, 301`). Files under `sounds/` (`mage/client/constants/Constants.java:90`).

Booster layout (`DraftGrid.java:114-161`): order exactly as received (no sorting — comment `:144-146`); grid of up to 3 rows sized to fit; cards rendered via card plugin.

### 6.5 Picks area

`draftPicks` is a `CardsList` with sort setting `SortSettingDraft` (`DraftPanel.java:127`):

- prefs: `draftSortBy` (default `"Color"`), `draftSortIndex` (default `"1"`), `draftSortAscending` (default `"1"`), `draftPilesToggle` (default `"true"`) (`mage/client/deckeditor/SortSettingDraft.java:19-21`, `SortSetting.java:22-35`, keys `mage/client/dialog/PreferencesDialog.java:283-286`).
- Sort-by options (combo, `Constants.SortBy`): Card Type, Casting Cost, Color, Color Identity, Name, Rarity, Unsorted, EDH Power Level (`mage/client/constants/Constants.java:119-127`). Cards are first sorted by name then (stable) by the chosen comparator; with "Piles" on, a new column starts whenever the comparator category changes and each column gets a count label `"<n> <category>"` (`mage/client/cards/CardsList.java:302-360`).
- View toggle card view / list (table) view persisted as pref `draftView` = `"cardView"`|`"listView"` (default `cardView`) (`CardsList.java:146-157, 642-658`). In list view sort/piles controls are disabled. Count labels: total, creatures, lands (`CardsList.java:176`).
- Bug to reproduce or knowingly fix: `SortSetting.setPilesToggle` writes the piles value into the *ascending* pref key (`SortSetting.java:52-55`), so the piles toggle is not persisted.

`loadCardsToPickedCardsArea(picks)` (`DraftPanel.java:469-477`): stores `pickedCards = picks`; adds every pick whose id is not in `cardsHidden` to `pickedCardsShown` (never removes); renders `pickedCardsShown`.

### 6.6 Hidden cards

- Right-click on a picked card → popup `"Hide this card"` → `cardsHidden.add(id)`, remove from shown, re-render (`DraftPanel.java:553-571`).
- Right-click on empty picks area → popup `"F9 - Show all hidden cards"`; also global key F9 (`WHEN_IN_FOCUSED_WINDOW`) → move all hidden back to shown, clear `cardsHidden` (`DraftPanel.java:530-551, 573-580`).
- Hiding is client-local until the next pick: the full `cardsHidden` set is sent with each `sendCardPick` (6.4). Changes after the last pick of the draft are never sent. Server effect: see 6.1 (non-hidden picks go to main deck).

### 6.7 Header / info area and Quit

Static texts: timer field initially `"WAITING"` (red), message `"Waiting start of the draft..."`, `"Card #123"` placeholder (`DraftPanel.java:727-738, 783`).

`updateDraft(draftView)` (DRAFT_UPDATE) (`DraftPanel.java:200-247`):

- Pack 1..3 text fields: if `setNames.size() != 3` all three show `"Random Boosters"`, else `getBoosterInfo(0..2)`. Checkboxes "done": pack1 checked if `boosterNum > 1`, pack2 if `> 2`, pack3 if `> 3`.
- `labelCardNumber = "Card #" + cardNum`; updates `packNo`, `pickNo`, `setCodes`; writes log header (once).
- Table image `/draft/table_left.png` if `boosterNum` odd else `/draft/table_right.png` (passing direction).
- Player names laid around the table: N players, `right = N/2`, `left = N - right`; player i (1-based in `draftView.players` order) goes to left column top→bottom for i ≤ left, else right column bottom→top (`tablePosition = 9 + right - (i - left)`), max 16 (`DraftPanel.java:285-346`).

`setTimeout(s)` display (`DraftPanel.java:479-510`): `MM:SS` (two-digit minutes unless ≥10). Color: red if `s <= 10`, orange `rgb(255,160,60)` if `s <= 30`, else theme text color. Sound `OnCountdown1.wav` when `s == 6` and the booster grid is non-empty. Countdown is a 1 s Swing timer decrementing `timeout`, stops at 0 (`DraftPanel.java:138-147`). Note: unlimited time (`timeout == 0`) displays `00:00` in red and never ticks.

Quit button `"Quit Tournament"` (`DraftPanel.java:715, 1094-1100`): shows a UserRequestDialog title `"Confirm quit tournament"`, message `"Are you sure you want to quit the draft tournament?"`, button1 `"No"` (no action), button2 `"Yes"` → `PlayerAction.CLIENT_QUIT_DRAFT_TOURNAMENT` with `tournamentId = draftId` (the DRAFT id, not the tournament id). Handler: `SessionHandler.quitDraft(draftId)` (→ `server.draftQuit(draftId, sessionId)`, `SessionImpl.java:1426-1436`) then `MageFrame.removeDraft(draftId)` (`MageFrame.java:1825-1828`). Server replaces the player with a draft bot.

### 6.8 Draft log file (`DraftPickLogger`)

- Enabled by pref `draftLogAutoSave` (default `"true"`; Preferences checkbox `cbDraftLogAutoSave`) (`DraftPanel.java:619-622`, `PreferencesDialog.java:79, 3015, 3457`).
- File: `gamelogs/Draft_<yyyyMMdd_HHmmss>_<draftId>.draft` relative to the client working dir; directory created; file truncated at creation (`DraftPanel.java:191-197`, `mage/client/draft/DraftPickLogger.java:24-35`).
- Header written on the first `updateDraft` only (`DraftPickLogger.java:42-58`):

  ```text
  Event #: <draftId>
  Time:    <M/d/yyyy h:mm:ss a>
  Players:
      <name>        (one line per player, 4 spaces)
  <blank>
  ```

- Per pick (`DraftPickLogger.java:60-73`): if `pickNo == 1` first `"------ <SETCODE> ------\n\n"`; then `"Pack <p> pick <n>:\n"`, one line per booster card (`"--> "` prefix for the picked card name, else 4 spaces), blank line.
- Because the client never learns which card was auto-picked, it logs the PREVIOUS booster when the next booster arrives: the last element of `draftPickView.picks` is taken as the last pick, logged with `pickNo - 1` against the cached previous booster names (only if that booster had >1 card); a booster with exactly 1 card is logged immediately with its own `pickNo` (`DraftPanel.java:582-606`). Set code = `setCodes[packNo-1]` or `"   "` (`:608-617`). Card names come from the local card DB (`:644-650`). Known quirk: the pack number used for the deferred log entry is the NEW booster's pack, so the last pick of a pack is logged under the next pack number with pick = 0.

## 7. Tournament panel

### 7.1 Opening / callbacks

| Callback | objectId | data | Handling |
|---|---|---|---|
| `START_TOURNAMENT` | tournamentId | `TableClientMessage` (`currentTableId`, `playerId`) | `MageFrame.showTournament(tableId, tournamentId)` + sound `OnTournamentStart.wav` ("other sounds", pref `soundsOtherOn`, default true) (`CallbackClientImpl.java:141-145, 674-682`, `AudioManager.java:238-243, 305`) |
| `SHOW_TOURNAMENT` | tournamentId | `TableClientMessage` (`currentTableId`) | `MageFrame.showTournament(tableId, tournamentId)`, no sound (`CallbackClientImpl.java:152-156, 687-694`) |

`SHOW_TOURNAMENT` is the server's answer to `watchTable(roomId, tableId)` on a tournament table (lobby "Show" button, `mage/client/table/TablesPanel.java:472-477, 514-518`; server `Mage.Server/src/main/java/mage/server/TableController.java:540`). `START_TOURNAMENT` is sent at tournament start (`TableController.java:765`) and again on reconnect (`User.java:441`).

`MageFrame.showTournament` (`MageFrame.java:868-891`): reuses an existing `TournamentPane` whose `getTournamentId()` equals tournamentId; otherwise creates one, adds it, `TournamentPane.showTournament(tableId, tournamentId)` (title `"Tournament " + tournamentId`, `mage/client/tournament/TournamentPane.java:20-26`). Either way the pane is activated.

`TournamentPanel.showTournament(tournamentId)` (`mage/client/tournament/TournamentPanel.java:166-179`):

1. `chatId = SessionHandler.getTournamentChatId(tournamentId)` (→ `server.chatFindByTournament`, `SessionImpl.java:915-926`);
2. `SessionHandler.joinTournament(tournamentId)` (→ `server.tournamentJoin`, `SessionImpl.java:1176-1188`);
3. if join returned true AND chatId present: chat panel `connect(chatId)` (→ `SessionHandler.joinChat(chatId)` and register in `MageFrame` chat map, `mage/client/chat/ChatPanelBasic.java:153-158`), start polling, show; else `hideTournament()` (close).

`joinTournament` is REQUIRED for participants: server `TournamentController.join` creates the player's `TournamentSession`, marks the player joined, broadcasts `"<name> has joined the tournament"` to the tournament chat, and the tournament only starts once every human player has joined (`Mage.Server/src/main/java/mage/server/tournament/TournamentController.java:137-198`). For non-participants (watchers via SHOW_TOURNAMENT) and re-opens it is a no-op (`:139-150`).

Chat: `ChatPanelBasic` with `ChatType.TOURNAMENT`, view mode `NONE` (`TournamentPanel.java:74-75`). On the first incoming chat message, the client injects a local info line (user `""`, type `USER_INFO`, color BLUE): `"On this panel you can see the players, their state and the results of the games of the tournament. Also you can chat with the competitors of the tournament."` (`CallbackClientImpl.java:193-196, 625-628`). Server chat sound `PlayerQuitTournament` → `OnPlayerQuitTournament.wav` (`CallbackClientImpl.java:182-184`).

### 7.2 Polling

- `UpdateTournamentTask` (SwingWorker) loop: `publish(SessionHandler.getTournament(tournamentId)); sleep 2 s` until cancelled (`TournamentPanel.java:599-638`). `SessionHandler.getTournament` → `session.getTournament` → `server.tournamentFindById`; on `MageRemoteException` returns null (`SessionHandler.java:215-222`, `SessionImpl.java:900-912`).
- `process()` uses only the FIRST view of each published batch (`view.get(0)`); a null view is ignored by `update()` (`TournamentPanel.java:621-626, 203-206`).
- Start: `startTasks()` (only if session exists and no running task) is called from `showTournament` and from `TournamentPane.activated()`; stop: `stopTasks()` (cancel) from `TournamentPane.deactivated()`, `cleanUp()`, `hideTournament()` (`TournamentPanel.java:274-287`, `TournamentPane.java:83-92`). So polling runs ONLY while the tournament pane is the active (top-most) pane.
- In Archmage the bridge runs this loop while the panel watches topic `tournament:<tournamentId>` (see 2.2). A `null` view keeps the last one, as `update()` does. A view whose only change is `serverTime` is not pushed: the UI runs the clocks on from when the view arrived.

### 7.3 Display (`update(TournamentView)`, `TournamentPanel.java:203-272`)

`TournamentView` fields (`Mage.Common/src/main/java/mage/view/TournamentView.java:36-66`): `tournamentName` (options name), `tournamentType` (= `options.tournamentType` + `" / " + matchOptions.deckType` if not limited + `" <n> rounds"` if numberRounds > 0), `tournamentState` (string), `startTime`, `endTime` (nullable), `stepStartTime`, `serverTime` (server `now` at view creation), `constructionTime` (seconds), `watchingAllowed`, `rounds`, `players` (sorted by points DESC, `TournamentPlayerView.compareTo`), `runningInfo` (`"booster/card: <b>/<c>"` while Drafting; `"running single game match"` for single-game tourneys; else `""`).

First update only (`firstInitDone`): pane title → `"Tournament [<name>]"`; fields Name, Type, Start time (`DateFormat.getDateTimeInstance()` default locale format); End time = `"running..."`.

Every update:

- State field: `"Constructing"` → `"Constructing (<h:mm:ss left>)"` where left = `constructionTime - (serverTime - stepStartTime)/1000` seconds (`Format.getDuration`, format `h:mm:ss`, `mage/client/util/Format.java:33-49`); `"Dueling"` / `"Drafting"` → `"<state> (<h:mm:ss elapsed since stepStartTime, by serverTime>)"`; other → raw state. Empty parentheses if `stepStartTime` null. If `runningInfo` non-empty append `", " + runningInfo`. Times use server-side `serverTime`, not the client clock; values only advance per poll (every 2 s).
- End time: replaced by formatted `endTime` once it becomes non-null.
- Players table and matches table reloaded.
- `btnQuitTournament` visible only if `endTime == null` and the player row whose `name` equals `SessionHandler.getUserName()` exists and has not quit (`hasQuit() == false`); hidden by default (`TournamentPanel.java:63, 259-270`).

**Players table** (`TournamentPlayersTableModel`, `TournamentPanel.java:531-596`), columns: `Loc` (flag icon from `flagName`, tooltip country name; empty → `"world"`; icon resource `/flags/<code>.png`, `mage/client/util/gui/countryBox/CountryCellRenderer.java:15-25`), `Player Name`, `State`, `Points`, `Results`, `History`. Default widths `{30,150,150,60,400,100}`; widths/order persisted in prefs `tournamentPlayerPanelColumnWidth` / `tournamentPlayerPanelColumnSort` (`TournamentPanel.java:41, 67-69`, `PreferencesDialog.java:187-188`). Row values from `TournamentPlayerView` (`Mage.Common/src/main/java/mage/view/TournamentPlayerView.java:23-37`): `state` = `TournamentPlayerState` text (Joined, Drafting, Constructing, Dueling, Sideboarding, Waiting for next round, Eliminated, Canceled, Finished — `Mage/src/main/java/mage/constants/TournamentPlayerState.java:9-17`) + `" (<stateInfo>)"` if any + disconnect info; `quit = !isInTournament`; `history` and `flagName` from the player's `UserData`. Not editable, no sorter.

**Matches table** (`mage/client/table/TournamentMatchesTableModel.java:15-112`), one row per game of every round (rounds flattened in order; `RoundView` adds finished `GameInfo`s then still-running games, `Mage.Common/src/main/java/mage/view/RoundView.java:28-38`). Visible columns: `Round Number`, `Players` (`"<p1> - <p2>"`), `State` (`"Dueling (h:mm:ss)"` / `"Finished (h:mm:ss)"` or GameInfo state), `Result` (winner text), `Action`; hidden model columns 5/6/7 = tableId, matchId, gameId. `Action` = `"Watch"` iff `watchingAllowed && state.startsWith("Dueling")`, else `""` (replay commented out). Default widths `{60,140,140,400,80}`; persisted in `tournamentMatchPanelColumnWidth` / `tournamentMatchPanelColumnSort` (`TournamentPanel.java:42, 71-72`, `PreferencesDialog.java:189-190`).

- Watch button (`TablesButtonColumn` on the Action column): row identified by search id `"<tableId>;<TournamentGameView.toString()>"`; if state starts with `"Dueling"` and action text is `"Watch"` → `SessionHandler.watchTournamentTable(tableId)` (→ `server.roomWatchTournament(sessionId, tableId)`, `SessionImpl.java:798-810`). The server then answers with a `WATCHGAME` callback (handled by the game screen flow) (`TournamentPanel.java:77-103`).

Layout persistence: split-pane divider locations in prefs `tournamentPanelDividerLocation1/2`, restored only if the desktop size equals saved `KEY_MAGE_PANEL_LAST_SIZE` (`TournamentPanel.java:138-164`). Defaults: vertical split (players/matches) at 230 px, resize weight 0.5; chat on the right (`:449-471`).

### 7.4 Buttons / closing

- `Close Window` → `hideTournament()`: stop polling, chat `cleanUp()` (→ `SessionHandler.leaveChat(chatId)` and unregister, `ChatPanelBasic.java:107-110, 160-165`), save dividers and column prefs, then `TournamentPane.removeTournament()` (which calls `cleanUp()` again — chat is left twice) and removes the frame (`TournamentPanel.java:185-201, 490-492`, `TournamentPane.java:33-36`). Closing does NOT quit the tournament; it can be reopened via lobby "Show" (SHOW_TOURNAMENT).
- `Quit Tournament` → UserRequestDialog: title `"Confirm quit tournament"`, message `"Are you sure you want to quit the tournament?"`, button1 `"No"` (null action), button2 `"Yes"` → `PlayerAction.CLIENT_QUIT_TOURNAMENT`, `tournamentId` set (`TournamentPanel.java:494-500`). Handler: `SessionHandler.quitTournament(tournamentId)` → `server.tournamentQuit(tournamentId, sessionId)` (`MageFrame.java:1822-1824`, `SessionImpl.java:1411-1423`). The panel stays open; the button disappears on the next poll once the player is marked quit.
- On connection loss all `TournamentPane`s are removed (`MageFrame.java:1363-1366`).
- `TournamentPlayerPanel` (`mage/client/table/TournamentPlayerPanel.java`) is NOT part of this panel; it is the per-seat player-type row in `NewTournamentDialog` (section 3).

---

## 8. Chat (lobby, table waiting, tournament; the game chat is covered by the in-game spec)

### 8.1 Chat lifecycle

Each chat view is bound to a `chatId`. Two calls manage the binding:

- `ChatPanelBasic.connect(chatId)` (`mage/client/chat/ChatPanelBasic.java:153-158`) calls `session.joinChat(chatId)` (`server.chatJoin(chatId, sessionId, userName)`, `SessionImpl.java:1083-1096`). If that returns true, the panel is registered in `MageFrame.chats[chatId]`.
- `cleanUp()` (`:107-110`) → `disconnect()` (`:160-165`) calls `session.leaveChat(chatId)` (`chatLeave`) and unregisters the panel.

Where the chat ids come from:

| Chat | chatId call | Connected when | Left when |
|---|---|---|---|
| Lobby ("Talk" tab) | `getRoomChatId(roomId)` → `chatFindByRoom` | `TablesPanel.showTables` (2.1) | `hideTables` / disconnect; also `doClientDisconnect` clears it (`MageFrame.java:1868-1878`) |
| Table waiting dialog | `getTableChatId(tableId)` → `chatFindByTable` | `TableWaitingDialog.showDialog` | `doClose` |
| Tournament panel | `getTournamentChatId(tournamentId)` | `TournamentPanel.showTournament` (section 7) | panel close |
| Draft | none: the draft panel has no chat | | |

**Incoming messages** arrive as `CHATMESSAGE` callbacks with `objectId = chatId` and data `ChatMessage{username, message, time, turnInfo, color, messageType, soundToPlay}` (`Mage.Common/src/main/java/mage/view/ChatMessage.java`). Routing is described in 12.2. A message for a chatId with no registered panel is **dropped**.

### 8.2 Sending

`ChatPanelBasic.handleKeyTyped` (`:398-415`) runs on Enter:

1. If the text is longer than `MAX_CHAT_MESSAGE_SIZE` = 500 characters (`Mage.Common/src/main/java/mage/constants/Constants.java:46`), show the warning "Can't send too long message" (title "Chat") and keep the text.
2. Send to the parent chat's id if `parentChatRef` is set (game only), otherwise to its own id: `SessionHandler.sendChatMessage(chatId, text)`.
3. Clear the input. Empty text is still sent; the server ignores it.

`SessionHandler.sendChatMessage` (`SessionHandler.java:378-384`):

- If `LocalCommands.handleLocalCommands(chatId, text)` returns true, nothing goes to the server (8.4).
- Otherwise: `session.sendChatMessage(chatId, text)` → `server.chatSendMessage(chatId, userName, message)` (`SessionImpl.java:1113-1125`).

**Server-side commands.** These are handled by `ChatManagerImpl`, so the client passes them through unchanged. The command list (`Mage.Server/src/main/java/mage/server/ChatManagerImpl.java:204-214`) is:

- `\history`, `\h [user]`
- `\me`
- `\list`, `\l`
- `\whisper`, `\w <user> <text>`
- `\card <name>`
- `[Card Name]`
- `\ignore`, `\unignore` (the client intercepts these first)

The server truncates messages longer than 500 characters (`:165-167`). Whispers come back as `WHISPER_FROM` to the receiver and `WHISPER_TO` to the sender.

### 8.3 Rendering

Every chat is an HTML append-only pane. `receiveMessage(username, message, time, turnInfo, messageType, color)` (`ChatPanelBasic.java:217-287`):

1. **Prefix.** If `time != null`: timestamp color `#CCCC33`, formatted with Java `DateFormat.getTimeInstance(SHORT)` (`:31`), plus `", " + turnInfo` when present, plus `": "`.
2. **Colors** (`:37-57`):

   | messageType | name color | text color | separator |
   |---|---|---|---|
   | `STATUS` | `#FFCC33` | `#FFCC33` | `" "` |
   | `USER_INFO` | `Yellow` | `Yellow` | `" "` |
   | others (TALK, WHISPER_*, GAME) | `#7FFFD4` if username == my name, else `#FF7F50` | `White` | `": "` |

   Then `color == ORANGE` → text color "Orange", and `color == YELLOW` → text color "Yellow". The other `MessageColor` values have no effect.
3. **Whisper relabeling:**

   - `WHISPER_FROM`: the name is shown as `"Whisper from <name>"`. If the sender is **myself** and the text starts with `profanity 0|1|2` (case-insensitive), save pref `gameUseProfanityFilter` to that level. This is how the profanity filter is configured: whisper yourself.
   - `WHISPER_TO`: the name is shown as `"Whisper to <name>"`.

4. **Profanity filter**, pref `gameUseProfanityFilter`, default `"0"` (off):
   - It applies only to TALK and WHISPER_*. USER_INFO, GAME and STATUS are never filtered.
   - Card-name spans `<font bgcolor=orange...</font>` are removed before testing.
   - Level 1 uses the first regex; level 2 also uses the stricter regex (`:166-214`). The patterns must be copied verbatim.
   - Clean message → normal rendering.
   - Level 1 hit: the name is rendered in black, then the message in small black text, then `"Profanity detected.  Type: /w <me> profanity 0' to turn the filter off"`.
   - Level 2 hit: only `"<name>: Profanity detected.  To make it less strict, type: /w <me> profanity 1"`.
5. The message text goes through `ManaSymbols.replaceSymbolsWithHTML(message, CHAT)`: `{X}` mana tokens become inline symbol images (section 10).
6. The message HTML from the server is trusted and rendered as HTML: card names arrive as `<font bgcolor=orange ...>` spans with hover popups. The web UI must render HTML, but should sanitize it while keeping the same visual result.

**Split view in the lobby** (`mage/client/chat/ChatPanelSeparated.java:39-79`; `mage/client/table/PlayersChatPanel.java:85, 263, 279`):

- TALK, WHISPER_TO, WHISPER_FROM and USER_INFO go to the "Talk" tab.
- STATUS and GAME go to the "System" tab, with the same colors and timestamp.

The table-waiting and tournament chats are a single pane.

**Start message.** The first message received by a panel (`isStartMessageDone == false`) first injects a client-generated USER_INFO message, without a timestamp (`CallbackClientImpl.java:568-635`):

- Lobby (`ChatType.TABLES`):
  - `Download card images by using the "Images" main menu.`
  - `Download icons and symbols by using the "Symbols" main menu.`
  - `\list - show a list of available chat commands.`
  - `IgnoreList.usage(serverHost)`
  - `Type \w yourUserName profanity 0 (or 1 or 2) to turn off/on the profanity filter`
- Tournament: `"On this panel you can see the players, their state and the results of the games of the tournament. Also you can chat with the competitors of the tournament."`
- Table waiting dialog (DEFAULT type): nothing.

**Sounds on chat messages** (`CallbackClientImpl.java:176-191`), only if the panel exists:

| `soundToPlay` | Sound file |
|---|---|
| `PlayerLeft` | `OnPlayerLeft.wav` |
| `PlayerQuitTournament` | `OnPlayerQuitTournament.wav` |
| `PlayerSubmittedDeck` | `OnPlayerSubmittedDeck.wav` |
| `PlayerWhispered` | `OnPlayerWhispered.wav` |

All are in the "other" group (pref `soundsOtherOn`; `mage/client/util/audio/AudioManager.java`).

### 8.4 Ignore list (client-side, per server host)

- **Storage:** Preferences node `ignoreListString/<serverHost>`, key = username, value = `"true"` (`mage/client/preference/MagePreferences.java:118-147`). Max 500 entries (`mage/client/util/IgnoreList.java:20`).
- **Local commands** (`mage/client/chat/LocalCommands.java:33-66`). The first token is `/ignore`, `\ignore`, `/unignore` or `\unignore`. The rest of the text, space-joined, is the target.

  | Input | Response text (always wrapped in `<font color=yellow>`) |
  |---|---|
  | `\ignore` (no name) | `Current ignore list on <host> (total: N): [a, b]` (sorted) |
  | `\ignore` with a full list | `Your ignore list is too big (max 500), remove a user to be able to add a new one.` |
  | `\ignore <name>`, already ignored | `<name> is already on your ignore list on <host>` |
  | `\ignore <name>` | `Added <name> to your ignore list on <host> (total: N)` |
  | `\unignore` (no name) | the usage text (`IgnoreList.java:15-18, 25-28`) |
  | `\unignore <name>`, success | `Removed <name> from your ignore list on <host> (total: N)` |
  | `\unignore <name>`, not on the list | `No such user "<name>" on your ignore list on <host> (total: N)` |

  The response is injected locally as a fake `CHATMESSAGE` callback on the same chatId: `ChatMessage("", text, now, null, BLUE)`, so type TALK with no sound (`LocalCommands.java:68-73`).
- **Effects:**
  - Incoming `CHATMESSAGE` with a non-null username, type TALK or WHISPER_FROM, from an ignored user is dropped (`CallbackClientImpl.java:166-172`).
  - Lobby rows whose Owner/Players string equals an ignored name are hidden, and the filter is re-applied right away on add/remove (2.5).
  - The list is sent as `MatchOptions.bannedUsers` when creating tables and tournaments. The server then refuses joins from those users.
- Names match exactly and case-sensitively.

---

## 9. Preferences: what affects the server vs what is visual only

Storage and conventions are described in 0. The Preferences dialog (`mage/client/dialog/PreferencesDialog.java`) has these tabs: Main, My Avatar, GUI Size, GUI Theme, GUI Images, Game - Phases & Priority, Game - Hotkeys, Sounds, Network (`:1257-2949`).

### 9.1 When the server is told

| Trigger | Call | Notes |
|---|---|---|
| Login (connectStart) | `connectSetUserData(sessionId, PreferencesDialog.getUserData(), clientVersion, connection.userIdStr)` | 1.4 |
| Preferences **Save** button (`:2996-3138`) | 1. write every control to prefs and the cache; 2. `GUISizeHelper.refreshGUIAndCards(true)`; 3. `session.updatePreferencesForServer(getUserData())` → `connectSetUserData(sessionId, userData, null, null)` (`SessionImpl.java:1729-1742`, a **no-op if not connected**); 4. `prefs.flush()` | On a flush failure: UserRequestDialog "Error" / "Error: couldn't save preferences. Please try once again." [OK] |
| Clicking an avatar (My Avatar tab) | `setSelectedId(id)`, then `updatePreferencesForServer(getUserData())` **immediately**, without Save (`:4005-4012`) | |
| "Exit" button | nothing is saved and nothing is sent | |

The server stores the whole `UserData` object (`Mage.Server/.../Session.java:423-444`), so every update must send **all** fields (1.4), not a diff.

**In-game toggles.** The in-game menu toggles mana auto-payment, "use first mana ability" and "allow requests to show hand". They write the prefs and send a `PlayerAction` (`MANA_AUTO_PAYMENT_ON/OFF`, `MANA_AUTO_PAYMENT_RESTRICTED_ON/OFF`, `USE_FIRST_MANA_ABILITY_ON/OFF`, `PERMISSION_REQUESTS_ALLOWED_ON/OFF`) instead of UserData (`mage/client/game/PlayAreaPanel.java:243, 258, 273, 424`). These are out of scope here, but the same pref keys are shared.

### 9.2 Server-affecting preferences

These are exactly the `UserData` fields in 1.4. Tab locations:

- **Main tab:**
  - `gameAllowRequestShowHandCards`, `gameConfirmEmptyManaPool`, `gameAskMoveToGraveORder`;
  - `autoTargetLevel`, a combo with indexes 0/1/2.
  - The rest of the Main tab is client-only (9.3).
- **My Avatar tab:** `selectedId` (10..32). `flagName` is set only in the Connect dialog (`connectFlag`).
- **Game - Phases & Priority tab:**
  - 14 phase checkboxes `*You` / `*Others` stored as `"on"`/`"off"`;
  - `stopDeclareAttacksStep`, `stopDeclareBlockersStepWithAny`, `stopDeclareBlockersStepWithZero`, `stopOnAllMainPhases`, `stopOnAllEndPhases`, `stopOnNewStackObjects`;
  - `passPriorityCast`, `passPriorityActivation`, `autoOrderTrigger`, `useSameSettingsForSameReplacementEffects`.
- **In-game only:** `gameManaAutopayment`, `gameManaAutopaymentOnlyOne`, `useFirstManaAbility`.

### 9.3 Client-only preferences (no server effect)

Grouped by purpose. All of these are local to the UI. The web UI may store them differently, but anything that changes **what is sent** is listed in 9.2 or noted here.

| Group | Keys (default) | Used by |
|---|---|---|
| Connection / account | `serverAddress`, `serverPort`, `<host>/userName`, `<host>/password`, `<host>/email`, `autoConnect` ("false"), `connectFlag` ("world"; **sent** as flagName), `restoreSessionsListString/<host>/<user>` (**sent** as restoreSessionId), `ignoreListString/<host>` (**sent** as bannedUsers) | 1.x, 8.4 |
| Logs / autosave | `gameLogAutoSave` ("true"): GameEndDialog writes `gamelogs/<yyyyMMdd_HHmmss>_<gameType>_<gameId>.html`. `draftLogAutoSave` ("true"): draft log (section 6). `draftLimitedAutoSave` ("true"): on `submitDeck` in LIMITED_BUILDING, write `gamelogs/<yyyyMMdd_HHmmss>_limited.dck` (`SessionHandler.java:257-281`). `gameLogJsonAutoSave` ("true"): **read once at app start** (`SessionHandler.java:46`), so changing it needs a restart. | |
| Main tab visuals | `tooltipDelay`, `showCardName`, `showFullImagePath`, `nonLandPermanentsInOnePile`, `showPlayerNamesPermanently`, `displayLiveOnAvatar` | in-game |
| GUI size | `gui*Size` sliders | rendering |
| Theme | `themeSelection` | rendering |
| Images | `cardImagesUseDefault`, `cardImagesPath`, `cardImagesSaveToZip`, `cardImagesPreferredImageLaguage`, `backgroundImage*`, `battlefieldImage*`, `cardRendering*` | section 10 |
| Sounds | `soundsOn`, `soundsDraftOn`, `soundsSkipButtonsOn`, `soundsOtherOn` (all "true"), `soundsMatchMusicOn`, `soundsMatchMusicPath` | AudioManager / MusicPlayer |
| Proxy | `proxyType`, `proxyAddress`, `proxyPort`, `proxyUsername`, `proxyRemember`, `proxyPassword`: **dead**, never sent (1.3) | |
| Hotkeys | `controlConfirm`, `controlCancelSkip`, `controlNextTurn`, `controlEndStep`, `controlSkipStep`, `controlMainStep`, `controlYourTurn`, `controlSkipStack`, `controlPriorEnd`, `controlToggleMacro`, `controlSwitchChat` (+ `_modifier`) | in-game |
| Layout | `tablePanel*`, `userPanel*`, `tableWaitingPanel*`, `tournamentPanel*`, divider locations, deck editor / draft sort and view keys | UI |
| Dialog profiles | `newTable*`, `newTournament*`, `newTablePasswordJoin`, `lastDeckFolder`, `newDeckGenerator*` | 2.8, 3.x, 5 |
| Misc | `settingsVersion`, `newsPageLastVersion`, `newsPageCookiesV2`, `gameUseProfanityFilter` ("0") | |

---

## 10. Card images & symbols

Path conventions in this section:

- `C:` = old client, relative to `Mage.Client/src/main/java/`
- `E:` = engine repo (`/home/jacob/Documents/repos/x-archmage/`), relative to repo root

The old client never gets images from the XMage server. Images are downloaded on demand (menu "Download images" / "Download symbols") from third-party sites into a local folder. At render time the folder is looked up by **file name only**, using the image fields of `CardView`. A new web UI can skip the disk cache and build Scryfall URLs from the same `CardView` fields. Sections 10.3–10.6 give the exact rules.

In Archmage the bridge applies these rules and keeps the disk cache. The UI asks it for `GET /img/card?name=&set=&number=&imageNumber=&version=` (optionally `w`/`h` for a resampled PNG). A found image is served with `Cache-Control: public, max-age=31536000, immutable`. A card with no image is a `404` with `Cache-Control: max-age=3600`, and the bridge remembers the miss (negative cache) for the same hour, so neither side asks Scryfall again meanwhile.

### 10.1 Image-relevant `CardView` fields (wire contract)

All of these are serialized in every `CardView` the server sends (including `PermanentView`, `secondCardFace`, `PermanentView.original`):

| Field | Declared at | Meaning for images |
|---|---|---|
| `expansionSetCode` | `E: Mage.Common/src/main/java/mage/view/SimpleCardView.java:18` | XMage set code, upper case (for example `"M10"`, `"XMAGE"` for helper images). The tokens set code is the token's set, not the card's. |
| `cardNumber` | `SimpleCardView.java:19` | Collector number in XMage format (`"34*"`, `"265+a"`, `"103a"`). **`""` or `"0"` means "token-like image"**: tokens, emblems, planes, dungeons, face-down. |
| `usesVariousArt` | `SimpleCardView.java:20` | If true, the file name includes the collector number (several arts with the same name in one set). |
| `imageFileName` | `CardView.java:97` | Overrides the name used for the image (face-down `"Morph"`, `"Manifest"`, `"Face Down"`, `"Foretell"`, `"Copy"`…). `""` means use `name`. |
| `imageNumber` | `CardView.java:98` | Picks one of several token images with the same name in one set (`tokens-database.txt` column 3). `0` means none. |
| `name` | — | Image name when `imageFileName` is empty. |
| `alternateName` | `CardView.java:108` | Name of the other side (DFC back, flip side, meld result, face-down real name). Used for the "alternate" hover image. |
| `secondCardFace` | `CardView.java:102` | Full `CardView` of the back face (DFC/MDFC/meld/transformable token/face-down for controller). Has its own image fields. |
| `transformed` | `CardView.java:103` | Permanent is on its back side. The server already sends the back-side `name`. |
| `flipCard` | `CardView.java:105` | Kamigawa flip card. |
| `faceDown` | `CardView.java:106` | Face-down. Image info is replaced (see 10.4.6). |
| `isToken` | `CardView.java:94` | Informational. **The client image lookup does NOT use it** (it uses `cardNumber`, see 10.3). |
| `mageObjectType` | `CardView.java:90` | `CARD`, `PERMANENT`, `TOKEN`, `SPELL`, `EMBLEM`, `DUNGEON`, `PLANE`, `DESIGNATION`, … `isUseTokensRepository()` is true for TOKEN/DUNGEON/EMBLEM/COMMANDER/DESIGNATION/PLANE/ABILITY_STACK_FROM_TOKEN (`E: Mage/src/main/java/mage/constants/MageObjectType.java:46-58`). It is used only by the debug/info path helper (`C: org/mage/plugins/card/utils/CardImageUtils.java:163`). |

`PermanentView.original` (`E: Mage.Common/src/main/java/mage/view/PermanentView.java:27,58-69`) is the card before transforms or copy effects. It is `null` for an opponent's face-down card. The client uses it to switch sides and to show "copy of" hints (`C: org/mage/card/arcane/CardPanel.java:973-1007`, `C: mage/client/plugins/adapters/MageActionCallback.java:724-745`).

### 10.2 On-disk layout (old client)

- Root: `KEY_CARD_IMAGES_USE_DEFAULT` (`"cardImagesUseDefault"`, default `"true"`). If true, the root is `plugins/images` relative to the working directory (`C: mage/client/constants/Constants.java:98`). Otherwise the root is `KEY_CARD_IMAGES_PATH` (`"cardImagesPath"`). See `CardImageUtils.getImagesDir()` (`C: org/mage/plugins/card/utils/CardImageUtils.java:51-71`; preference keys at `C: mage/client/dialog/PreferencesDialog.java:83-86`).
- Zip mode: `KEY_CARD_IMAGES_SAVE_TO_ZIP` (`"cardImagesSaveToZip"`, default `"false"`, `PreferencesDialog.java:3713-3715`). Zip mode uses TrueVFS, so a `.zip` is a virtual directory.
- Cards: `<root>/<SET>/<file>` or, in zip mode, `<root>/<SET>.zip/<SET>/<file>` (`CardImageUtils.java:110-118`).
- Tokens, emblems, planes, dungeons and helper images: `<root>/TOK/<SET>/<file>` or `<root>/TOK.zip/<SET>/<file>` (`CardImageUtils.java:87-95,120-122`).
- `<SET>` is the upper-cased `expansionSetCode`. **`CON` is renamed to `COX`** because Windows reserves the name (`CardImageUtils.java:78-85`).
- Default images: `<root>/default/cardback.jpg`. This file is the fallback for every missing token image (`CardImageUtils.java:73-76`; `C: org/mage/plugins/card/dl/sources/DirectLinksForDownload.java:24-28`).
- Temporary files and the Scryfall bulk cache: `<root>/downloading/` (`CardImageUtils.java:198`).
- File name (`CardImageUtils.buildImagePathToCardOrToken`, `CardImageUtils.java:124-144`):
  - `name' = prepareCardNameForFile(name)`. This replaces `//` with `-` and removes `\ / : * ? " < > |` (`CardImageUtils.java:35-49`). For example, `"Fire // Ice"` becomes `"Fire - Ice"`.
  - `suffix = imageNumber != 0 ? " " + imageNumber : ""`
  - If `usesVariousArt` is true: `name' + suffix + "." + collectorIdAsFileName + ".full.jpg"`. `collectorIdAsFileName` replaces `*` and `★` with `star` (`C: org/mage/plugins/card/images/CardDownloadData.java:94-99`).
  - Otherwise: `name' + suffix + ".full.jpg"`.
  - Examples: `M10/Lightning Bolt.full.jpg`, `UNH/Forest.140.full.jpg`, `TOK/AVR/Human 1.full.jpg`, `TOK/XMAGE/Morph 2.full.jpg`, `TOK/PCA/Plane - Bant.full.jpg`, `TOK/BFZ/Emblem Gideon.full.jpg`.
- `FACE/<SET>/<name>.jpg` (`CardImageUtils.java:194-196`) is legacy and unused.

### 10.3 Runtime lookup: `CardView` to image (exact algorithm)

`ImageCache.getKey` (`C: org/mage/plugins/card/images/ImageCache.java:235-246`) builds the key `imageFileName' + "#" + expansionSetCode + "#" + imageNumber + "#" + cardNumber + "#" + size [+ "#usesVariousArt"]`:

- `imageFileName' = (imageFileName.isEmpty() ? name : imageFileName).replace(" Token", "")`
- `name` is `card.getName()` for the current side (`getCardImageOriginal`, line 173) or `card.getAlternateName()` for the other side (`getCardImageAlternate`, line 180).

`ImageCache.createCardOrTokenImage` (`ImageCache.java:49-110`) parses the key back:

1. If `cardNumber` is `"null"`, it becomes `"0"` (lines 62-64).
2. **If `cardNumber` is empty or `"0"`, the object is a TOKEN** (line 69):
   - First try `TOK/<SET>/<name>[ N].full.jpg` (lines 75-77).
   - Then a "token from card" fallback (lines 82-87). It is a bug and a no-op: it rebuilds the path from `info` instead of `tempInfo`.
   - Then `default/cardback.jpg` (lines 90-93).
3. Otherwise the object is a CARD at `<SET>/<name>….full.jpg` (line 96). Cards have no fallback; a missing file means no image, and the renderer draws a text-only card.
4. Corners are rounded to `max(4, round(width*0.11))` (lines 125-152). Purely visual.

Note that `buildImagePathToCardView` (`CardImageUtils.java:152-192`) uses a slightly different rule: `mageObjectType.isUseTokensRepository() || set == "XMAGE"`, and the result is overridden to "card" if `cardNumber` is not empty. It is used only for the info text in card popups (`C: mage/client/util/gui/GuiDisplayUtil.java:421`).

**Rule for the new UI:**

```text
isTokenImage = cardNumber == "" || cardNumber == "0"
imgName      = (imageFileName != "" ? imageFileName : name).replace(" Token", "")
```

`name` is the side to show:

- `name` gives the face currently in play. A transformed permanent already carries the back-face name.
- `alternateName` or `secondCardFace` gives the hover "other side".

### 10.4 How each object kind fills the image fields (server side)

#### 10.4.1 Normal cards

`expansionSetCode`, `cardNumber`, `imageFileName`, `imageNumber` and `usesVariousArt` are copied from the card (`E: Mage.Common/src/main/java/mage/view/CardView.java:334-339`). The client resolves them to `<SET>/<name>.full.jpg`, which is Scryfall `/cards/<set>/<number>`.

#### 10.4.2 Double-faced, MDFC, transform, meld

- Back faces go in `secondCardFace` and `alternateName` (`CardView.java:545-580`):
  - `PermanentCard.getOtherFace()`
  - `DoubleFacedCard.getRightHalfCard()`
  - `getSecondCardFace()`
  - `getMeldsToCard()`
  - `PermanentToken.getOtherFace()`
- The back face has **the same set code and collector number as the front** and a different `name`. The download service builds second-side entries from `CardInfo.getDoubleFacedSecondSideName()` with the same set and number, and `isSecondSide = true` (`C: org/mage/plugins/card/images/DownloadPicturesService.java:639-651`). On disk it is stored as `<SET>/<BackName>.full.jpg`.
- Meld results are their own DB entries with their own set and number. They are "night cards" that are also meld cards and are downloaded as normal cards (`DownloadPicturesService.java:604-605`).
- Transformed permanents: the server sends `transformed=true` with the back-face `name`. `PermanentView.original` holds the front (`PermanentView.java:58-83`).
- Scryfall mapping: a back face is `face=back`, or `card_faces[1].image_uris` from the card JSON (see 10.5.2).

#### 10.4.3 Flip cards (Kamigawa)

- The flipped side is stored under the flip name with the same set and number (`DownloadPicturesService.java:623-637`).
- Scryfall has one image for both halves, and the client stores that same image under both names (`C: org/mage/plugins/card/dl/sources/ScryfallApiCard.java:64-87`).
- The new UI should use the card's single image and rotate it 180° for the flipped side. Rotation is a renderer concern of the in-game spec.

#### 10.4.4 Split, aftermath, adventure, omen and other "spell option" cards

- One physical card, so one image at set/number.
- A split `name` is `"Left // Right"`, and the file name becomes `"Left - Right.full.jpg"`.
- `CardScanner` also stores the left and right halves as separate `CardInfo` rows (`E: Mage/src/main/java/mage/cards/repository/CardScanner.java:73-77`). They get their own downloads under the half names, resolved through the Scryfall bulk face index (`C: org/mage/plugins/card/dl/sources/ScryfallImageSource.java:824-863`).
- Scryfall names adventures `"A // B"`. The client renames them to the first face (`ScryfallApiCard.java:57-62`).

#### 10.4.5 Tokens

- On creation, `TokenImpl.generateTokenInfo` picks the image (`E: Mage/src/main/java/mage/game/permanent/token/TokenImpl.java:154-205`, applied at `:298-312`).
  - Token copied from a card (embalm, eternalize and similar): `cardNumber` is not empty, so the card image of the source set and name is used (`TokenImpl.java:161-163`).
  - Copy of a token: the set code and image number are kept (`:166-172`).
  - Otherwise: `TokenRepository.findPreferredTokenInfoForClass(className, sourceSetCode)`. This takes a random entry among the token class's entries in the source card's set, or from any set (`E: Mage/src/main/java/mage/cards/repository/TokenRepository.java:371-399`).
  - Fallback: set `XMAGE`, name `"Unknown"`, number 0 (`:204`). It has no download link, so the client shows the card back.
- The engine sets only `expansionSetCode` and `imageNumber`. `cardNumber` stays `""`. The token `name` is for example `"Goblin Token"`, and the client strips `" Token"`.
- The transformable token back face is chosen the same way (`TokenImpl.java:306-312`).

#### 10.4.6 Face-down (morph, manifest, cloak, disguise, foretell, manual face-down)

- `BecomesFaceDownCreatureEffect` sets: set `XMAGE`, `cardNumber "0"`, `imageFileName` set to one of `"Morph"`, `"Manifest"`, `"Cloak"`, `"Disguise"` or `"Face Down"`, and `imageNumber` (`E: Mage/src/main/java/mage/abilities/effects/common/continuous/BecomesFaceDownCreatureEffect.java:252,328-360`).
- The `imageNumber` is chosen with `new Random(objectId.getLeastSignificantBits())`, which makes it stable for each object (`TokenRepository.java:407-427`).
- `CardView.fillEmptyWithImageInfo` (`CardView.java:1084-1171`) clears all characteristics and keeps the image info only if the set is `XMAGE`. With no image it falls back to `"Foretell"` for foretold cards (`:1146-1158`) or `"Face Down"` (`:1162-1169`).
- The `name` shown is `CardUtil.getCardNameForGUI(realNameOrEmpty, imageFileName)`, which gives `"Morph: Real Name"` for the controller and `"Morph"` for others (`E: Mage/src/main/java/mage/util/CardUtil.java:2547-2555`; `CardView.java:356-364`). The image still uses `imageFileName`, not `name`.
- For the controller, or after the game ends, `secondCardFace` is the real card and `transformable=true` (`CardView.java:380-385`).

#### 10.4.7 Emblems

- `Emblem.setSourceObjectAndInitImage`: `TokenRepository.findPreferredTokenInfoForClass(emblemClass, sourceSet)`, then `cardNumber ""`, `imageFileName ""`, `usesVariousArt false`, plus `imageNumber` (`E: Mage/src/main/java/mage/game/command/Emblem.java:62-81`).
- The `CardView(EmblemView)` copy is at `CardView.java:893-915`.
- The name is `"Emblem <X>"`, for example `TOK/BFZ/Emblem Gideon.full.jpg`.
- XMage helper emblems use XMAGE images (`XmageHelperEmblem`, `TheRingEmblem`, `RadiationEmblem`).

#### 10.4.8 Planes

- Chosen by class (`E: Mage/src/main/java/mage/game/command/Plane.java:72`).
- `CardView(PlaneView)` sets `cardNumber ""`, `imageFileName ""`, `imageNumber 0`, `rotate=true` (`CardView.java:940-962`).
- The name is `"Plane - <X>"`, for example `TOK/PCA/Plane - Bant.full.jpg`.

#### 10.4.9 Dungeons

- `Dungeon.java:191` and `CardView(DungeonView)` set `cardNumber ""` (`CardView.java:917-938`).
- The name is the dungeon name, for example `TOK/AFR/Tomb of Annihilation.full.jpg`.

#### 10.4.10 Designations (Monarch, City's Blessing, Speed, …)

- `CardView(Designation, StackAbility)` copies the designation's set, number and imageFileName (`CardView.java:964-985`).
- They are XMAGE helper tokens (`Speed.java:26`).

#### 10.4.11 Deck editor and draft cards

- These are `CardView`s built from `CardInfo` via `MockCard`.
- They carry DB set and number values, so the rules are the same as for normal cards.

### 10.5 Download sources

Image download sources, in the order the dialog lists them (`DownloadPicturesService.DownloadSources`, `C: org/mage/plugins/card/images/DownloadPicturesService.java:102-127`):

| Enum | Label | Class | Image size |
|---|---|---|---|
| WIZARDS | "1. wizards.com - low quality, cards only" | `WizardCardsImageSource` (scrapes `https://gatherer.wizards.com/Pages/Search/Default.aspx?...`, `/Pages/Card/Details.aspx?multiverseid=`) | — |
| SCRYFALL_BIG | "2a. scryfall.com - BIG: high quality (~15 GB)" | `ScryfallImageSource` | `large` |
| SCRYFALL_NORM | "2b. scryfall.com - normal: good quality (~10 GB)" — **default in the combo box** (`:270`) | `ScryfallImageSourceNormal` | `normal` |
| SCRYFALL_SMALL | "2c. scryfall.com - small …" | `ScryfallImageSourceSmall` | `small` |
| GRAB_BAG | "3. GrabBag - unofficial STAR WARS + Arena Tutorial cards" | `GrabbagImageSource` (imgur, sends a `Referer` header) | — |
| COPYPASTE | "4. Experimental - copy and paste image URLs" | `CopyPasteImageSource` | — |

Gotcha: the combo box selects SCRYFALL_NORM, but `selectedSource` is initialised to `ScryfallImageSource.getInstance()` (BIG) until the user changes the combo (`DownloadPicturesService.java:270-271`).

Other download settings:

- Download threads: options 10 down to 1, default 5 (`:76,286-287`).
- Language combo default: preference `KEY_CARD_IMAGES_PREF_LANGUAGE` (`"cardImagesPreferredImageLaguage"`, default `"en"`; `C: mage/client/dialog/PreferencesDialog.java:661-663`).

#### 10.5.1 What is downloaded (`prepareMissingCards`, `DownloadPicturesService.java:595-720`)

- Card list: `CardRepository.findCards(new CardCriteria().nightCard(null))`, all rows including night cards (`:327-329`).
- Each row with a non-empty number other than `"0"` and a non-empty set gets:
  - the main side, if it is not a night card or if it is a meld card;
  - the flip side, if any;
  - the DFC second side, if any (`:602-652`).
- Plus **every** `TokenRepository` entry, as `CardDownloadData(name, setCode, "0", false, imageNumber)` with `isToken=true` (`:663-671`).
- A file counts as missing if any of these hold (`:676-711`):
  - it does not exist;
  - it is smaller than 6 KB;
  - it is smaller than 8 KB and does not decode.
- The temporary file is `<root>/downloading/<name>-<hash>.jpg`. It is then copied to the final path (`:1023-1100`).

#### 10.5.2 Scryfall URL generation (`ScryfallImageSource.innerGenerateURL`, `ScryfallImageSource.java:93-175`)

Language map, CardLanguage to Scryfall code (`:76-91`): ENGLISH=`en`, SPANISH=`es`, FRENCH=`fr`, GERMAN=`de`, ITALIAN=`it`, PORTUGUESE=`pt`, JAPANESE=`ja`, KOREAN=`ko`, RUSSIAN=`ru`, CHINES_SIMPLE=`zhs`, CHINES_TRADITION=`zht`.

Set code: `findScryfallSetCode(x) = x.toLowerCase()` (`ScryfallImageSupportCards.java:812-814`). Token sets are also just lower-cased (`ScryfallImageSource.java:1031-1038`). In this fork there is **no** XMage-to-Scryfall set code remap table.

Collector numbers are converted XMage to Scryfall by suffix only (`ScryfallApiCard.java:150-176`):

- trailing `*` → `★`
- trailing `+` → `†`
- trailing `Ph` → `Φ`

The reverse mapping is used when reading Scryfall data.

URL selection order:

1. A URL prepared earlier from bulk data or the back-face JSON lookup is used as is (`:94-97`).
2. **Token**: `ScryfallImageSupportTokens.findTokenLink(set, name, imageNumber)`. The key is `SET/Name` when `imageNumber == 0`, otherwise `SET/Name/N` (`ScryfallImageSupportTokens.java:3283-3286`).
   - The map has about 2,770 hard-coded entries (`ScryfallImageSupportTokens.java:16-3270`). Most look like `https://api.scryfall.com/cards/t<set>/<n>/en?format=image`. Planes look like `https://api.scryfall.com/cards/opca/<n>/en?format=image`.
   - It includes all `XMAGE/<name>/<n>` helper links from `TokenRepository.prepareScryfallDownloadList()` (`TokenRepository.java:228-242`, list at `:249-362`).
   - Two helper images, Face Down and Helper Emblem, are a Wikimedia card back: `https://upload.wikimedia.org/wikipedia/en/a/aa/Magic_the_gathering-card_back.jpg`.
   - **A token with no entry gets no image.** The token language is fixed at `/en` inside the links.
3. **Card direct link**: `ScryfallImageSupportCards.findDirectDownloadLink(set, name, number)`. It looks up the key `SET/Name/Number` first, then `SET/Name` (`ScryfallImageSupportCards.java:820-840`). The map has 101 entries in this fork (`:657-810`), mostly fake-DFC back faces such as `SLD/Name/1544b` → `https://api.scryfall.com/cards/sld/1544/en?format=image&face=back`, plus `SOI/Tamiyo's Journal/265+a..e`.
   - `isApiLink(link)` is true when the link does not end in `.jpg`/`.png` and has no `format=image` (`:862-864`). In that case the URL is `link + lang + "?format=image"`. If the link ends with `/`, the fallback is `link-without-trailing-slash + "?format=image"` (`ScryfallImageSource.java:124-130`).
   - If the link contains `/?format=image`, the language is inserted before `?` (`:135-138`).
4. A **second side** (back face) that was not prepared earlier returns no URL and is logged (`:145-150`).
5. **Default card URL**:
   - Primary: `https://api.scryfall.com/cards/<set lower>/<cn>/<lang>?format=image`
   - Fallback: `https://api.scryfall.com/cards/<set lower>/<cn>?format=image&include_variations=true` (`:156-172`)

Bulk-data optimisation (`:52-70,283-298,344-563,565-868`):

- Enabled by default. Disable with the JVM property `-Dxmage.scryfallEnableBulkData=false`.
- Fetches `https://api.scryfall.com/bulk-data/all-cards`, reads `jsonl_download_uri`, downloads it gzip-compressed to `<root>/downloading/scryfall_bulk_cards.jsonl.gz`, and unpacks it to `scryfall_bulk_cards.jsonl`.
- The file is reused for 7 days.
- Each card is indexed by `name/set/collector_number/lang` and by `name/set/collector_number/` (default language). Every `card_faces[i]` is also indexed under its face name.
- Lookup tries the requested language, then `en`, then the default language (`:629-671`).
- The resulting direct `cards.scryfall.io` URLs are fetched with no rate-limit pause.
- Token API links are also resolved to direct links through a bulk index keyed by `set/number/lang` (`:594-620,740-797`).
- Each bulk row is normalised by `prepareCompatibleData()` (`ScryfallApiCard.java:43-148`):
  - adventure and flip cards are renamed to the first face name;
  - `reversible_card` layouts are handled;
  - non-ASCII names are normalised with `CardNameUtil.normalizeCardName`;
  - collector numbers are mapped from Scryfall to XMage format.

Back faces without bulk data (`getFaceImageUrl`, `:192-280`):

- GET the JSON `https://api.scryfall.com/cards/<set>/<cn>/<lang>`, falling back to `…/<set>/<cn>` for non-English.
- Take `card_faces[isSecondSide ? 1 : 0].image_uris.large`.
- **Always `large`, whatever the source size.**

Rate limiting and HTTP:

- `doPause` sleeps 300 ms under a global lock before each request that is not to `scryfall.io` (`:50,999-1029`).
- HTTP 429 stops the whole download immediately. `Retry-After` is reported (`DownloadPicturesService.java:1180-1190`).
- The download is cancelled after 50 errors or after 300 consecutive network failures (`:72-73`).
- Every request sends `User-Agent: XMage/<version> build: <buildTime>` (`C: mage/client/remote/XmageURLConnection.java:157-164`).
- Timeouts: 10 s connect, 60 s read (`:46-47`).
- The proxy code exists but is disabled: `PreferencesDialog.NETWORK_ENABLE_PROXY_SUPPORT = false` (`PreferencesDialog.java:54`; `XmageURLConnection.java:118-148`). Image downloads never use the proxy preferences.

#### 10.5.3 Recommended direct mapping for a new UI (equivalent to the old behaviour)

Inputs are `CardView` fields, using the side being displayed.

```text
set  = expansionSetCode.toLowerCase()
cn   = xmageToScryfallNumber(cardNumber)        // */+/Ph suffix rule
lang = scryfall code of the image-language preference (default "en")

if cardNumber in ("", "0"):                     // token, emblem, plane, dungeon, face-down, helper
    key = expansionSetCode + "/" + imgName + (imageNumber != 0 ? "/" + imageNumber : "")
    url = SCRYFALL_TOKENS[key]                  // port ScryfallImageSupportTokens + TokenRepository XMAGE list
    if url missing: show card back
elif DIRECT_LINKS has "SET/name/cardNumber" or "SET/name":
    apply the 10.5.2 step-3 rules
elif showing the back face of a DFC/MDFC (name != front name, same set/number):
    https://api.scryfall.com/cards/{set}/{cn}/{lang}?format=image&face=back
else:
    https://api.scryfall.com/cards/{set}/{cn}/{lang}?format=image[&version=large|normal|small]
    fallback: https://api.scryfall.com/cards/{set}/{cn}?format=image&include_variations=true
```

How "back face" is detected in the old client:

- The `CardView` came from `secondCardFace`, or
- it is a `PermanentView` with `transformed=true`, or
- the hover "alternate" image was requested with `alternateName`.

The image is found under the back-face name with the front's set and number. Flip-card sides and meld results are **not** `face=back`:

- the flip side uses the same single image;
- a meld result has its own number.

#### 10.5.4 Symbols (mana and set icons)

Symbol downloads run from `CardPluginImpl.downloadSymbols` (`C: org/mage/plugins/card/CardPluginImpl.java:655-700`), started from the menu or the "Download additional resources" prompt (`C: mage/client/MageFrame.java:1247-1252`).

Mana and other symbols as SVG (`ScryfallSymbolsSource`, `C: org/mage/plugins/card/dl/sources/ScryfallSymbolsSource.java`):

1. Fetch `https://scryfall.com/docs/api/colors`.
2. Take the single `link[rel=stylesheet]` href, which is Scryfall's CSS (`:32-33,160-179`).
3. Regex-extract `card-symbol-<CODE>{background-image…base64,<data>")}` (`:39`) and base64-decode it to SVG.
4. Write each symbol to `<root>/symbols/svg/<CODE>.svg` (`C: org/mage/card/arcane/ManaSymbols.java:223-225,350-383`), only if the file is missing (`:110-113`).
5. Codes: W U B R G, hybrids `WU UB BR RG GW WB UR BG RW GU`, phyrexian hybrids `WUP UBP …`, `2W 2U 2B 2R 2G`, `CW CU CB CR CG`, `WP UP BP RP GP`, `X S T Q C E H P TK`, and `0`–`20`. The slash is removed from the code (`:47-53,76-79,103`).
6. At startup the client renders PNGs at 15/25/50 px and writes the 50 px set to `<root>/symbols/png/<CODE>.png`, used for HTML text replacement (`ManaSymbols.java:98-123`).
7. Mana-text parse regex: `\{([^}/]*)/?([^}/]*)/?([^}/]*)\}`. The symbol file name is the parts concatenated (`ManaSymbols.java:73,543`).

Gatherer PNG mana symbols (`GathererSymbols`, `https://gatherer.wizards.com/handlers/image.ashx?size=%s&name=%s&type=symbol`) are **disabled**. The jobs are built but not added (`CardPluginImpl.java:664-669`).

Set/rarity icons (`GathererSets`, `C: org/mage/plugins/card/dl/sources/GathererSets.java`):

- URL: `https://gatherer-static.wizards.com/set_symbols/<CODE>/large-<rarity>-<CODE>.png`, where rarity is `common|uncommon|rare|mythic|special` (`:350-368`).
- `<CODE>` goes through `codeReplacements` first (for example `TMP→TE`, `USG→UZ`, `YMID→Y22`; `:131-186`).
- Saved to `<root>/symbols/large/<XMAGECODE>-<R>.png`, where `R` is `C|U|R|M` and `special` is also saved as `-M` (`:188-194,350-351`). The dest file uses the original XMage code, not the replaced one.
- Which sets and rarities are fetched is decided by hard-coded lists (`symbolsBasic`, `symbolsBasicWithMyth`, `symbolsOnlyMyth`, `symbolsOnlySpecial`, `:50-130`). Only sets released before now+14 days are included (`:289-347`).
- At startup `ManaSymbols.loadImages` reads `symbols/large/<SET>-<R>.png` and scales it to 21 px wide (`ManaSymbols.java:126-161`).
  - Sets that only use a mythic icon: DRB, V09, V12–V16, EXP, MPS.
  - Sets with no icon: MPR and P03–P11 (`:44-65`).
- The "generate small icons" block (`ManaSymbols.java:163-203`) skips every rarity whose large file exists, so it effectively never generates anything. Small set icons `symbols/small/<SET>-<R>.png` only exist if supplied separately.

Other files:

- `DirectLinksForDownload` writes `<root>/default/cardback.jpg` from the Wikimedia card back URL above. It is re-downloaded on every run (`DirectLinksForDownload.java:26-48`).
- For Scryfall-only symbols the new UI can use `https://svgs.scryfall.io/card-symbols/<CODE>.svg` (Scryfall's public symbology). This is functionally equivalent to the old CSS scraping, but the old client did not use that URL.

### 10.6 Token database (`tokens-database.txt`)

- File: `E: Mage/src/main/resources/tokens-database.txt` (3,278 lines). It is loaded from the classpath by `TokenRepository.loadMtgTokens` (`TokenRepository.java:107-226`), and the load is strict.
- Line format: `|TYPE:SET|Name|ImageNumber|ClassName|`.
  - `TYPE` is one of `TOK`, `EMBLEM`, `PLANE`, `DUNGEON`.
  - `SET` matches `[A-Z0-9]{3,4}`.
  - Emblem names must start with `"Emblem "` and their class must end in `Emblem`.
  - Plane names must start with `"Plane - "` and their class must end in `Plane`.
  - Dungeon classes must end in `Dungeon` (`:146-200`).
  - Examples: `|TOK:AVR|Human|1|ThatcherHumanToken|`, `|EMBLEM:BFZ|Emblem Gideon||GideonAllyOfZendikarEmblem|`, `|PLANE:PCA|Plane - Bant||BantPlane|`, `|DUNGEON:AFR|Tomb of Annihilation||TombOfAnnihilationDungeon|`.
- XMage helper images have type `XMAGE` and set `XMAGE` (`TokenRepository.java:27-46,249-362`).
  - Names: `Face Down`, `Manifest`, `Cloak`, `Morph`, `Disguise`, `Foretell`, `Copy` (23 arts), `City's Blessing`, `Day`, `Night`, `The Monarch`, `Radiation`, `The Ring`, `Helper Emblem`, `Speed`.
  - Each has an explicit Scryfall API URL. Day and Night are `tvow/21` with `face=front` and `face=back`.
- Because the server sends the set and image number, the new UI needs only the client-side `ScryfallImageSupportTokens` map (plus the XMAGE list) to resolve token art. It does not need `tokens-database.txt`.

### 10.7 Image preferences that matter

All of these are client-local; none is sent to the server.

- `cardImagesUseDefault`, `cardImagesPath`, `cardImagesSaveToZip`, `cardImagesPreferredImageLaguage` (`PreferencesDialog.java:83-86`).

## 11. Card database

### 11.1 Client startup (`MageFrame` constructor)

1. `RepositoryUtil.bootstrapLocalDb()` (`C: mage/client/MageFrame.java:246`; `E: Mage/src/main/java/mage/cards/repository/RepositoryUtil.java:25-47`) touches three repositories:
   - `ExpansionRepository.getContentVersionConstant()`
   - `CardRepository.getContentVersionConstant()`
   - `TokenRepository.getAll()`
   This forces the singletons to open, migrate or drop their tables, and logs the counts of sets, cards, tokens, emblems, planes and dungeons.
2. If `RepositoryUtil.CARD_DB_RECREATE_BY_CLIENT_SIDE` (hard-coded `true`, `RepositoryUtil.java:23`) and `RepositoryUtil.isDatabaseEmpty()` (set `GRN` missing **or** no card named `Island`; `:125-128`), then `CardScanner.scan()` runs synchronously on the startup thread. It is logged as "can take few minutes" (`MageFrame.java:247-252`).
3. Then:
   - `CardImageUtils.checkAndFixImageFiles()`: deletes 0-byte files, `*.tmp`, `*.thumb.zip` and unreadable root `*.zip` archives (`MageFrame.java:255-256`; `CardImageUtils.java:228-326`).
   - `bootstrapSetsAndFormats()`
   - `ManaSymbols.loadImages()` (`MageFrame.java:258-264`)
4. Shutdown calls `CardRepository.instance.closeDB(true)`, which compacts the database (`MageFrame.java:1880-1886`).

### 11.2 Storage and versioning

- H2 file: `./db/cards.h2` (on disk `cards.h2.mv.db`), relative to the **process working directory** (`E: Mage/src/main/java/mage/cards/repository/DatabaseUtils.java:16,27-58`).
  - The JDBC URL is `jdbc:h2:file:./db/cards.h2;AUTO_SERVER=TRUE;IGNORECASE=TRUE;CACHE_SIZE=max(150000, 10% of max heap KB);QUERY_CACHE_SIZE=32`.
  - `CardRepository()` creates `db/` if needed (`CardRepository.java:57-61`).
  - Sets live in the same file (`ExpansionRepository.java:45`).
- On construction, `CardRepository` drops and recreates the `CardInfo` table when either:
  - `RepositoryUtil.isDatabaseObsolete(…, "card", CARD_DB_VERSION=57)` holds (the schema version row is missing or different), or
  - `RepositoryUtil.isNewBuildRun(…)` holds: the jar build time differs from the stored `last_build`, checked only for real release builds (`E: Mage/src/main/java/mage/cards/repository/CardRepository.java:41,63-72`; `RepositoryUtil.java:49-90`).
- `ExpansionRepository` does the same with `EXPANSION_DB_VERSION=5` (`ExpansionRepository.java:23-54`). Upgrading the client jar therefore empties the DB, and the next startup rescans.
- `CardScanner.scan()` (`E: Mage/src/main/java/mage/cards/repository/CardScanner.java:20-83`):
  - Runs at most once per JVM (`static scanned`).
  - Sets: inserts missing sets and updates any set whose name, code, block, release date, type, boosters or basic-lands flag changed. Saved with content version `EXPANSION_CONTENT_VERSION=18`.
  - Cards: **add-only, no updates**. For every `SetCardInfo` whose `(set, number)` is not in the DB, it instantiates the card class and adds a `CardInfo`. Split cards also get their left and right halves. Saved with `CARD_CONTENT_VERSION=241` (`CardRepository.java:42,107-125`).
  - The data comes from the card classes compiled into the client (`Mage.Sets`). The client does **not** download card data from the server.

### 11.3 Connection / server interaction

- `mage.remote.Connection` has a field `private int clientCardDatabaseVersion` (`E: Mage.Common/src/main/java/mage/remote/Connection.java:30`). **It is dead.** There is no getter or setter, and nothing in the client, `Mage.Common` or `Mage.Server` reads or writes it (repository-wide grep). A new UI should not send or expect it.
- `SessionImpl.connectStart` calls `server.getServerState()` after a successful `connectUser` (`E: Mage.Common/src/main/java/mage/remote/SessionImpl.java:258-300`).
  - The returned `ServerState` includes `cardsContentVersion = CardRepository.getContentVersionConstant()` and `expansionsContentVersion` (`E: Mage.Server/src/main/java/mage/server/MageServerImpl.java:970-993`; `E: Mage.Common/src/main/java/mage/interfaces/ServerState.java:26-27,78-84`).
  - **The client never reads these two values.**
  - The only compatibility check is `client.getVersion().compareTo(serverState.getVersion()) != 0`, which throws `MageVersionException` (`SessionImpl.java:281-284`). The server also sleeps 1 s in `getServerState()` as DDoS protection (`MageServerImpl.java:973-977`).
- Card identity on the wire:
  - Decks are sent as `DeckCardLists` of `DeckCardInfo{cardName, cardNumber, setCode, amount}` (`E: Mage/src/main/java/mage/cards/decks/DeckCardInfo.java:16-19`). The server resolves them against **its own** card DB.
  - Card images and rendering use only the `CardView` fields from the server (section 10).
- The client-side `CardRepository` is needed only for local features:
  - the deck editor card search and filters;
  - deck import/name resolution;
  - building the image-download list;
  - card hints.
  These are covered in section 5. A web UI can replace them with a server-side or bridge query, or with Scryfall data, without changing any server contract.

**In Archmage** the bridge keeps the card DB (in its working directory) and the UI reads it through the bridge:

- At startup the bridge opens or builds the DB on a background thread and emits the event `cardDatabaseReady` once it can be queried. The UI calls `bridge.getInfo()` once each time its socket opens (`cardDatabaseReady` says whether it is ready already) and otherwise waits for the event. It does not poll. RPCs that need the DB (`@NeedsCardDatabase`) wait for it on the bridge side.
- `GET /api/catalog` is the whole card catalog as one gzipped JSON stream; the UI runs the deck editor's card search and filters on it. Its `ETag` is the DB version and it is sent with `Cache-Control: no-cache`, so the browser revalidates and gets a `304 Not Modified` while the DB is unchanged.

---

## 12. Callback handling (non-game): USER_REQUEST_DIALOG, SHOW_USERMESSAGE, SERVER_MESSAGE, JOINED_TABLE, START_*, WATCHGAME, SHOW_TOURNAMENT

Dispatcher: `mage/client/remote/CallbackClientImpl.java:62-542`. Method → type map: `Mage.Common/src/main/java/mage/interfaces/callback/ClientCallbackMethod.java:12-62`. Type flags: `Mage.Common/src/main/java/mage/interfaces/callback/ClientCallbackType.java:8-36`.

### 12.1 Generic processing (applies to every callback, game ones included)

1. `callback.decompressData()`. The bridge does this before sending the JSON.
2. If the data is a `GameClientMessage`, remember the first one per objectId (`firstGameData`). This is used by the START_GAME reconnect fix (12.4).
3. All handling runs **serialized on the UI thread**: `onCallback` is `synchronized`, and every callback is queued with `invokeLater` in arrival order.
4. **Ordering filter** (`:83-113`). It is skipped for `CLIENT_SIDE_EVENT`.
   - `lastAny = max(lastMessages.values())`, or 0 if empty.
   - If `lastAny > callback.messageId` **and** `type.mustIgnoreOnOutdated()`, **drop** the callback.
   - Otherwise process it. If `!type.canComeInAnyOrder()`, set `lastMessages[type] = messageId`.
   - Type flags `(canComeInAnyOrder, mustIgnoreOnOutdated)`:

     | Type | canComeInAnyOrder | mustIgnoreOnOutdated |
     |---|---|---|
     | `UPDATE` | true | true |
     | `TABLE_CHANGE` | false | false |
     | `MESSAGE` | true | false |
     | `DIALOG` | false | false |
     | `CLIENT_SIDE_EVENT` | true | true |

   - In practice only UPDATE callbacks (`GAME_UPDATE`, `GAME_UPDATE_AND_INFORM`, `TOURNAMENT_UPDATE`) are ever dropped, and only TABLE_CHANGE and DIALOG ids advance the watermark.
   - `lastMessages` is cleared on every new connection (`onNewConnection`, `:56-60`). The server's messageId counter is per user and restarts with the session.
   - Before the first callbacks are processed, `SessionImpl`'s callback handler waits up to 3 s for `serverState` and sorts queued callbacks by messageId (`SessionImpl.java:50, 602-651`). The bridge should preserve this.
5. Any exception in a handler: log it, then `showErrorDialog("General error", ex)`. This is a modal error with up to 10 lines of the stack/message (`MageFrame.java:1451+`).
6. `showMessageDialog(parent, message, title)` (`:545-553`) is used by SERVER_MESSAGE, SHOW_USERMESSAGE and GAME_INFORM_PERSONAL. It converts `{mana}` tokens to HTML symbols, wraps the message in HTML with the dialog font size, and shows a **modal** INFORMATION box with the given title. The title is plain text. While it is open, later callbacks wait in the UI queue: Swing's modal loop still runs queued events, but this handler does not continue.

### 12.2 Table / lobby callbacks

| Method (type) | Data | Client behavior | Server sender |
|---|---|---|---|
| `JOINED_TABLE` (TABLE_CHANGE) | `TableClientMessage{roomId, currentTableId, parentTableId, flag=isTournament}`, objectId = tableId | `MageFrame.showTableWaitingDialog(roomId, currentTableId, flag)`. This creates a **new** waiting dialog every time, with no dedupe by table (`CallbackClientImpl.java:216-220, 638-644`; `MageFrame.java:899-903`). See section 4. | `User.ccJoinedTable` (`Mage.Server/src/main/java/mage/server/User.java:288-294`), called from `TableController.java:208` (tournament join), `:410` (match join), and `User.onReconnect` (`User.java:433`, for every table) |
| `CHATMESSAGE` (MESSAGE) | `ChatMessage`, objectId = chatId | (`:164-206`): 1. Drop it if the username is non-null, the type is TALK or WHISPER_FROM, and the sender is ignored on the current server host. 2. Find the panel by chatId; **drop the message if none is registered**. 3. Play the sound for `soundToPlay`. 4. If this is the panel's first message, inject the start message (8.3). 5. If `type != GAME` and the panel has a connected sub-chat (game only), deliver it there with color BLACK. Otherwise call `panel.receiveMessage(...)` with the message color. | `ChatSession.broadcast` / `ChatManagerImpl` |

### 12.3 Message callbacks

| Method (type) | Data | Client behavior |
|---|---|---|
| `SERVER_MESSAGE` (MESSAGE) | `ChatMessage("SERVER", text, null, null, RED\|BLUE)`, objectId null | If data is non-null: a modal box titled **"Server message"** showing only `message.getMessage()`. Color and username are ignored (`:208-214`). The server sends RED if the admin text starts with "warn", otherwise BLUE (`Mage.Server/src/main/java/mage/server/MageServerImpl.java:1137-1149`). It is not added to any chat. |
| `SHOW_USERMESSAGE` (MESSAGE) | `List<String>` `[title, message]`, objectId null | **Only if `size() == 2`**: a modal box with title `list[0]` and body `list[1]`. Anything else is silently ignored (`:433-439`). Sent by `User.showUserMessage` (`User.java:361-366`) for all server errors and infos: login/registration ("Error while connecting to server", "Information about connecting to the server"), "Join Table", "Create table", "Submit deck", "Table no longer active", and generic `sendErrorMessageToClient`. |
| `USER_REQUEST_DIALOG` (DIALOG) | `UserRequestMessage` | See 12.5. |
| `VIEW_LIMITED_DECK` (MESSAGE), `VIEW_SIDEBOARD` (MESSAGE) | `TableClientMessage` | Deck editor in view mode / game sideboard window. See sections 5 and the in-game spec. |

### 12.4 Navigation callbacks (START_*, WATCHGAME, SHOW_TOURNAMENT, ...)

The objectId of the callback is the id of the started entity.

| Method | Data used | Client behavior | Dedupe |
|---|---|---|---|
| `START_GAME` (`:117-139`) | objectId = gameId; `TableClientMessage{currentTableId, parentTableId, gameId, playerId}` | `MageFrame.showGame(currentTableId, parentTableId, gameId, playerId)` opens a **new** game pane as player and activates it (`MageFrame.java:818-824`). **Reconnect fix:** if a game pane for this gameId already exists and is missing game data, and a `GameClientMessage` for this objectId was seen earlier, `gamePanel.init(messageId, firstGameView, true)`, then `session.sendPlayerUUID(gameId, randomUUID())` to make the server resend state. | **none**: every START_GAME opens another pane |
| `WATCHGAME` (`:158-162`) | objectId = gameId; `currentTableId`, `parentTableId` | `MageFrame.watchGame(currentTableId, parentTableId, gameId)`: if a game pane with this gameId already exists, activate it; otherwise open a new pane in watch mode (`MageFrame.java:826-840`). The watch pane itself calls `joinWatching` (in-game spec). | by gameId |
| `REPLAY_GAME` (`:147-150`) | objectId = gameId | `MageFrame.replayGame(gameId)`: new pane in replay mode. | none |
| `START_TOURNAMENT` (`:141-145, 676-684`) | objectId = tournamentId; `currentTableId`, `playerId` | `MageFrame.showTournament(currentTableId, tournamentId)`, then play `OnTournamentStart.wav`. | by tournamentId |
| `SHOW_TOURNAMENT` (`:152-156, 689-696`) | objectId = tournamentId; `currentTableId` | `MageFrame.showTournament(currentTableId, tournamentId)` with **no** sound. Answer to the lobby "Show" action (2.7). | by tournamentId: reuse and activate the existing pane, else create (`MageFrame.java:868-891`) |
| `START_DRAFT` (`:494-498`) | objectId = draftId; `currentTableId`, `playerId` | `MageFrame.showDraft(tableId, draftId)`: new draft pane (section 6). | **none** |
| `DRAFT_OVER` (`:500-503`) | objectId = draftId | `MageFrame.removeDraft(draftId)` | |
| `DRAFT_INIT` / `DRAFT_PICK` / `DRAFT_UPDATE` | | section 6 | |
| `CONSTRUCT` / `SIDEBOARD` / `VIEW_LIMITED_DECK` | | Deck editor modes (section 5). `SIDEBOARD.flag == true` → LIMITED_SIDEBOARD_BUILDING, else SIDEBOARDING. | |
| `END_GAME_INFO` (`:428-431`) | `GameEndView` | `GameEndDialog` (end-of-game summary; game log autosave; sounds). Covered with the in-game spec. | |
| `TOURNAMENT_INIT` | | explicitly ignored | |
| `TOURNAMENT_UPDATE`, `TOURNAMENT_OVER` | | fall to `default`, i.e. ignored. The tournament panel polls instead (section 7). | |

Server senders (`Mage.Server/src/main/java/mage/server/User.java:288-378`):

- `ccGameStarted`: from `TableController.java:706` (match start, per player) and `game/GameController.java:415` (late join / reconnect).
- `ccTournamentStarted`: `TableController.java:765`.
- `ccDraftStarted`: `TableController.java:784`.
- `ccShowTournament`: `TableController.java:540` (watch tournament).
- `ccWatchGame`: `TableController.java:557` (watch match).
- `ccReplayGame`.

**After reconnect**, the server replays these navigation callbacks for all active entities (1.6). Because START_GAME and START_DRAFT are not deduped, duplicate panes are possible. Mirror this only if the identical-behavior requirement is strict; otherwise flag it as a known quirk.

### 12.5 USER_REQUEST_DIALOG and client-side request dialogs

Data: `UserRequestMessage` (`Mage.Common/src/main/java/mage/view/UserRequestMessage.java`):

- `title`, `message` (HTML allowed);
- `windowSizeRatio` (default 1.0);
- `relatedUserId`, `relatedUserName`;
- `matchId`, `tournamentId`, `gameId`, `roomId`, `tableId`;
- `button1Text/Action`, `button2Text/Action`, `button3Text/Action`.

**Display** (`MageFrame.showUserRequestDialog`, `MageFrame.java:1436-1449`; `mage/client/dialog/UserRequestDialog.java:52-91`):

- A new **modal** internal dialog at (100,100).
- Title = `title`. Body = `<html><p style="text-align:center; margin-left:10px; margin-right:10px">` + message + `</p></html>`.
- Each button is shown only if its text is non-null.
- Preferred width × `windowSizeRatio`; height unchanged.

**Button click** (`:167-190`): if that button's action is non-null, call `MageFrame.sendUserReplay(action, message)` (on the UI thread). Then always close. A button with a null action only closes.

**`sendUserReplay` dispatch** (`MageFrame.java:1808-1866`):

| PlayerAction | Effect (bridge calls) |
|---|---|
| `CLIENT_DOWNLOAD_SYMBOLS` | start the symbols download (section 10) |
| `CLIENT_DOWNLOAD_CARD_IMAGES` | open the images download |
| `CLIENT_DISCONNECT_FULL` | if connected: `disconnect(false, keep=false)`; clear the lobby chat; message "You have disconnected" |
| `CLIENT_DISCONNECT_KEEP_GAMES` | same with keep=true; "You have disconnected and have few minutes to reconnect" |
| `CLIENT_EXIT_FULL` / `CLIENT_EXIT_KEEP_GAMES` | disconnect (keep=false / true), no message, then shut down the app |
| `CLIENT_QUIT_TOURNAMENT` | `session.quitTournament(msg.tournamentId)` |
| `CLIENT_QUIT_DRAFT_TOURNAMENT` | `session.quitDraft(msg.tournamentId)`, then `MageFrame.removeDraft(msg.tournamentId)`. The **draftId** travels in the `tournamentId` field (section 6). |
| `CLIENT_CONCEDE_GAME` | `session.sendPlayerAction(CONCEDE, msg.gameId, null)` |
| `CLIENT_CONCEDE_MATCH` | `session.quitMatch(msg.gameId)` |
| `CLIENT_STOP_WATCHING` | `session.stopWatching(msg.gameId)`; remove the game pane |
| `CLIENT_REMOVE_TABLE` | `session.removeTable(msg.roomId, msg.tableId)` |
| `CLIENT_RECONNECT` | `performConnect(true)` (1.5) |
| `CLIENT_REPLAY_ACTION` | `session.stopReplay(msg.gameId)` |
| **any other** (server-originated) | if a session exists: `session.sendPlayerAction(action, msg.gameId, msg.relatedUserId)` |

**Server-originated requests** (`Mage.Server/src/main/java/mage/server/game/GameSessionPlayer.java:140-182`). Both have objectId = gameId:

1. **Rollback:**
   - title `"Request by <requester>"`;
   - message `"Allow rollback to the start of the previous turn?"` (1 turn) or `"Allow to rollback N turns?"`;
   - [Accept → `ADD_PERMISSION_TO_ROLLBACK_TURN`] [Deny → `DENY_PERMISSION_TO_ROLLBACK_TURN`];
   - relatedUserId = requester.
2. **See hand:**
   - title `"User request"`;
   - message `"Allow user <b>X</b> for this match to see your hand cards?<br>(You can revoke this every time using related popup menu item of your battlefield.)"`;
   - [Accept → `ADD_PERMISSION_TO_SEE_HAND_CARDS`] [Reject → null];
   - relatedUserId = watcher.

Both answers go through the default branch: `sendPlayerAction(action, gameId, relatedUserId)`.

**Client-originated request dialogs** (non-game; button 1 is always "No"/"Cancel" with a null action):

| Where | Title / text | Buttons |
|---|---|---|
| Download prompt (`MageFrame.java:1247-1252`) | "Download additional resources" | No / Yes → `CLIENT_DOWNLOAD_SYMBOLS` |
| Disconnect / exit (`:1298-1325`) | 1.7 | Cancel / Wait for me / Quit... |
| Connection lost (`:1768-1774`) | "Connection lost" / "The connection to server was lost. Reconnect to <host>?" | No / Yes → `CLIENT_RECONNECT` |
| Lobby remove (unreachable, `TablesPanel.java:466-470`) | "Removing table" / "Are you sure you want to remove table?" | No / Yes → `CLIENT_REMOVE_TABLE` |
| Draft quit (`draft/DraftPanel.java:1097`) | section 6 | No / Yes → `CLIENT_QUIT_DRAFT_TOURNAMENT` |
| Tournament quit (`tournament/TournamentPanel.java:497`) | section 7 | No / Yes → `CLIENT_QUIT_TOURNAMENT` |
| Preferences save failure | "Error" / "Error: couldn't save preferences. Please try once again." | OK (null) |

### 12.6 Callbacks from the bridge's own connection layer

These are not ClientCallbacks, but the web UI must surface them identically. They are `MageClient` and `CallbackClient` interface methods that `SessionImpl` invokes (`Mage.Common/src/main/java/mage/interfaces/MageClient.java:13-21`, `Mage.Common/src/main/java/mage/interfaces/callback/CallbackClient.java:10`):

- `connected(message)`: sets the "connected as" label `"<user>@<host>:<port> "`.
- `disconnected(askToReconnect, keepMySessionActive)`: 1.7.
- `showMessage(message)`: modal box with title "Message" (`MageFrame.java:1785-1790`).
- `showError(message)`: modal box with title "Error" (`MageFrame.java:1792-1797`). For example "Server error: ...", "Game error: ...", "Network error. Can't connect to <host>".
- `onNewConnection()`: reset the ordering state (12.1).
- `getVersion()`: the client `MageVersion`. It must equal the server's.

---

## Appendix A. Surprising behaviors and gotchas (keep identical unless the product owner decides otherwise)

### Connection / account

1. The version check is strict: major, minor, release **and** `releaseInfo` must all be equal, otherwise the login fails (1.6).
2. On a failed login the client waits 3 s on purpose, so that the server's SHOW_USERMESSAGE error can arrive before the connection closes (1.6).
3. **Registration ignores the password the user typed.** The server emails a generated one, yet the client saves the typed password to prefs. The next auto-login with it fails until the user updates it (1.8).
4. The login password is stored in plain text per server. Settings are saved only after a **successful** connect (1.2).
5. Proxy support is compiled out (`NETWORK_ENABLE_PROXY_SUPPORT=false`), so `ProxyType.NONE` is always used. `Connection.clientCardDatabaseVersion` is never set (1.3).
6. `Connection.userIdStr` includes the OS user, the OS name, **every saved username and deck path** from prefs, and all MAC addresses. `UserData.userIdStr` is only the OS user. Updates from the Preferences dialog send `null` for both version and userIdStr (1.2, 9.1).
7. Restore-session ids are stored per (server, user) and sent on the next login. "Wait for me" disconnects with the magic session id `keep_my_old_session`, so the server keeps the user's tables alive. A full disconnect clears the stored id (1.6, 1.7).
8. Reconnect (`CLIENT_RECONNECT`) rebuilds the connection from the "last server" prefs, or reuses a stale `Connection` with old UserData (1.5).
9. The 20 s ping is **mandatory**: the server expires silent sessions. A ping failure disconnects and asks to reconnect (1.7).
10. On a fresh install `passPriorityCast` and `passPriorityActivation` are effectively sent as **false**, even though `getUserData()` passes "true" as their default (Java argument evaluation order plus a cache side effect). `askMoveToGraveOrder` is shown checked in the UI but sent as **false** until the user saves (1.4).
11. The client sends its own skip-step defaults, which differ from the engine's `UserSkipPrioritySteps` defaults (1.4).
12. An avatar click updates the server immediately; every other preference needs "Save" (9.1).

### Lobby / tables

1. Lobby polling (tables 5–9 s, users 10–17 s, finished 30–53 s) runs **only while the lobby pane is active**. Server promo messages reload about every 61 table polls (2.2). Archmage's bridge runs these loops for the UI (2.2).
2. "Remove" and "Replay" are never produced by the active-tables model, and the Remove request dialog never sets room/table ids. This is dead code (2.3, 2.7).
3. Joining an unpassworded **limited** tournament from the lobby skips the dialog and sends `deck = null`, `password = ""` (2.7).
4. The Join dialog is reused, so the previous deck path is re-sent on the next join (2.8).
5. If any filter group is empty, the list is empty. The Commander/Tiny/Oathbreaker format regexes start with `^Commander` and similar, so they don't match the `"Variant Magic - ..."` deck-type names (2.5).
6. The "bring my waiting dialog to front" check compares titles, and fails once the title gains its `" - deckType / gameType"` suffix (2.7, 4.1).

### Create / join

1. The New Table dialog saves the profile **before** creating the table. Range and attack option are never saved. The EDH power-level spinner model default is 100, but the loaded default is 0 (3.1).
2. AI seats join **before** the owner. If any join fails, the table is removed. The owner joins with the table password (3.1).
3. Tournament AI players join with the **owner's deck file**. Changing one seat's type cascades to all seats below it (3.2).
4. Draft timing is never restored from prefs, because of a name vs `toString` mismatch. Tournament player types are joined with `@@@`, table player types with `,` (3.2, 3.4).
5. Custom-option emblem file paths are loaded without the profile suffix (3.3).
6. Tournament MatchOptions never set `name`, `spectatorsAllowed`, `quitRatio` or `minimumRating` inside matchOptions. Attack/range are forced to MULTIPLE/ALL. Single-game mode forces winsNeeded=1 (3.2).

### Waiting dialog

1. The waiting dialog polls `getTable` **every 1 s** (in Archmage, through the bridge's `table:` feed, 4.2). Any state other than WAITING or READY_TO_START closes it. Seat moves are only possible in READY_TO_START (4.2, 4.4).
2. Closing the dialog does **not** leave the table; only Cancel does. Cancel by the owner removes the table server-side. A false result (already started) keeps the dialog open (4.4).
3. Join/leave sounds count HUMAN seats only (4.2).

### Chat

1. Messages longer than 500 characters are blocked client-side. The server truncates as well (8.2).
2. The profanity filter level is set by whispering yourself `profanity 0|1|2` (8.3).
3. `\ignore` and `\unignore` never reach the server. Their responses are injected as fake CHATMESSAGE callbacks (8.4).
4. Messages for unregistered chatIds are dropped, and the first message to each lobby or tournament chat triggers a client-generated help text (8.3, 12.2).

### Callbacks

1. Ordering: UPDATE-type callbacks older than the newest TABLE_CHANGE/DIALOG messageId are dropped. The watermark resets per connection (12.1).
2. `SHOW_USERMESSAGE` is shown only when the payload has exactly 2 strings (12.3).
3. `TOURNAMENT_INIT`, `TOURNAMENT_UPDATE` and `TOURNAMENT_OVER` are ignored; the tournament panel polls (12.4, section 7), in Archmage through the bridge's `tournament:` feed (7.2).
4. `JOINED_TABLE`, `START_GAME` and `START_DRAFT` always create new windows (no dedupe). `WATCHGAME` and `SHOW_TOURNAMENT`/`START_TOURNAMENT` dedupe by game/tournament id. The server replays all of these on reconnect (12.4, 1.6).
5. `CLIENT_QUIT_DRAFT_TOURNAMENT` carries the draft id in `tournamentId` (12.5).

Sections 5, 6, 7, 10 and 11 list their own additional gotchas inline: deck-hash wipe on save, 1 s deck autosave, booster dedupe, token tables, image language codes, and DB schema version.
