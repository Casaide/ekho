# ekho plan

What we're building, in order. Each phase is usable on its own. Tick items off as they land, and keep this in step with `AGENTS.md`.

## Phase 1: LoRa messenger with IRC fallback

The app replaces the Meshtastic app on the phone, and adds IRC when no nodes are heard.

- [x] Core: messenger with the routing rule, delivery states, retry and send via IRC (`lib/messenger.ts`)
- [x] IRC client with NickServ register and identify (`lib/irc.ts`)
- [x] Last-heard tracking and contacts (`lib/heard.ts`, `lib/contacts.ts`)
- [x] First bare-native UI and app wiring (written, not yet run)
- [ ] Run on desktop with a T1000-E over USB; fix what breaks (ekho connects over USB when the radio is plugged in, else Bluetooth: `lib/serial.ts`, bare-serialport)
- [x] Android Bluetooth permissions in the manifest; APK built in CI, a release with the APK on every merge to `main`
- [ ] Run on a phone over Bluetooth; fix what breaks
- [x] A long node list no longer runs out of time, and a silent radio is asked again (`lib/sync.ts`); to confirm with the tester whose radio never finished
- [x] Several radios: pick one from a list, and ekho stays with it (`lib/radio-choice.ts`); to confirm with the tester who has more than one
- [x] The radio's battery, on its card and at the top of chats when low, here and on linked devices (`lib/battery.ts`)
- [x] The sender's picture or signal in a conversation notification (untested on a phone)
- [x] Persistence: contacts, threads, IRC credentials (password stays on the device)
- [x] First-run setup: choose paths, radio channels shown or hidden, any IRC server, nick, and channels; nothing public joined by default, and channels a server forces on us are left (`lib/setup.ts`, `lib/ui/onboarding.ts`)
- [x] First run refreshed: a profile step, Nostr on by default with the well-known relays and what's lost without it, and the summary showing both
- [ ] Choose which IRC channel pairs with the radio's primary channel, in the app
- [x] A chat for each radio channel, shown or hidden on its own (`lib/radio-rooms.ts`; the channel is read from the raw packet, `lib/answers.ts`)
- [x] What you write goes out in a language picked from the options in the message box (`lib/ui/options.ts`, where more options for a message can go), kept by each chat, with the translation shown before it goes
- [x] The map: radios where they last said they were, with places over it, coastlines and borders, and radios near each other as one, offline (`lib/map.ts`, `lib/ground.ts`, `lib/where.ts`, `lib/ui/map.ts`); untested on a phone
- [x] A conversation stays in place while translations come in; older messages load and translate as you scroll to them
- [ ] IRC self-test that sends a code from your nick to your own node through the bridge
- [x] Contacts UI: every known address on the contact page and on each message, join two contacts as one person, optional alias
- [x] Contacts are only people you save (save to contacts on their page); everyone else heard is around now, one search
- [x] Requests: direct messages from anyone not saved, by radio, IRC or close by, wait apart from chats with one quiet notification
- [x] On Nostr only people you added get through, and someone far away is added by swapping keys (`lib/added.ts`, `lib/ui/swap.ts`)
- [x] Saved contacts as Android conversation notifications, so marking one priority lets them through Do Not Disturb (`packages/bare-notifications-android`), untested on a phone
- [ ] Link a saved contact to a phone contact (system picker), so starred contacts get through too
- [ ] macOS Focus: communication notifications, once the Mac build is signed with a developer account
- [x] Reactions and replies on LoRa as Meshtastic has them (`lib/answers.ts`), over IRC as a new text message; untested with a stock app
- [x] Settings tab in place of the radio tab: paths in the order tried (bluetooth, radio, nostr, irc), each with its own screen; devices with the always-on device; translate, radio channel messages and the log
- [x] One search on chats in place of the contacts and channels tabs: close by first (Bluetooth, radio heard, saved), then people and rooms on every path; no tab bar, settings from a gear
- [x] Meeting someone in person over any Noise stream: three words from the handshake on both phones, both confirm, cards swapped and saved (`lib/meet.ts`, `lib/ui/meet.ts`)
- [x] Carry it over Bluetooth (ble-swarm, on an `ekho/meet` protomux channel opened only while both phones are looking), close-by contacts in search, the onboarding step (`lib/nearby.ts`)
- [x] Chat over Bluetooth by replication: each conversation met in person is a set of logs, one per device (anypath `LogCarrier`), replicated over each Bluetooth link to a phone in that conversation, so messages wait while apart and spread through any device in the conversation; tried first while their phone is linked
- [x] Bluetooth links use a key new each run, with each phone's identity proved inside the link; pending sends survive a restart; meetings cut short and deleted contacts leave no logs; Android backup off
- [ ] Try it on two phones, and alongside the radio's own Bluetooth link
- [x] Verified contacts: met in person, their card's keys kept as proofs per path; shown as no mark, only a few words where their key or login changed; only proven ones are priority conversations
- [x] Their IRC login on the card, IRC account-tag, and "not their usual login" when the server names someone else's account
- [x] Keys added later, signed by the phone you met (a Nostr key, an IRC login), and Nostr keys retired
- [ ] Their radio's public key on the card; forgetting that someone was met
- [ ] Retiring a key (a lost phone) and un-verifying someone: retired keys kept as such, so they stop proving
- [x] Radio direct messages: locked to their radio whenever both can, said per person before sending, and known to be from their radio when they came locked; untested on real radios
- [x] Setting up a radio: by country (Bulgaria's own settings first), speed, names, position, from a link and to share; tried on simulated firmware, not on a real radio. Later: more countries' own settings, the rest of what Meshtastic can set
- [ ] Hand a conversation's logs to your other devices and theirs (laptop, always-on), and existing contacts their keys over Nostr
- [ ] Rooms of many over Bluetooth: a room started in person, every member following every log
- [ ] A typed code as a fallback for adding in person
- [ ] QR as another fallback, once there's a camera addon
- [x] Places a bridge copies onto an IRC channel: noticed from the copies, offered as one chat, sent once through the channel, copies folded; your own echo shown as yours
- [x] Spam in public chats: per-sender limits, floods, mute, folded repeats, plain links from strangers, look-alike names
- [x] Lines that look automated: canned phrases, word-for-word repeats, answers faster than typing, marked and never hidden
- [x] Signal reports from MeshCore apps and test bots in one quiet line, the numbers on a tap; untested on a phone
- [ ] Proof of work in places, as a pass during floods, and on our own place messages
- [x] Places named for their towns: an offline town list (GeoNames, towns of 1000 people or more, `lib/towns.txt` built by `scripts/towns.cjs`), the biggest town in a place, or the nearest one around it
- [x] Typing a town to find its place (places screen; the search on chats doesn't list places yet)
- [x] Who's in places and when someone last wrote: under a place's name, and on the map once asked for (`lib/busy.ts`, `lib/watching.ts`); untested on a phone
- [x] Profiles: a picture, name and about line for saved contacts, over Bluetooth links and Nostr (`lib/profiles.ts`); untested on a phone
- [x] Signals: a picture drawn from each person's key or nick and each room's name for anyone without one (`lib/sigil.ts`)
- [x] Profiles: drag-and-zoom crop, and mirrored to a linked Mac (feed format 7); untested on a phone
- [x] A picture for a private radio channel, shared with everyone in it over Nostr and Bluetooth (`lib/rooms.ts`); untested on a phone
- [x] People in a private radio channel see each other's name and picture, with a switch per channel, and a private chat is a tap away; untested on a phone
- [x] Make a private radio channel, hand it to people, add one you were sent, and leave it (`lib/channel-link.ts`, `lib/channel-writer.ts`); not tried on a real radio
- [x] Connect with someone known only from IRC or the radio: Nostr keys swapped over the way you talk, once both say yes (`lib/connect.ts`); untested on a phone
- [ ] Rooms next: a radio on someone's card, checked by a code sent to it over LoRa
- [ ] Rooms after that: finding members directly over the internet, off until switched on; files once both agree
- [x] A profile anyone may see, off by default: shown to ekho users who haven't added you, found by your Nostr key or your nick on IRC (`lib/public-profiles.ts`)
- [ ] Profiles next: a chat line when a picture changes, public profiles on a linked Mac and for people known only by their radio
- [x] Direct connections to contacts over the internet, once both say yes, with no topics (`lib/direct.ts`, `lib/agreements.ts`); untested on a phone, battery not measured
- [x] Photos and files by the relay two people keep to (`lib/file-relay.ts`); untried on phones and a real relay
- [x] Said where a photo waits what for, their ekho closed or two networks that can't connect
- [x] Two looks, signal and calm, each in four colours, chosen in the first run and in settings, with ekho's own scrollbar; calm untested on a phone
- [ ] Mockup fidelity: light mode (a light theme in `lib/theme.ts`, following the system)
- [x] Keep running in the background (foreground service) and notify of messages to you: `packages/`, untested on a phone
- [x] What notifies you, chosen per channel: all messages, only your name, or nothing, on the phone, a linked Mac and the always-on device; untested on a phone
- [x] Stay running: back sends ekho to the background, a wake lock while IRC is wanted, ask once for unrestricted battery, and a notification when it stopped; untested on a phone
- [ ] Survive being swiped from recents: needs bare-ndk to keep the runtime when its activity is destroyed
- [ ] Move `packages/*` to their own repos once they work on a phone

Upstream, in bare-meshtastic (see `docs/design.md` for detail):

- [ ] Reply-to ID and emoji flag on `Data`
- [ ] An event for every packet received, on any port
- [ ] `from` on `ack`
- [ ] An event when a packet is sent over the air
- [ ] Whether a packet was encrypted per contact, and asking for it (done here meanwhile)

- [x] ekho never dies on start: each feature starts on its own, saved state checked part by part and kept aside when it won't load, errors kept in a file, and every PR boots the Linux build with old, damaged and wrong-typed state (an Android emulator does the same by hand before a store release)
- [x] Opens quicker from closed: the code joined into two files, each page drawn once, what was drawn kept (docs/design.md, Opening quickly); timed on an emulator only

## Phase 2a: your devices share one history (design in docs/design.md)

First step, built (not yet tried on devices):

- [x] Link a Mac to the phone by a code; the phone's feed mirrors to it; it sends through the phone
- [x] Contacts, requests, mutes, reads, joins, places and topics from a linked device back to the phone; reads both ways; hidden lines, bridged places and phones close by mirrored
- [x] Link a device from the first run, and link or unlink without a restart
- [x] A linked Mac is told everything over its connection, with no log kept for it (`lib/live.ts`); untested on real devices
- [ ] Only what changed since on each connection, if sending the chats whole proves too much
- [x] Copy, cut, paste and select all with the keyboard on the Mac (`lib/app-menu/`)
- [x] An always-on device (a Pi) keeps IRC and the phone replays what it saw (`keeper.ts`, `lib/keeping.ts`): replaced by per-device history cores below
- [x] Each device that keeps IRC records its own carriers into its own history core; linked devices replicate it and see each other's IRC as a path; whichever holds the nick records IRC and they never ghost each other (anypath `history`)
- [x] Try the always-on device on a Raspberry Pi
- [x] The always-on device wakes a closed ekho on Android through UnifiedPush: encrypted wake-ups, retried until the push server takes them, shown by the push addon without ekho running; the IRC login and push setup sealed to the device they're for
- [ ] Try waking on a phone with ntfy and with Sunup, including after a force stop
- [x] Machines as contacts over ntfy: sealed and signed both ways, each with a push address of its own, added by a link
- [ ] Try a machine on a phone with a real push app and server
- [x] Machines over Nostr relays, chosen on the machine and added by the same link
- [x] A machine's question with its answers as buttons; untested on a phone
- [ ] Those buttons on the notification too
- [ ] Try a machine on relays on a phone, with ekho open and closed
- [x] Rooms: controls drawn from what each machine under a Master Control says it can do, over a direct connection
- [ ] Try a room on a phone
- [ ] Messages from a room while ekho is closed
- [ ] A room's controls on linked devices
- [ ] A LoRa gateway on the always-on device, so radio direct messages wake ekho too
- [ ] Wake a second phone of the same person
- [ ] Contacts, read markers and joins shared between devices (beedrive)
- [ ] History from trusted contacts, for conversations you shared (anypath `docs/history.md`)
- [x] Each device has its own Bluetooth key pair, swapped when linking; a link gives up if the other device never answers
- [ ] Link over Bluetooth too (ble-swarm, through anypath), so the phone and Mac stay in step offline

Then, once more than one device writes:

- [ ] A Hyperbee 2 per device, encrypted; messages, contacts and read markers written as they change
- [ ] Pair a device by QR: a shared secret, and a discovery topic derived from it
- [ ] A new device opens a paired bee and `move`s it onto its own core
- [ ] Merge by `createDiffStream`: messages as a union, the rest newest-wins, tombstones for removals
- [ ] Later: a blind peer holding the encrypted cores, for devices that are never online together

## Phase 2b: files of any size

In place of the mailbox first planned here: see docs/design.md (Files).

- [x] Offered over a private way, got with a tap, moved over Bluetooth or a direct connection, resumed after a drop
- [x] Saved to Downloads, and the copies ekho made deleted on both sides
- [x] Ends by itself after a week with nothing moved
- [ ] Tried between two real phones, over the internet and over Bluetooth, and with ekho off screen
- [ ] Rooms: members who aren't contacts, once a room can connect its members
- [ ] An always-on device holding a file for someone who's away
- [x] Android's share menu: words, links and files from other apps, into a chat's message box; checked on an emulator (`scripts/share-android.sh`), not yet on a phone
- [x] Chats right in Android's share menu, those last talked in, and Android told each time one is used
- [x] Voice notes: recorded on Android, played there and on a Mac
- [ ] Voice notes and the share menu's chats tried on a real phone
- [x] A private message with no private way waits and sends itself (#380)
- [x] Told when a message sent over Nostr reached their phone (#381)
- [ ] Both tried between two real phones
- [x] Photos shown in the chat, sent or got, and large with a tap; not yet on a phone
- [x] A private chat's photos, files and links in one place, from their info; not yet on a phone
- [x] A file offered while ekho is closed is told, by the listener for Nostr messages
- [ ] Sending from a linked Mac, and a picker on Linux

## Bitchat over Bluetooth

- [x] Bitchat's own mesh as a carrier (anypath `BitchatCarrier`), tested against its published examples
- [x] Connections to phones with Bitchat beside the radio's and contacts' own (`lib/bitchat-links.ts`)
- [x] The chat with everyone near, private messages with delivery marks, photos and files, catching up, a switch and a page (`lib/bitchat-near.ts`, `lib/ui/near.ts`)
- [ ] Try it with real Bitchat phones, Android and iPhone, with a radio connected and Bluetooth to contacts on
- [x] Private messages over Nostr to someone met there once they're away, as Bitchat's favourites are (`Contact.far`, not tried with a real Bitchat)
- [ ] The nearby chat and a radio channel as one: it would send on both, so it's the owner's choice
- [ ] macOS

## Radios from links and IRC

- [x] A Meshtastic contact link opens in ekho: whose radio, added to someone on a tap, its key given to your radio
- [x] The radio behind a bridged nick, offered from its whois
- [x] Your own radio as a link and a QR code
- [ ] Tried on a real radio: a key it didn't have, and one it had another of
- [ ] A key scanned in person as a proof, once direct messages say which key encrypted them

## Sending a position

- [x] A position in a chat shown on the map, and yours sent from your radio's or picked roughly
- [ ] Tried on a phone: the way there in its own maps app, and an iPhone's position heard by radio
- [ ] The phone's own location, asked for only when tapped (#173)

## Keeping to one relay

- [x] Agreed by both, started once each was heard through it, messages waiting while it's away
- [ ] Tried between two real phones with a relay on a private network, one of them leaving it and coming back

## Phase 2c: backup and restore

- [x] Everything in one file locked with a passphrase, restored on the first run or from settings
- [x] Conversations met in person go on both ways after a restore
- [ ] Tried from the APK to Play on a phone, with a Bluetooth conversation going on after; then the steps go in the wiki

## Storage and clean-up

- [x] Nothing written that nobody reads, and what it took given back
- [x] What nothing needs any more goes by itself; chats you left after a week
- [x] A page that says what ekho takes, and clears it
- [x] Private chats kept a month or whole, asked first, cleared from linked devices, logs and photos too
- [ ] The same for an always-on device's record of IRC
- [ ] Tried on two phones and a Mac: a month chosen, and the shared log cleared on one side
- [ ] A linked device's logs, up to what every device has read

## Notes to yourself

- [x] Notes on a page of their own, in the backup, copied to a relay of yours if you pick one
- [ ] Tried on a phone: copied to a private relay, and all back after restoring an old backup
- [x] Secrets among them, behind the phone's fingerprint or screen lock
- [ ] Secrets tried on a phone: set up, backed up, and opened again after a restore
- [ ] New keys for notes and secrets after losing a phone (#322)
- [ ] On a linked Mac, and a way to add one from a command

## Telling people about updates

- [x] A line in chats when a newer ekho is out, told over Nostr, and what's new after updating
- [x] Google Play's own prompt, for copies from Play
- [ ] Tried on a phone: a copy from Play through its prompt to the restart, and one from App Lounge

## Experiment: over-the-air updates with Pear

Ship JavaScript changes without a new APK: the signed APK is the native shell, and Pear delivers the app code inside it, so a published release reaches the phone automatically.

- [ ] Check how far Pear on mobile has got, and how it fits a bare-native app built with bare-build
- [ ] Load the app code from a Pear release instead of the bundle, keeping the bundle as the fallback when offline
- [ ] Decide how updates are trusted (signed releases from our key only) and how a bad update is rolled back

## Later

- Mirrors (blind peers) so notes and files wait for a recipient who's offline
- Shared folders on Hyperdrive. IPFS was considered and rejected: content also needs pinning to stay reachable, and it has no privacy (anyone with the CID can fetch it, and the network sees who asks)
- Group topics for private Meshtastic channels (public channels share the default key, so they get none)
- Rooftop or home hub: an always-on mailbox, announcing on the same pair topics
- MeshCore and Nostr adapters
- Signed identity between ekho users, if the T1000-E can sign
- A verified nick-to-node link in the motaba bridge (needs motaba)
