# ekho: agent guide

Read this before changing anything. It holds the decisions behind the code, so a new session can continue without the original conversation.

## What ekho is

A phone and desktop messenger for the Bulgarian Meshtastic community. You message people, not networks: one thread per person, whichever path carried each message.

- **LoRa first.** The app talks to the user's Seeed T1000-E (stock Meshtastic firmware) over Bluetooth, or USB on desktop. The T1000-E holds the user's root identity: node ID and keys.
- **IRC fallback.** When no LoRa node has been heard recently, messages go over IRC, on a server the user chooses. A server with a mesh bridge (irc.motaba.net, where ekho began, has one) relays IRC into the mesh and mesh traffic onto IRC, both ways, including direct messages to a single node.
- **Nothing public until you choose.** No server, channel or radio channel is on by default: the first run asks for each (`lib/setup.ts`, `lib/ui/onboarding.ts`). The app is global; don't add a default server or channel.
- **Drop-in.** Nobody else needs the app. Recipients keep stock Meshtastic apps or IRC clients.
- **Nostr** carries private direct messages (anypath's `NostrCarrier`, NIP-17) over relays the user adds in settings; no relay is added by default. The install's Nostr key is made once and saved with the app's state.
- **Bluetooth** reaches saved contacts' phones close by, off until the user turns it on: each conversation met in person is a set of replicated logs, one per device (anypath's `LogCarrier`), carried over ble-swarm links (`lib/nearby.ts`).
- **Places** are Bitchat's public location channels (anypath's `GeoCarrier`), followed by geohash in settings; none by default.
- **No MQTT and no rooftop hub in v1. P2P so far:** a Mac links to the phone by a code and mirrors it, sending through it (`lib/hub.ts`, `lib/mirror.ts`). Each device records its carriers into its own history core and linked devices replicate it, so an always-on device holding IRC means nothing is missed (`keeper.ts`, anypath `history`). A rooftop hub, MeshCore, Nostr and Holepunch hub-to-hub links are later.

## Read these first

- **`docs/design.md`**: the full design, including why each decision was made and which alternatives were rejected. Start here if you're new to the project.
- **`docs/plan.md`**: the phased plan with checkboxes; what's done and what's next.
- **`docs/connections.md`**: how the radio and IRC connections stay up (one state per link, what's wanted, Android pausing, SASL, ghosts). Read before touching connection code.
- This file: the short version of both, plus conventions and how to work in the repo.

The live design doc and the mockups are artifacts only the owner can open: [design doc](https://claude.ai/artifact/FoQHiUT59zJwcn9gLDa5u2), [mockups](https://claude.ai/artifact/764MRSiCRXhoQuWgTLqC2b). The repo copy in `docs/` is the reference for the code.

## How it fits together

```
 Phone or desktop: ekho                           Outside world
 ┌──────────────────────────────────────┐
 │ ui.ts ── Messenger ──┬── radio.ts ───┼─ BLE/USB ─ T1000-E ─ LoRa ─ mesh
 │          (route,     │  (bare-       │
 │           threads,   │   meshtastic) │
 │           states)    └── irc.ts ─────┼─ TLS ─ your IRC server ─ bridge ─ mesh
 │                                      │
 │          Phase 2: mailbox ───────────┼─ Hyperswarm (address) ─ other ekho
 └──────────────────────────────────────┘
```

`Messenger` is the only piece that knows about both paths. It decides the route, keeps one thread per contact, and tracks each message's state. The radio and IRC sides are thin adapters it's handed once they connect.

## Decisions already made

Don't relitigate these without the user.

1. **Routing rule:** any node heard in the window (default 15 min), send over LoRa; none heard, send over IRC (`Messenger.route()`). Per contact (`routeFor`), LoRa needs a way in: a channel with no radio channel is IRC only, and a person whose node the radio doesn't know (not heard this session, not in its node list) gets IRC if they have a nick, else fails at once with `NO_NODE`. Someone with a Nostr key goes over Nostr before IRC while a relay is on (private first); LoRa still comes first when their node is heard. Bluetooth comes before all of them while one of their devices is linked, and takes a message that nothing else reaches, to wait for them; it never sets the route for everyone else.
2. **Never send both ways at once.** The bridge already mirrors one path onto the other, so both would arrive twice on stock clients.
3. **No automatic fallback on failure.** A failed LoRa message shows "retry on lora" and "send via irc"; the user decides.
4. **No dedupe by guessing.** Meshtastic devices dedupe by packet ID themselves. Someone the user has joined across both paths (a contact with a node and a nick) is the user's say-so: the same words from them over the other path within 2 minutes fold into one message, marked `lora + irc` (`Message.also`). Beyond that, two exceptions, each a copy one path makes of the other. The second: the bridge's own radio (long name `irc`) repeats IRC lines onto the mesh, so while ekho is on IRC it skips that node's channel messages, since it has each line from IRC with who said it (seen as every IRC line arriving twice; stock clients on one path see it once). Without IRC they're kept. The first: while LoRa is the route, the bridge's IRC copies of Meshtastic channel lines (`Name|mt`, in a channel the radio also has) are dropped, since the radio hears those itself. Everything else on IRC is kept: plain IRC users, MeshCore and Bitchat users, and IRC-only channels never reach the radio (an earlier, broader rule hid them all).
5. **Reactions and replies over IRC go as a new text message,** written as mirco (an operator in #bulgaria) suggested: `↩️ "mirco: and the…": 👍`, who said it and the first two words of what's answered, then the answer. No other option exists on IRC.
6. **The T1000-E pairs with one device at a time,** so ekho replaces the Meshtastic app on the phone.
7. **"Heard" means any packet** (message, position, telemetry), not node info, which radios broadcast only every 3 hours by default.
8. **The motaba bridge doesn't know a nick and a node are the same person.** ekho no longer tags IRC messages with our node ID: it confused people and proved nothing, as anyone can type it. Real protection needs motaba to verify a nick-to-node link (code sent over LoRa, confirmed on IRC).
9. **Delivery states:** LoRa direct `sending -> delivered | failed`; LoRa channel `sending -> relayed | failed` (the radio's implicit ack: it heard another radio repeat the message, which says nothing about who read it); IRC goes to `sent` (no receipts); incoming messages are `received`.
10. **Missed IRC lines come from your own devices' history cores,** peer to peer, not a bouncer or server history: each device records its own carriers into its own core (anypath `Recorder`), and linked devices replicate it. Whichever device holds the nick records IRC; the others send through it and never ghost it. The phone keeps the radio.

## Layout

<<<<<<< HEAD
| Path                                              | What it is                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lib/messenger.ts`                                | The core: threads, routing, sending, ack matching, retry and send via IRC. Radio and IRC are attached with `setRadio` and `setIrc` as they connect.                                                                                                                                                                                                                    |
| `anypath` (package)                               | Every way to reach someone (carriers: LoRa, IRC, Hyperswarm, Bluetooth, sound): what each can carry, who it reaches now, which to use, and everyone seen. `Messenger` routes and sends through it. Its own repo, [Drache93/anypath](https://github.com/Drache93/anypath): new carriers are built and tested there first.                                               |
| `lib/irc.ts`                                      | Minimal IRC client over any duplex stream: SASL or NickServ login, reclaiming a ghosted nick, PING and a silence check, LIST, join, part, privmsg.                                                                                                                                                                                                                     |
| `lib/link.ts`                                     | One connection kept up while wanted: a single state (off, connecting, on, waiting, failed), retries, pause and resume. See `docs/connections.md`.                                                                                                                                                                                                                      |
| `lib/heard.ts`                                    | Last-heard time per node, and the window.                                                                                                                                                                                                                                                                                                                              |
| `lib/setup.ts`                                    | How the user set ekho up: paths on, IRC server and login, channels joined, radio channels shown; older saves migrated.                                                                                                                                                                                                                                                 |
| `lib/contacts.ts`                                 | People linking a node ID and an IRC nick, saved to contacts or not; a channel contact for the mesh channel.                                                                                                                                                                                                                                                            |
| `lib/types.ts`                                    | Shared types, including `Radio`, the slice of a bare-meshtastic `Client` that ekho uses.                                                                                                                                                                                                                                                                               |
| `lib/radio.ts`                                    | Bluetooth connect: bare-bluetooth plus bare-meshtastic `Mailbox` and `Client`. Device code, untested here.                                                                                                                                                                                                                                                             |
| `lib/ui/`, `lib/theme.ts`                         | bare-native UI after the mockups (`docs/mockups/`): `index.ts` (navigation, tabs or panes), `kit.ts` (shared pieces), one module per screen. `settings.ts` lists the paths, each with its own screen (`radio.ts`, `nostr.ts`, `setup.ts` for IRC, `devices.ts`).                                                                                                       |
| `lib/overview.ts`                                 | The status line: how messages go out now, from anypath and the links, said once for the whole app. See docs/design.md (Status indicators).                                                                                                                                                                                                                             |
| `lib/background.ts`                               | What keeps ekho running off screen on Android: the service's notification, staying awake for IRC, what to say if it stops.                                                                                                                                                                                                                                             |
| `lib/notifier.ts`                                 | What to notify while off screen: messages to you, and channel lines naming you.                                                                                                                                                                                                                                                                                        |
| `lib/hub.ts`, `lib/mirror.ts`                     | Linking devices: the phone's feed of everything its Messenger does, and a linked device applying it and sending through the phone's outbox reader.                                                                                                                                                                                                                     |
| `lib/devices.ts`, `lib/linker.ts`, `lib/code.ts`  | The P2P side: Corestore, Hyperswarm, blind-pairing by a ten-character code; and the app's use of it. See docs/design.md.                                                                                                                                                                                                                                               |
| `keeper.ts`, `lib/always-on.ts`, `lib/keeping.ts` | An always-on device (a Pi), headless (`keeper.ts` is the command, `lib/always-on.ts` what it runs, `lib/keeping.ts` the IRC login the phone hands it): it runs IRC while the phone's isn't live and records it in its own history core, which the phone replicates, so nothing is missed. See docs/design.md (History in each device's core).                          |
| `lib/links.ts`, `lib/previews.ts`                 | Links in messages, and their previews from each page's Open Graph tags, fetched once per session. They open through `packages/bare-open-url-*`.                                                                                                                                                                                                                        |
| `lib/translator.ts`, `lib/bergamot.ts`            | Bulgarian messages in English: Mozilla's model fetched once, run by `@qvac/translation-nmtcpp`.                                                                                                                                                                                                                                                                        |
| `lib/presence.ts`                                 | Who's around: radio nodes heard and IRC nicks in our channels, one entry per person (bridged `name\|mt` nicks matched to radio nodes).                                                                                                                                                                                                                                 |
| `lib/search.ts`                                   | One search over every path: before typing who's close by, saved contacts and your rooms; typed, rooms and people by name, nick or node, closest first. Shown on chats by `lib/ui/find.ts`.                                                                                                                                                                             |
| `lib/meet.ts`                                     | Adding someone in person over a Noise stream: three words from the handshake, both confirm, cards swapped. Its screen is `lib/ui/meet.ts`.                                                                                                                                                                                                                             |
| `lib/nearby.ts`                                   | Phones close by over ble-swarm, linking with a key new each run: each phone proves its identity key inside the link (`ekho/who`), then the link replicates only the conversations that phone is in; only saved contacts stay linked, except while looking to add someone, when two looking phones meet on an `ekho/meet` channel. Its screen is `lib/ui/bluetooth.ts`. |
| `packages/`                                       | Our own native addons (C++, Java and Objective-C, built like bare-navigation-android): notifications, a foreground service, opening links. Compiled by `scripts/build-addons.sh`.                                                                                                                                                                                      |
| `app.ts`                                          | Entry: wires Messenger, UI, radio and TLS IRC.                                                                                                                                                                                                                                                                                                                         |
| `test/*.ts`, `test.ts`                            | bare-tap tests with fake radio and fake IRC stream.                                                                                                                                                                                                                                                                                                                    |
| `docs/design.md`, `docs/plan.md`                  | The design and the phased plan. Update them when a decision changes.                                                                                                                                                                                                                                                                                                   |
| `.claude/skills/`                                 | `ekho` (the working loop) and `js-house-style` (the Holepunch style guide).                                                                                                                                                                                                                                                                                            |
=======
| Path                                              | What it is                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lib/messenger.ts`                                | The core: threads, routing, sending, ack matching, retry and send via IRC. Radio and IRC are attached with `setRadio` and `setIrc` as they connect.                                                                                                                                                                                                         |
| `anypath` (package)                               | Every way to reach someone (carriers: LoRa, IRC, Hyperswarm, Bluetooth, sound): what each can carry, who it reaches now, which to use, and everyone seen. `Messenger` routes and sends through it. Its own repo, [Drache93/anypath](https://github.com/Drache93/anypath): new carriers are built and tested there first.                                    |
| `lib/irc.ts`                                      | Minimal IRC client over any duplex stream: SASL or NickServ login, reclaiming a ghosted nick, PING and a silence check, LIST, join, part, privmsg.                                                                                                                                                                                                          |
| `lib/link.ts`                                     | One connection kept up while wanted: a single state (off, connecting, on, waiting, failed), retries, pause and resume. See `docs/connections.md`.                                                                                                                                                                                                           |
| `lib/heard.ts`                                    | Last-heard time per node, and the window.                                                                                                                                                                                                                                                                                                                   |
| `lib/setup.ts`                                    | How the user set ekho up: paths on, IRC server and login, channels joined, radio channels shown; older saves migrated.                                                                                                                                                                                                                                      |
| `lib/contacts.ts`                                 | People linking a node ID and an IRC nick, saved to contacts or not; a channel contact for the mesh channel.                                                                                                                                                                                                                                                 |
| `lib/types.ts`                                    | Shared types, including `Radio`, the slice of a bare-meshtastic `Client` that ekho uses.                                                                                                                                                                                                                                                                    |
| `lib/radio.ts`                                    | Bluetooth connect: bare-bluetooth plus bare-meshtastic `Mailbox` and `Client`. Device code, untested here.                                                                                                                                                                                                                                                  |
| `lib/ui/`, `lib/theme.ts`                         | bare-native UI after the mockups (`docs/mockups/`): `index.ts` (navigation, tabs or panes), `kit.ts` (shared pieces), one module per screen. `room.ts` says each channel's paths one way for chats, its header, its info and the route. `settings.ts` lists the paths, each with its own screen (`radio.ts`, `nostr.ts`, `setup.ts` for IRC, `devices.ts`). |
| `lib/overview.ts`                                 | The status line: how messages go out now, from anypath and the links, said once for the whole app. See docs/design.md (Status indicators).                                                                                                                                                                                                                  |
| `lib/background.ts`                               | What keeps ekho running off screen on Android: the service's notification, staying awake for IRC, what to say if it stops.                                                                                                                                                                                                                                  |
| `lib/notifier.ts`                                 | What to notify while off screen: messages to you, and channel lines naming you.                                                                                                                                                                                                                                                                             |
| `lib/hub.ts`, `lib/mirror.ts`                     | Linking devices: the phone's feed of everything its Messenger does, and a linked device applying it and sending through the phone's outbox reader.                                                                                                                                                                                                          |
| `lib/devices.ts`, `lib/linker.ts`, `lib/code.ts`  | The P2P side: Corestore, Hyperswarm, blind-pairing by a ten-character code; and the app's use of it. See docs/design.md.                                                                                                                                                                                                                                    |
| `keeper.ts`, `lib/always-on.ts`, `lib/keeping.ts` | An always-on device (a Pi), headless (`keeper.ts` is the command, `lib/always-on.ts` what it runs, `lib/keeping.ts` the IRC login the phone hands it): it runs IRC while the phone's isn't live and records it in its own history core, which the phone replicates, so nothing is missed. See docs/design.md (History in each device's core).               |
| `lib/links.ts`, `lib/previews.ts`                 | Links in messages, and their previews from each page's Open Graph tags, fetched once per session. They open through `packages/bare-open-url-*`.                                                                                                                                                                                                             |
| `lib/translator.ts`, `lib/bergamot.ts`            | Bulgarian messages in English: Mozilla's model fetched once, run by `@qvac/translation-nmtcpp`.                                                                                                                                                                                                                                                             |
| `lib/presence.ts`                                 | Who's around: radio nodes heard and IRC nicks in our channels, one entry per person (bridged `name\|mt` nicks matched to radio nodes).                                                                                                                                                                                                                      |
| `lib/search.ts`                                   | One search over every path: before typing who's close by, saved contacts and your rooms; typed, rooms and people by name, nick or node, closest first. Shown on chats by `lib/ui/find.ts`.                                                                                                                                                                  |
| `lib/meet.ts`                                     | Adding someone in person over a Noise stream: three words from the handshake, both confirm, cards swapped. Its screen is `lib/ui/meet.ts`; carrying it over Bluetooth is next.                                                                                                                                                                              |
| `packages/`                                       | Our own native addons (C++, Java and Objective-C, built like bare-navigation-android): notifications, a foreground service, opening links. Compiled by `scripts/build-addons.sh`.                                                                                                                                                                           |
| `app.ts`                                          | Entry: wires Messenger, UI, radio and TLS IRC.                                                                                                                                                                                                                                                                                                              |
| `test/*.ts`, `test.ts`                            | bare-tap tests with fake radio and fake IRC stream.                                                                                                                                                                                                                                                                                                         |
| `docs/design.md`, `docs/plan.md`                  | The design and the phased plan. Update them when a decision changes.                                                                                                                                                                                                                                                                                        |
| `.claude/skills/`                                 | `ekho` (the working loop) and `js-house-style` (the Holepunch style guide).                                                                                                                                                                                                                                                                                 |
>>>>>>> origin/main

## Conventions

- **One open pull request at a time.** Add each change to it rather than opening another: every merge to `main` that changes the app makes a release, and a release per commit is noise. If it's merged while work goes on, the next changes start the next one.
- **Every feature updates the wiki.** The wiki's pages live in `docs/wiki/` and are published to the GitHub wiki on merge (`.github/workflows/wiki.yml`). A change people will notice updates its page in the same PR, with a screenshot from the Screens workflow where it helps; the README links to the wiki rather than describing everything.
- **Conventional Commits** for commit messages (`feat(irc): ...`, `fix(ci): ...`, `docs: ...`) and branch names (`feat/contacts-ui`, `fix/ble-reconnect`).
- **Dependencies match npm.** Take versions from `npm view <name> version`, never from a clone or memory, and declare peer dependencies of what we use (bare-meshtastic needs `bare-logger`). The APK workflow prints each declared range next to the latest published version.
- **Android back** comes from `bare-navigation-android` (Holepunch's): it needs minSdk 33 and `enableOnBackInvokedCallback` in the manifest, and it's Android only, so `app.ts` imports it only there and the macOS build defers it. `Ui.goBack()` decides; false lets Android leave the app.
- **Releases are automatic:** every merge to `main` that changes more than docs (`**.md`, `docs/`, `.claude/`, the screenshot script) runs `.github/workflows/release.yml`, which works out the next version from the commits, builds the APK and publishes a GitHub release. Don't tag by hand.
- **Watch every workflow** after a push (Integrate and APK), not just the one you changed.
- **TypeScript, erasable syntax only.** Bare strips types natively and rejects anything that isn't erasable (enums, namespaces, parameter properties). No `private` keyword either; use the `_name` convention. `tsconfig.json` sets `erasableSyntaxOnly`.
- **ESM with explicit `.ts` imports** (`import Heard from './heard.ts'`), and `import type` for types.
- **CommonJS dependencies are default-imported, then destructured** (`import native from 'bare-native'; const { View } = native`). Don't rely on named imports from CJS.
- **Holepunch JS house style** (full guide in `.claude/skills/js-house-style`; apply its review checklist to every change): small single-purpose modules; `(required, opts = {})` constructors; all fields declared in the constructor; no async in constructors; no defensive guards (caller bugs crash; operational failures surface as `failed` states or `error` events); `b4a`, never the `Buffer` global; `bare-events` for emitters.
- **Formatting:** `prettier-config-holepunch` (no semicolons, single quotes, 100 columns, no trailing commas). Lint with `lunte`.
- **Tests:** `bare-native-test` running `bare-tap` tests (`npm test`). Test the public API the way a user of the module calls it; never pin misuse behaviour.

## Running

```
npm install
npm test             # bare-native-test test.ts
npm run lint         # prettier --check . && lunte
npm run typecheck    # tsc --noEmit
npm start            # bare-build with the bare-native runtime; add --host <platform>-<arch>
```

The pure logic (irc, heard, contacts, messenger) also runs under Node 22.18+ with its built-in type stripping, given stand-ins for `bare-events`, `b4a` and `bare-tap`. That's how the first attempt was checked, since the session that wrote it had no npm registry access.

## State of the first attempt

- **Verified:** the 24 tests in `test/` pass under Node type stripping, and the APK builds in CI (`.github/workflows/apk.yml`).
- **Not verified:** nothing has run on a device yet. `lib/radio.ts`, `lib/ui.ts` and `app.ts` were written against the READMEs of bare-native, bare-meshtastic, bare-bluetooth and bare-tls. Expect fixes on first launch.
- **Tests on Bare:** `npm test` runs bare-native-test with `--out test/native`. Its generated wrapper is CommonJS, so `test/native/package.json` sets `"type": "commonjs"` there; the rest of the package is ESM.

## Next steps

Roughly in order:

1. **Run it on a phone** over Bluetooth with the v0.1.0 APK, and on a desktop with a T1000-E over USB; fix what breaks. Expect `lib/radio.ts`, `lib/ui.ts` and `app.ts` to need fixes.
2. **IRC setup self-test:** send a code from the user's nick to their own node via the bridge and confirm it arrives. Needs the bridge's addressing for a DM to a node (see open questions).
3. **Over-the-air updates with Pear** (experiment, see `docs/plan.md`).
4. **Navigation and Bluetooth:** settings with paths, one search on chats (no tab bar), adding in person and chatting over Bluetooth by replicated logs are done; next trying them on two phones, logs for your other devices, rooms of many, and a typed code (`docs/plan.md`). Light mode after.
5. **bare-meshtastic gaps** (better fixed upstream, in holepunchto/bare-meshtastic):
   - reactions and replies: `Data` needs the reply-to ID and emoji flag fields;
   - an event for every packet received, on any port, so `Heard` sees all traffic and ekho can receive private-port packets (dropped today);
   - `from` on `ack`, to tell "relayed" from "delivered";
   - an event when a packet has gone out over the air, for a "sent" state;
   - whether a received packet was encrypted per contact (so a shared mailbox address can't be spoofed);
   - the channel a packet arrived on (MeshPacket field 3): without it, every LoRa channel message lands in the mesh channel;
   - `last_heard` and `device_metrics` in the node list (NodeInfo fields 5 and 6): battery, channel use, and who was heard before ekho connected.
6. **Running in the background:** done, not yet tried on a phone. `packages/bare-foreground-service-android` keeps the process alive (Bare keeps running while suspended as long as sockets are open), holds a wake lock while IRC is wanted, asks for unrestricted battery, keeps back from closing ekho, and says when it stopped; `packages/bare-notifications-android` shows messages; see `docs/connections.md`. Swiping from recents still ends it (bare-ndk exits when its activity is destroyed). Move both to their own repos once they work.
7. **Reactions:** over LoRa once bare-meshtastic supports them; over IRC as a short text message.

## Phase 2: big files over P2P (decided, not started)

Keep it focused: follow the mailbox pattern from [cero-base](https://github.com/lekinox/cero-base/blob/main/docs/core.md) (address from a secret, sealed note in a fresh core, announced on a topic derived from the address via protomux-wakeup). Follow the pattern; don't depend on cero-base. Detail in `docs/design.md`.

1. Each install has a mailbox secret; its public key is the address.
2. Share the address in a private-port LoRa direct message (accepted only if encrypted per contact) or by QR. Knowing a contact's address is what enables the attach button.
3. A file is an encrypted Hyperdrive or Hypercore; its keys go in a note sealed to the recipient's address.
4. The recipient's inbox fetches and opens the note, then replicates the drive.
5. Mirrors for offline recipients are later, not MVP.

Privacy first: nothing usable in the clear, notes anonymous unless signed. Accepted trade-off: anyone holding your address can see when your inbox is online, so only contacts get it, the inbox runs only in the foreground, and the address can be rotated.

## What irc.motaba.net told us

From the server's welcome, MOTD and NickServ (seen on 2026-11-25):

- **Accounts:** only registered nicks may stay. NickServ gives 60 seconds to `IDENTIFY` and suggests SASL PLAIN, which ekho uses (falling back to `IDENTIFY`). One connection per nick: a second gets 433, so ekho reclaims a ghosted nick (see `docs/connections.md`).
- **Channels:** the server joins everyone to `#bulgaria`, ekho's mesh channel. ekho asks for `LIST` once logged in and shows the rest as a list to join or leave (saved, rejoined on reconnect); those are IRC only. Regional ones are bridged too: `#blagoevgrad`, `#sandanski`, `#sofia`, `#silistra`, `#bansko`, `#burgas`, `#gabrovo`, `#petrich`, `#shumen`, `#varna`, `#vratsa`, `#vt`, `#gorna`. Joining a channel that doesn't exist creates it (ekho once made `#mesh`).
- **Mesh users** appear as nicks with a suffix: `name|mt` (Meshtastic), `name|mc` (MeshCore), `name|bc` (Bitchat). The name is the node's long name with spaces as `_`, cut to fit `NICKLEN=30` (the user's T1000-E, long name "Dom", is `Dom|mt`). A DM to a node is a PRIVMSG to that nick: mirco (an operator in #bulgaria) confirmed DMs work IRC to IRC and IRC to a Meshtastic node (`/msg Dom|mt hi`).
- **Airtime:** one message per 10 s goes out to the mesh, 150 bytes at most; faster ones wait their turn. `lib/irc.ts` splits at 400 characters today, which is too long.
- **Hosts** are cloaked (`~dom@64a18efa92.irc`), so the IP isn't shown.

## Meshtastic over Bluetooth: what the README example leaves out

`lib/radio.ts` follows the BLE example in the bare-meshtastic README, plus three things it misses (found on a real T1000-E with Android):

- Android ignores the service filter in `discoverServices`, so pick the Meshtastic service by UUID rather than `services[0]`.
- Request an MTU of 512 before syncing, as the [Meshtastic client API](https://meshtastic.org/docs/development/device/client-api/) asks; Android starts at 23. A no-op on Apple.
- On any failure, hang up: disconnect the radio and stop the scan, or it stays connected to the phone, stops advertising, and the next attempt never finds it.

## Open questions

- Which IRC channel pairs with the radio's primary channel? Nothing sets it for a new install; existing users keep `#bulgaria`. Choosing it in the app is open.
- Can the T1000-E sign an arbitrary message with its key (XEdDSA), asked over Bluetooth? That would let app users verify each other on IRC.
- Would motaba add a verified nick-to-node link?
- What window should "recently heard" use? 15 minutes is a placeholder.
