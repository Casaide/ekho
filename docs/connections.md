# Connections: radio and IRC

How ekho keeps its two connections up, and why. Read this before touching `lib/link.ts`, `lib/radio.ts`, `lib/irc.ts` or the link wiring in `app.ts`.

## What went wrong before

Connection state lived in three places (the app, the UI and the Messenger), nothing remembered what the user wanted, and Android's lifecycle wasn't handled. On a phone that meant:

- **Pausing silently killed IRC.** bare-ndk's `Activity.java` calls `suspend()` in `onPause`, so leaving the app (another app, the notification shade, the lock screen) stops the event loop. The IRC socket goes quiet, and Android or the server drops it ("software caused connection abort").
- **Closing left a ghost.** `onDestroy` calls `System.exit(0)` with no QUIT. motaba keeps the nick logged in for minutes, so the next login gets `433 Nickname is already in use`.
- **Nothing came back** after a pause or a restart, and the screen said "irc off" or "connect" while the truth was elsewhere.

## The model

`lib/link.ts` is one connection that should stay up while it's wanted. Each link has a single state, which is what the screen shows:

| State        | Meaning                                                                 |
| ------------ | ----------------------------------------------------------------------- |
| `off`        | Not wanted, or paused (detail `paused`).                                |
| `connecting` | An attempt is under way; `detail` says which step.                      |
| `on`         | Connected and usable.                                                   |
| `waiting`    | Dropped or failed; retrying in 5 s, then 15 s, then every minute.       |
| `failed`     | Needs the user (wrong password, Bluetooth off or blocked). No retrying. |

- `start()` wants it up; `stop()` doesn't, and closes it. A connection that opens after `stop()` is closed straight away.
- `pause()` closes it but keeps wanting it; `resume()` reconnects. ekho no longer pauses IRC when Android suspends it (see below); the methods stay for links that need them.

## Android pauses: keep IRC connected

motaba has no history (`CAP LS` offers only `sasl=PLAIN`, and `005` has no `CHATHISTORY`), so anything said while ekho isn't connected is lost for good. An earlier version quit IRC on every pause and logged back in on return; on a phone that's a gap every time the shade comes down or another app opens.

With an always-on device linked and holding the nick, the phone leaves IRC to it and reads what it missed from that device's history core (see docs/design.md, History in each device's core). The two never ghost each other. Without one:

Now IRC stays connected through a pause. The system keeps the socket and buffers what the server sends, so a pause shorter than the server's ping timeout (a couple of minutes) loses nothing. On return, `Irc.probe()` sends a PING: any line back, buffered ones included, means it's alive. No answer within 5 s destroys the socket, and the IRC link's first retry is immediate, so it's back in about a second, reclaiming the nick from the dead session if need be. QUIT is sent only on `exit`.

- A connect function rejects with `FatalError` for what only the user can fix; anything else is retried.
- Retrying starts over only once a connection has stayed up 30 s. A server that takes the connection and hangs up at once keeps backing off: a Nostr relay doing that, with its first retry immediate, once kept the app redrawing flat out and drew nothing on the first run.

- **Progress is drawn at a pace, never once per step.** Each drawing builds the screen anew, and Android closes an app holding over 51,200 references to views not yet collected. A radio sending its list with settings open once drew it 16 times a second, and ekho closed. So the count is said once a second (`lib/sync.ts`), the radio's and IRC's progress is drawn through `Ui.schedule`, which waits longer, up to a second, while more keeps coming. Only a new state (off, connecting, on) is drawn at once, as it's often a button just tapped.

What's wanted is saved (`wanted.radio`, `wanted.irc` in `state.json`). Connecting or logging in sets it, disconnecting or logging out clears it, and on start ekho brings back what was wanted.

## IRC

- **SASL PLAIN during the handshake** when the server offers it (motaba does): `CAP LS 302`, `CAP REQ :sasl`, `AUTHENTICATE PLAIN`, then the credentials; `900` means logged in. A wrong password is `904`, reported as `LOGIN_FAILED` and treated as fatal. Without SASL, ekho falls back to NickServ `IDENTIFY` after `001`.
- **Reclaiming a ghosted nick:** on `433` with a password, ekho logs in as `nick_`, asks NickServ to `GHOST` the old session, then takes the nick back.
- **Dead connections:** a server silent for 2 minutes is pinged; silent 30 s more, the connection counts as closed at once and the link retries, while the socket is destroyed in the background. Waiting for the socket's own close isn't enough: a TLS socket over a dead link (a VPN dropping, say) can take hours to close once destroyed, and meanwhile the always-on device stayed "on", heard nothing, and marked sends as sent (seen on the Pi on 2026-12-20, four hours lost).
- The link counts IRC as `on` at `001`. `messenger.irc.nick` is the nick in use.

## Radio

- The radio link stays up through a pause: Bluetooth outlives it, and the radio queues packets for the phone until ekho reads them.
- A disconnect after syncing destroys the bare-meshtastic client, whose `close` tells the link, which retries while the radio is wanted.
- Walking out of range isn't reported as a disconnect. On Android, bare-bluetooth reports a drop with a non-zero GATT status as an `error`, with no `disconnect` event, and out of range is status 8, the link supervision timeout. That comes some seconds after the radio was last reachable. So once synced, any Bluetooth or client error also ends the connection, the same way. Before this, those errors were ignored after syncing, and ekho showed the radio as connected long after it had gone.
- Bluetooth off, unsupported or not permitted is fatal, with a message saying what to do.
- **A scan that hears nothing starts over every 15 seconds** (`lib/scan.ts`). Android gives an app 5 scan starts in 30 seconds, for all of its Bluetooth together, and drops one past that without telling the app (`BluetoothLeScanner`: "If scanning too frequently, don't report anything to the app"). ble-swarm starts its scan over every 5 seconds while nobody is linked, which uses all 5; while ekho searched for contacts all the time, the radio's scan was often dropped and ekho said "still looking" for good, while the Meshtastic app, with 5 of its own, connected at once. A dropped start isn't counted, so starting over gets in once there's room. It also revives a scan Android has demoted for running too long.
- **Phones close by are searched for only now and then** (`lib/searching.ts`, `Nearby`): while **add in person** is on screen; for 10 seconds when Bluetooth comes on and every 5 minutes after, if a saved contact met in person isn't linked; and for 10 seconds on opening the chat of someone nothing else reaches. Either phone searching is enough for both to link. Searching all the time used battery and all of Android's 5 starts. ble-swarm can't be found, or hold a link, without also scanning, so its scan is held back rather than ble-swarm stopped, and on Android its starting over every 5 seconds is cut to every 15, plus one start after each phone it dials, which leaves the radio room. The short searches go on while the radio is looked for, as a radio left at home shouldn't hide people close by.
- **One radio, chosen, and never another by itself** (`lib/radio-choice.ts`). ekho used to connect to the first radio it heard, so someone with several got either one. The radio connected first is kept (`radio` in `state.json`), and from then on only that one is connected to, however long it's away. With none chosen, the first heard waits 3 seconds for others: alone it's taken, with others the user picks from a list, on the radio's card in setup and settings. **Use another radio** lets go of the one connected, as a radio in use doesn't advertise, and lists what's heard. Over Bluetooth it's known by the system's id, or by its name's ending, the last four of its node ID, for one so far used only over USB, restored from a backup, or used before there was a choice (its node ID is in `where.own`); any radio can have that name, so its node ID is then checked too. Over USB it's known by its node ID, the first thing it says: another radio plugged in is let go at once and Bluetooth is tried. With none chosen, the first USB port a radio answers on is taken, as plugging it in is a choice.
- **The node list has no time limit, only silence does** (`lib/sync.ts`, over Bluetooth and USB). bare-meshtastic gives the whole sync 15 seconds, however long the list; each node is a read of its own over Bluetooth, so a radio that knows many ran out, and the retry started over: a tester's never connected. The wait is now from the last thing received: 5 seconds quiet and the radio is asked again (an empty read with no word after it used to end it for good), 30 and the attempt ends saying what to do. Before the first answer it gets 90 seconds, as the first connection asks for the radio's PIN. Android runs one read at a time, so asking again can't help one that never comes back: that one ends at 30 seconds.
- **Disconnecting while it's still connecting lets go at once.** `Link` hands each attempt a `Stopping`, whose `onstop` hangs up; otherwise the attempt held the radio, which one phone at a time can use, until it gave up.
- **Battery** (`lib/battery.ts`): the radio's own entry in its node list has it, then its telemetry about once a minute. bare-meshtastic's `Client` drops both, so they're read from the messages themselves. Over 100 means plugged in; none, or 0, says nothing.
- See AGENTS.md for what the bare-meshtastic BLE example leaves out (service by UUID, MTU 512, hang up on failure).

## Staying alive in the background

Bare doesn't stop when suspended: `suspend` is an event, and the loop carries on while it has work, such as an open socket or a Bluetooth connection. It blocks only once it's idle. What stops ekho on Android is the system freezing or killing a backgrounded app, or ekho's own activity closing. `packages/bare-foreground-service-android` handles each, while the radio or IRC is wanted, Nostr relays or ntfy topics are on, or Bluetooth is on (`lib/background.ts` says what it shows). Bluetooth counts once ble-swarm has started, so a refused permission keeps nothing running; its links keep themselves alive, so it holds no wake lock:

- **A foreground service** keeps the process alive. Its ongoing notification reads "ekho is listening for messages" and shows the radio's state (not IRC's, which is in the app). Android lets only an app on screen start or change the service, so the notification catches up when ekho comes back.
- **Back doesn't close ekho.** bare-ndk's activity calls `System.exit(0)` in `onDestroy` (V8 can't start twice in one process), so finishing the activity ends the process. Back from chats used to do that. While the service runs, back now sends ekho to the background, as home does.
- **Awake while IRC is wanted.** With the screen off the CPU sleeps between packets, timers stop, and a server's PING can go unanswered until it drops ekho, losing what's said meanwhile (motaba keeps no history). The service holds a partial wake lock while IRC is wanted. Radio alone needs none, nor do Nostr and ntfy: relays keep what was sent, and a dropped socket reconnects and asks for what it missed: the T1000-E queues for the phone.
- **Unrestricted battery.** Battery optimisation, Doze and vendors' app killers (Samsung, Xiaomi, OnePlus and others) end backgrounded apps even with a foreground service. ekho asks once, with the system's dialog, to be left alone (`askedUnrestricted` in `state.json`). Changeable later in the app's battery settings.
- **Saying when it stopped.** If the process dies while a link is wanted (swiped away from recents, killed for memory, updated, the phone restarted), Bare can't come back by itself: its runtime lives in the activity, and Android won't open an activity from the background. The service is sticky, so the system restarts it, and it and a boot and update receiver post "Stopped listening for messages. Tap to start again." Turning every link off clears it, so nothing is said then.

Swiping ekho away from recents still ends it, as the activity is destroyed. Keeping the runtime through that needs bare-ndk to let the runtime outlive its activity (upstream).

Messages to you, and channel lines that name you, then show as notifications (`lib/notifier.ts`, through `packages/bare-notifications-android`). Tapping one opens its conversation. Reading a conversation removes its notification.

Both are native addons in C++ with a little Java, built like bare-navigation-android. They live in this repo until they have their own; `scripts/build-addons.sh` compiles them in CI before `npm install` copies them in (`install-links` in `.npmrc`). Neither has run on a phone yet.

## When Android kills ekho anyway

ekho's code lives in its activity (bare-ndk ends the process when the activity is destroyed), so whatever ends it, nothing of ekho can start again by itself: swiped from recents, ended by Android, a reboot, an update. The service then posts "ekho isn't running, so messages can't reach you" on a channel of its own that's heard (`stopped`), and records why (`killed`, `swiped`, `boot`, `update`); once ekho is open again it says why messages waited and what helps (`stopNotice` in `lib/background.ts`): battery limits, with a button to lift them, or a phone maker's own killer. A reboot or an update needs no word.

**Connections that drop while the phone sleeps.** Nostr relays and ntfy topics are WebSockets with no wake lock: a phone asleep runs no timers, so one that dropped quietly (a network change, a router forgetting it) would wait for messages that never come until the phone wakes. So while they're on, the service wakes the phone about every ten minutes (`check`, `CheckReceiver`, an inexact alarm allowed while idle, which Doze limits to about one in nine minutes) and holds it awake 30 seconds. ekho notices it slept (`lib/slept.ts`, ticking every 5 seconds) and pings every open socket; one that doesn't answer within 5 seconds is closed (`lib/probe.ts`), its link connects again, and the relay sends what was missed. Coming back on screen probes them too.

The foreground service keeps ekho running, but Android can still end it (memory, a force stop, some vendors' killers). Then a linked always-on device wakes it: it pushes an encrypted wake-up through the user's UnifiedPush app, and the push addon shows the notification without ekho running (docs/design.md, Notifications when ekho is closed). While that works and the always-on device holds the IRC nick, the service no longer holds a wake lock for IRC (`background()` with `woken`); it holds one again as soon as the phone's own IRC connects.

## Listening while ekho is closed

Nothing of ekho's JavaScript survives its activity, so direct messages over Nostr have a listener of their own, in Java, in a process of its own (`ListenService` in `packages/bare-foreground-service-android`, `android:process=":listen"`). A swipe ends ekho's process, not this one; after a reboot or an update `RestartReceiver` starts it again (a `remoteMessaging` foreground service, which Android allows from those broadcasts; `dataSync` it doesn't).

- **What it knows:** the person's Nostr key and its secret, their relays, the saved contacts' keys by name, with how ekho itself notifies of each (`chats`), and the keys muted (`files/listen.json`, in the app's private storage beside `state.json`, which already holds the same secret; written atomically by `listen()` from `lib/listening.ts`, read only by `ListenService.config()`, deleted when Nostr goes off, the device is linked or nothing is wanted). It asks each relay for gift wraps (kind 1059) tagged with that key, `since` two days and an hour back as NIP-59 puts their time up to two days in the past, and remembers what it took (`files/listen-seen.txt`).
- **Opening them:** NIP-44 and the bit of secp256k1 it needs are in Java (`Nip44.java`; Android has no secp256k1), checked against the NIP's test vectors and wraps made by nostr-tools (`packages/bare-foreground-service-android/test/check.sh`, run by Integrate). `Sealed.open` does the cheap checks first, opens the wrap, then the seal, and takes the sender from the seal: only the sender or we can seal to our shared key, so no signature check is needed for who wrote. The rumor must name the same sender and carry a numeric kind and time. Anything that doesn't open, or doesn't parse, is nothing. A wrap is known by a hash of its one-off key and its sealed bytes (decoded, as base64 can be written more than one way), never by the id it comes with, which nothing checks: a broken copy is another wrap, so it can't silence the real one, and the same message written out again is known as the same. Wraps are remembered by when they reached the phone, for as long as a relay may send them again (its backlog is asked for two days and an hour back) and a day more, so nothing is told twice however many come (with a cap of 20 000 for a flood beyond anyone's); a message written more than three days ago isn't told. What's told is what ekho would (`Told.java`): a saved contact's chat (kind 14) by name with their words, even one muted in a public chat, as ekho still brings their direct messages; someone not saved quietly, on a notification of its own, as "Someone new wrote to you" with none of their words, updated at most every five minutes and never kept awake for; nothing for a muted stranger, our own copies, files (ekho doesn't take them yet), or anything else (ekho's own data is sealed kind 30078). The first run ever, and anything while ekho is bound, is only noted, never opened. Contacts and mutes changed while ekho is off screen are written to the file (`listenWrite`, which starts and binds nothing), and the listener reads it again before telling.
- **Handover:** ekho binds to it while running. Bound, it only notes ids; ekho tells of its own messages. Once ekho's process is gone the binding goes too, and from then on each new message is told. Opening ekho binds again, which clears those notifications. The first run ever notes each relay's backlog until its EOSE without a word.
- **Floods:** a duplicate from another relay wakes nothing, the notification changes at most once a second, and only wraps not taken before count towards a limit: 60 new live ones and 500 stored ones a minute from each relay, counted apart in a minute a reconnect doesn't start again. Past it the rest are ignored until the minute ends; live ones ignored are asked for once more at the next check (the subscription made again: `since` brings them back, and what's known costs only a hash), stored ones aren't, so a relay holding more than that can't keep us asking. The relay is never dropped for it, so stored wraps sent again after a reconnect can't silence a good relay. Pings are written on a thread of their own, and a stale connection is closed at the socket before TLS (whose goodbye can block on a peer that doesn't read), so a relay that stops reading can't hold up the others. Control frames over 125 bytes end the connection. Timing uses the phone's uptime clock, not the wall clock.
- **Shown as ekho shows it** (`Chat.java`): one notification for each contact, on ekho's own `messages` channel, under the id `Notifier` gives them, and as their conversation when the key is one that proves a message is theirs (as `lib/trust.ts` has it). It had one for everyone on a channel of its own, so whatever was let through Do Not Disturb while ekho ran was held back once it was closed.
- **A tap** opens the chat of whoever wrote, by key, as a machine's does (`LinkActivity`, `anypath://chat/<key>`).
- **Spam:** a contact's messages sound as they do while ekho runs, once a second at most, showing the newest five lines until ekho is opened; strangers' is quiet.
- **Sign-in relays:** a relay that closes the subscription with `auth-required` or `restricted` is left alone for now (NIP-42 sign-in isn't built).
- **Dead sockets:** its own inexact alarm (`ListenAlarm`, in its process) wakes it about every ten minutes for 30 seconds (hourly while Android won't start it again), pings each relay and reconnects one that doesn't pong within 10 seconds; a new network does the same. Its own WebSocket client (`WebSocket.java`), since the addon has no Gradle for a library.
- **Never in ekho's way:** a separate process, so nothing it does can stop ekho starting; `listen()` is guarded like every native call.
- **Known gaps:** a message the listener missed while ekho was open (its socket down then) can be told once after ekho closes. A stranger's message is told quietly, at most once a second, but it is told. People in your private channels who aren't saved show as someone new.
- **Wake lock:** held while a new wrap waits to be noted or told, ten seconds at most each time, and let go once there are none. A relay flooding new wraps can keep it held only within the limits above.
- **Retries:** waits of 5 s, 15 s, a minute, then five, and a connection counts as good (waits start over) only once it got to the relay's stored events' end or lasted a minute, so a relay that drops us at once isn't tried every 5 seconds.
- **Off screen and not kept running:** ekho lets the binding go on going off screen (`listen(config, false)`), as Android may freeze it, and binds again on coming back, which also starts the listener again if it went.
- **Not covered:** Bluetooth, IRC and the radio still need ekho running. A force stop ends the listener too, and Android starts nothing of an app the person force-stopped until they open it.

## Testing

- `test/link.ts`: every state change, with timers run by hand.
- `test/irc.ts`: SASL, a wrong password, the fallback to NickServ, reclaiming, the silence check.
- `test/ui.ts`: the setup section through each link state, on real bare-native.
- The whole app was also driven against a scripted IRC server under Node: auto-login, a drop (reconnected at once), a pause it survives, a pause the server gave up on, a wrong password.
