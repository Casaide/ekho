# ekho design

One phone app, paired with your own Meshtastic radio, where you message people, not networks. LoRa is the main path. IRC is a plain fallback for when no LoRa nodes are in range. Version 1 needs no hub and no MQTT.

This is the repo copy of the design doc ([live doc](https://claude.ai/artifact/FoQHiUT59zJwcn9gLDa5u2), [mockups](https://claude.ai/artifact/764MRSiCRXhoQuWgTLqC2b)). Where they differ, this file and `AGENTS.md` are the reference for the code.

## The idea

Today a community member runs two apps with two identities: the Meshtastic app (often proxying MQTT through the phone) and a separate IRC client. ekho replaces both. It talks to the T1000-E over Bluetooth and to IRC over the phone's internet, and shows one thread per person, whichever path carried each message.

It is a drop-in: nobody else needs the app. The people you message keep their stock Meshtastic apps or IRC clients.

## How it works today

```
                 Bluetooth                LoRa
  Phone app  <------------->  T1000-E  <-------->  LoRa mesh
  (threads,                  (your root           (friends on
   contacts)                  identity)            stock apps)
      :
      : internet, only when no nodes are heard
      v
  IRC server  <- - - IRC - - ->  mesh bridge   <---- LoRa ---->  mesh elsewhere
  one you choose                 (IRC <-> mesh, if the server has one)
  your registered nick
```

The phone pairs with the T1000-E over Bluetooth, and the T1000-E does all the LoRa. When no nodes are heard, the phone falls back to IRC over its own internet. The community's IRC server bridges into the mesh both ways, including direct messages to a single node, so people on LoRa still get messages you send over IRC.

## Identity

The T1000-E is who you are. It holds your Meshtastic node ID and the key pair the firmware uses for direct messages, and it's the device you carry. The phone is a screen and an internet link for it, so a lost phone loses nothing.

- **On LoRa,** your identity is your node: its ID, names and public key, as every stock Meshtastic app already sees it.
- **On IRC,** you are a registered nick. ekho links it to your node in your profile.
- **Contacts** are people, each with the addresses you link: their node, and their IRC nick if they have one. Links are yours, local and unsigned. Only people you save are contacts: anyone you have a conversation with keeps their addresses and thread, but isn't one until you tap **save to contacts** on their page. Messaging someone doesn't save them, and nobody was saved on upgrade. Everyone else heard is listed under **around now**, one search with your contacts. Saved contacts are what later lets someone through Do Not Disturb, and what strangers' messages are told apart from.
- **Message requests:** someone not saved who writes first, on any network (bridged nicks too), waits behind a `message requests` row at the top of chats until you reply (it becomes a chat), save them, or delete it. Their messages don't count as unread on the chats tab and share one quiet notification. Nothing is stored for it: a request is a conversation with nobody saved and nothing sent.
- **Do Not Disturb:** messages proven to be from a contact met in person (see Verified contacts below) notify as a conversation on Android (MessagingStyle, with a long-lived shortcut carrying the person), so the user can mark them a priority conversation, which Do Not Disturb can let through. ekho keeps its own contact list rather than the phone's address book: node IDs and nicks don't fit there, a Mac would need its own store anyway, and linked devices mirror ekho's. Linking a contact to a phone contact through the system picker (so starred contacts count too) and macOS Focus (communication notifications, which need a signed build with Apple's capability) are later.

**Verified contacts.** Encryption (the lock) says who can read a message; proof says who wrote it. Someone added in person is verified (`Contact.verified`, when), and the keys on their card are kept as `proofs`, each for its own path: their Nostr key, their phone's identity key, and the log each of their devices writes. Node IDs and nicks stay addresses: they say where to reach someone, never who wrote something. Each carrier reports what proved a received message (anypath's `Incoming.proof`), kept on the message, and `lib/trust.ts` marks a message from a verified contact `proven` when that proof is one of their keys for that path, else `unproven`, shown as a check or the words "not proven", explained in plain words in the message's details. Folded copies take the stronger proof. Only what the meeting proved picks which existing contact is verified: the phone's key (checked against the link) or a Nostr key that signed the meeting's handshake (Schnorr, over a hash under ekho's own name); a node, nick or unsigned Nostr key on a card is only a claim, added where nobody else has it, and "same person as" joins the rest as the user decides. Only proven messages are priority conversations (Do Not Disturb). Contacts with a phone key from before this were met in person and become verified on an unknown date, with their phone and log keys, but not their Nostr keys, which might have been typed in. Before this, a meeting also joined whoever held the card's node or nick, so such a contact's node and nick may not be theirs: messages over those still show "not proven". Proving paths: Nostr (the seal's signature), Bluetooth chat (a log only that device writes); later LoRa direct messages encrypted to your radio, once bare-meshtastic reports `pki_encrypted` and the sender's key (firmware before 2.7.15 also accepted spoofable channel-key DMs). Never proving: LoRa channels, IRC nicks, bridged `|mt`/`|mc`/`|bc`/`|ns` names, Bitchat places, ntfy. The card also carries the IRC account someone logs in with, and on which server (only when they log in with a password: without one the nick is anyone's). ekho asks every server for IRCv3 `account-tag` and keeps the account a message is tagged with (never a client's `+` tag), with the server's host. That's the server's word, so it never earns the check; but when a line from the nick they gave comes from a different account than the one they gave you on that server, the message is `suspect` and shows "may not be them", in channels too. Logins are kept apart from proofs (`Contact.logins`), as they never prove anything. Their other nicks (a bridge's `name|mt`) log in as whoever runs them, so they're never compared. Only live lines carry the server: a line from a linked device's history may be from before a server change. On a server that labels accounts, a live line from their nick with no account is the server saying nobody is logged in, so it is `suspect` too (`Message.unnamed`); a server without the label says nothing, and its lines stay "not proven". **Keys added later** (`lib/keys.ts`). Whenever this install's keys change (its Nostr key, an IRC login) it tells everyone it met, as data for the app (anypath `Outgoing.data`: sealed Nostr application data or a log entry, never a chat line), retried whenever a path comes up until each has it (`Contact.told`, set once it's sent, or delivered over Bluetooth). The announcement lists every key in use now, with a `seq` that's a time (so a reinstall starts above the last). Its anchor, the phone key the receiver got in person, signs the whole announcement, and each Nostr key signs the anchor: a leaked Nostr key can't change anyone's keys, and nobody can pass off someone else's key, whichever path brought it. It's taken only for a verified contact whose phone key is the anchor, only when newer than the last (`Contact.keysSeq`) and not from the future. New Nostr keys become proofs (`how: 'sent'`) and are messaged first; one held by an unverified contact joins them (the key signed it), one held by someone else you met is left alone and said so. A Nostr key they no longer list is retired: it proves only what came before (`Proof.retired`), is taken off them, so its messages start someone new, and is never taken back. A notice says what changed in their conversation (`Message.notice`: never unread, notified or translated). Each of their installs (a phone, a laptop met separately) has its own order (`Contact.seqs`, by phone key) and only retires the Nostr keys that came with it (`Proof.anchor`); meeting again in person brings a stopped key back as met. Announcements carry a format version, and go only over a path that reaches them now. A new phone can't announce itself (it has no key they met), so it's met again, and a lost phone can't be revoked from afar: its key keeps signing until you meet again (a known limit). Next: the radio key on the card, and forgetting that someone was met.

**IRC registration.** Many servers (irc.motaba.net among them) ask new nicks to register with a password. ekho does it once at setup: pick a nick (suggested from your node's short name), register with NickServ, verify by email if asked, store the password on the device. After that it logs in on every connect.

**The bridge sees two people.** The motaba bridge doesn't know your nick and your node are the same person. A message you send over IRC reaches the mesh from the bridge under your nick, not from your node, so stock users see someone else, and their replies go to the bridge. ekho still threads both into one conversation on your side.

**Impersonation**, weakest protection first. ekho once tagged IRC messages with your node ID (`text [!e2f4a910]`); it confused people and proved nothing, as anyone can type it, so it's gone.

1. **Registered nick:** NickServ stops others using your exact nick, if the server enforces it. It doesn't stop look-alikes.
2. **Signed messages:** newer Meshtastic messages have a field for an XEdDSA signature with the node's key. If the T1000-E can be asked to sign, other ekho users could verify you on IRC. Stock users still couldn't.
3. **Verified link in the bridge:** motaba ties a nick to a node with a code sent over LoRa and confirmed on IRC. The only layer that protects people without ekho.

## Sending and receiving

LoRa first, every time it can reach; IRC only when it can't. The path is shown on every message.

**Choosing the path:**

1. Any node heard in the last few minutes: send over LoRa.
2. No nodes heard: send over IRC, which the bridge carries into the mesh.
3. For one person, LoRa only if the radio knows their node (heard this session, or in its node list); otherwise IRC if they have a nick. The radio can't reach a node it has never heard of, so trying would only fail after its retries. With no nick either, the message fails at once.

That's the whole rule. A failed LoRa message is never moved to IRC automatically; it offers **retry on LoRa** and **send via IRC**, and you decide. Never send both ways at once: the bridge mirrors one path onto the other, so both would arrive twice on stock clients.

"Heard" means any packet from a node (message, position, telemetry), not node info, which radios broadcast only every 3 hours by default. Heard times are saved with the app's state, so a restart or an update keeps the nodes heard inside the window: the radio reconnects in seconds, but a quiet mesh can take minutes to send a packet, and the radio's node list doesn't say when each node was last heard (bare-meshtastic leaves out `last_heard`). They're saved once a minute while the radio is up, since an update ends ekho without warning; older ones are dropped on start, and one ahead of the clock counts as now. A different radio connected inside the window is taken to know the same nodes, as it is within a session.

**What each path carries:**

| Feature                     | LoRa (Meshtastic)                                   | IRC                                                         |
| --------------------------- | --------------------------------------------------- | ----------------------------------------------------------- |
| Direct and channel messages | Yes                                                 | Yes                                                         |
| Reactions and replies       | Yes                                                 | Sent as a new text message: `↩️ "name: two words…": answer` |
| Replies                     | Yes                                                 | Quoted as text                                              |
| Delivery acknowledgement    | Yes, from the mesh                                  | No; sent only                                               |
| Encryption                  | Channel key, or per-contact key for direct messages | TLS to the server only                                      |
| Position and telemetry      | Yes                                                 | No                                                          |
| Message length              | About 200 bytes                                     | About 400 bytes per line                                    |

**Delivery states on LoRa:**

| State     | Meaning                                                                     |
| --------- | --------------------------------------------------------------------------- |
| Sending   | Queued on the radio, waiting for airtime                                    |
| Sent      | Transmitted by your radio (needs a bare-meshtastic event; not shown yet)    |
| Relayed   | Another node passed it on (needs the ack sender from bare-meshtastic)       |
| Delivered | The recipient's node acknowledged it                                        |
| Failed    | No acknowledgement after the radio's retries; offers retry and send via IRC |

Channel messages have no per-person acknowledgement, but the radio still reports an implicit ack: it listens for another radio repeating the message, and retries if it hears none. ekho shows that as relayed (it reached the mesh), or failed if no radio repeated it. IRC messages are sent with no receipt.

**Duplicates:** no dedupe. Meshtastic devices dedupe by packet ID, and duplicates haven't been a problem in practice. The one exception: while LoRa is the route, the bridge's IRC copies of Meshtastic channel lines (`Name|mt`, in a channel the radio also has) are skipped, because the radio hears those itself. Plain IRC users, MeshCore and Bitchat users, and IRC-only channels are always kept: none of those reach the radio. The other way round, the bridge's own radio (long name `irc`) repeats IRC lines onto the mesh. ekho is on both paths, so it got each IRC line twice, the second from `irc` without who said it. Stock clients, on one path, see it once. So while ekho is on IRC, channel messages from that node are skipped; without IRC they're how those lines arrive, and kept. The node is known by its name, as its ID isn't known yet.

The rest is left to the user, who knows who's who: once they join someone's radio node and IRC nick into one contact, the same words from that person over the other path within two minutes fold into the first message, marked `lora + irc`. Nobody else's lines are touched, so two people saying "ok" stay two messages.

**Offline:** with no nodes heard and no internet, messages wait on the phone and go out on whichever path returns first.

## Setup: nothing public until you choose

ekho comes with no server, no channel and no radio channel switched on. Private messages over Nostr are on (see Nostr below). The first run walks through each choice, every step skippable, and the same choices stay in settings, on each path's screen (`lib/setup.ts`, `lib/ui/onboarding.ts`):

0. **You:** a picture, name and a line about you, which only saved contacts see (see Profiles). Saved only if something was put in; not shown on a linked device, or if profiles failed to start.
1. **Paths:** the radio, IRC, Nostr (on, with what's lost if turned off) and Bluetooth (off). The paths chosen decide the steps that follow. Sound shows as coming later. The last step shows your profile and the paths, and points to places, ntfy and themes in settings.
2. **Radio:** pair it, and choose whether its channels show. Hidden by default: they're where everyone in range talks, strangers included. The radio can't yet say which of its channels a message came on (MeshPacket field 3, a bare-meshtastic gap), so it's all of them or none: one switch, **mesh**. Direct messages always arrive.
3. **IRC:** any server, typed in (host, port, TLS), with no suggestion; then nick and password, registering if the server wants it.
4. **Channels:** the server's list, none joined. Some servers join everyone to a channel on connecting (motaba does, to `#bulgaria`); ekho leaves any channel it didn't ask for at once (`lib/irc.ts`).

Why: the app is global, not tied to one community's server, and a messenger that drops new users into public channels full of strangers rates as a social app for teens on Google Play. Where you join is your choice.

The mesh channel and an IRC channel are one conversation only when a bridge pairs them: `meshChannel` in the setup. Nothing sets it for a new install; people who used ekho before this keep `#bulgaria` there, with `irc.motaba.net` and the channels they had. A way to choose the pairing in the app is open.

A radio channel with a key of its own (16 or 32 bytes, not the published default or a "simple" one) is private and is never paired with an IRC channel, whatever its name: a private channel called Home must not meet a public `#home`. ekho keeps only whether a channel is private, never its key, and takes a channel whose privacy it doesn't know (an older linked phone's feed) as private. Linking a private channel to other private paths (Nostr, P2P) for the same group is planned, with their keys derived one way from the channel's own key, so everyone who has the channel has them and nothing else is shared.

**Places.** Bitchat's location channels (anypath's `GeoCarrier`): public chat in a geohash cell over Nostr, ephemeral events (kind 20000, presence 20001). A place is a channel conversation, id `geo:` and its cell, named for its town: the biggest town in the cell (`Bansko`, or `Razlog area` for a cell bigger than a city; a cell smaller than the 7 letters towns are kept to is looked up by the one it's in), else the nearest town in the eight cells around it (`near Bansko`), else the name of the cell around it (down to a city), else `#` and the cell as Bitchat names it. Town names come from GeoNames' towns of 1000 people or more (CC BY 4.0, credited on the places screen), about 135,000, built into the app as `lib/towns.txt` (4 MB, 1.7 MB compressed in the APK) sorted by geohash, so a cell's towns are found by binary search without parsing the file. Built in rather than fetched or asked of the phone's geocoder, so names work offline and nothing about where you look is sent anywhere. The user's own name for a place wins. Typing a town on the places screen finds it by the start of its name or of a later word, any case or accents (a whole name first, then the biggest), and follows its city-sized cell; the names are read into memory on the first search only. A town typed in Cyrillic is read in Bulgarian's official Latin spelling, the one GeoNames uses for Bulgaria (and GeoNames' ŭ as a, so `tarnovo` finds Veliko Tŭrnovo). A word that is both a town and a code (`ruse`) offers both, the town first; a digit, `#` or a geohash.org link makes it a code. Following a town whose place is named for a bigger town in it names the place for the town followed. Each cell has its own key, derived from a seed made once and saved with the app's state; the nickname is the IRC nick. ekho connects to the relays nearest each place from the list Bitchat publishes in its repo (fetched once a session, when a place is followed), so it meets Bitchat users on the same relays; without the list it uses the user's own relays, even with Nostr off, since following a place is its own choice. Presence goes out once a minute, to region, province and city cells only. Lines in a place notify only when they name you, like any busy channel. None is followed by default; a linked device follows none of its own. Places come last in routing: they only reach their own channel.

**Bridged places.** A server's bridge may copy a place into one of its IRC channels and back, showing Bitchat users as `name|ns`. ekho doesn't copy anything itself, so it never works against such a bridge: it notes a place as bridged when it sees a copy (the same words within two minutes from the same name on both sides, or our own nick coming back) and offers, in the place's chat, to show the two as one. Linked, the place's lines land in the channel's conversation, each marked with where it came from, a copy folds into the line it copies (marked with both paths), and what the user writes goes once, through the channel, for the bridge to pass on. Unlinked, our own words coming back over the bridge show as ours, marked as copied by a bridge. Lines saved before ekho could tell (an older version, or before the nick was known) are checked again at start, the same way. Places nobody bridges stay their own chats.

**ntfy.** Topics the user follows on any ntfy server (anypath's `NtfyCarrier`) are channel conversations, known by their URL. Every message on one notifies while ekho is off screen, since ntfy messages are notifications by nature, and writing in one publishes to it. None is followed by default. A linked device follows none of its own.

**Nostr.** Private direct messages go over Nostr (NIP-17 gift wraps, through anypath's `NostrCarrier`), on from the first run, through the four public relays Bitchat ships with (relays are global, unlike servers and channels, and Nostr is private, so it doesn't wait for a choice like public chats do). Saves from before that with no relays got the four once; relays the user chose are kept. Nostr can be turned off (`Setup.nostr`) without losing the relays chosen, and the first run says what's lost then: far from the radio, people reach you only over IRC, which isn't private, and your picture reaches saved contacts only close by. The Nostr screen offers again any of the four taken away, each with one tap. A contact can hold Nostr keys beside nodes and nicks. Routing tries LoRa, then Nostr, then IRC: a radio heard still wins, and where both the internet paths reach someone, the private one goes first. Strangers' messages are rate limited by the carrier and wait in requests. The install's key is random, made once and kept in the app's saved state; a linked device has no Nostr of its own, as with the radio and IRC.

## Version 1 scope

In:

- Pair with a T1000-E on stock Meshtastic firmware, using its standard Bluetooth client protocol. USB on desktop.
- Direct messages, channels, reactions and replies on LoRa.
- IRC setup with nick registration, then direct messages and channels as a fallback.
- One thread per person, with the path and delivery state on every message.
- Contacts that link a node to an IRC nick.
- Dark terminal look first, light mode later. Themes are named palettes with the same colour names (`lib/theme.ts`): phosphor (the first look, default) and lumen (electric blue on black); a device's own choice, saved locally, never synced. Switching rebuilds every screen in place. ekho draws its own scrollbar in the theme's accent, with the platform's turned off.
- ekho replaces the Meshtastic app on the phone, since the T1000-E pairs with one device at a time.

Principles:

1. **LoRa is the product.** IRC keeps you reachable; it is never the main path.
2. **Drop-in.** Nobody else needs ekho, and the radio keeps stock firmware.
3. **Airtime is scarce.** ekho never sends more over LoRa than the Meshtastic app would.
4. **Show the path.** Every message says how it travelled.

Out: MQTT (including the client proxy), a hub, a second radio, MeshCore, and groups beyond existing Meshtastic and IRC channels.

## Spam in public chats

Anyone can write in a place, an IRC channel or a radio channel, and a place's keys cost nothing, so ekho judges each line it receives there (`lib/spam.ts`) and hides spam without ever hiding people the user knows.

- **Who's judged.** Proven contacts and place senders the user chose to always show: never. A saved contact's nick or radio node without proof: only by the per-sender limit and repeats, since a nick is a claim (decision 11). Everyone else is a stranger.
- **Rules.** Five lines a minute per stranger. A flood is over 20 strangers' lines a minute in a chat; during it and for ten minutes after, strangers first seen in the last ten minutes are hidden and earlier ones get two a minute. First seen is when a line arrived, never the time it claims; a place's replay at subscribe (anypath marks it `old`) and lines from another device's history count towards nothing. Mute hides a sender key on its path everywhere. The same words (20 characters or more, or a link) from strangers within ten minutes fold into the first line.
- **Shown as a count.** Hidden lines go to a ring per chat (200), not the thread, so a flood never pushes saved history out and isn't saved. They never emit `message`, so they don't notify, count as unread or reach linked devices; the room shows "N hidden", expandable, each with why.
- **Links from anyone not proven** are plain text, with no preview fetched (a fetch tells the sender's server our IP); "show link" opens one up.
- **The bridge's radio** (long name `irc`) repeats every IRC line on the mesh as its own, so its lines are never judged or muted.
- **Muting** keeps proven lines from someone you know under the same nick, moves the read marker off a line it hides, and sends linked devices the whole state again; unmuting puts the lines back.
- **anypath's part.** `GeoCarrier` limits each key (10 a minute) besides each cell (300), so one key can't use a cell's allowance before ekho sees who sent what.
- **Not done.** Proof of work: Bitchat's iOS app sends none on place chat and Android has it off by default, so it can only ever be a pass during floods, not a gate; left for later. Muting from a linked Mac (the phone judges; the Mac shows its result). Warmed-up keys: a spammer who talks quietly first still gets two lines a minute per key in a flood, bounded by the carrier's cap.

## Links

Links in a message are marked, and each gets a card beside the message (up to two): the page's title, site and description from its Open Graph tags, or just where it goes until those arrive. Tapping a card opens the link in the browser, through ekho's own small addons for Android (an `ACTION_VIEW` intent) and macOS (`NSWorkspace`). Cards sit beside the message rather than in it, so a tap on a link doesn't also open the message's details.

Previews are fetched once and kept (`lib/previews.ts`): in memory for the session, and in a Hyperbee of their own (`lib/kept.ts`, a local core in the linking Corestore, never announced) for a week, or a day for a link with nothing to show. A link that couldn't be reached is tried again next session. Only small things are kept: the title, site, description and picture address, and the picture itself if it's at most 64 KB; a bigger one is fetched again. Fetching reads at most 512 KB of a page and gives up after 8 s. A page's image (`og:image`) shows on its card, and a link to an image shows the image itself: PNG, JPEG, GIF or WebP, up to 5 MB, kept in a cache folder because the native image view reads files. Fetching tells the site this device's address, as any messenger's previews do; a page that can't be had shows the link plain.

Two sites preview from elsewhere than the page: a picture on GitHub (`github.com/…/blob/….png`) from its raw file, so it shows as the picture rather than GitHub's card for the repository; and a YouTube video from its oEmbed (title, channel, thumbnail), since in the EU its page is a cookie consent page.

A preview card keeps its place while it's fetched: a page's card is always the same height, and a picture's box the same size, shown empty until they arrive, so the conversation doesn't jump. A link with nothing to show shrinks to a chip.

A link sits on lines of its own in the message, broken by ekho to fit the width (after a `/`, `.` or the like when one is near). Android wrapped a long link differently from how bare-native measured it, so the text ran a line past its box into the card below. A tap on a message with a link opens the link; holding it opens its details and actions.

A link to a sound or a video (by its extension: mp3, wav, ogg, opus, m4a, aac, flac; mp4, m4v, webm, mov) gets a card to play it in place instead, with no fetch until tapped. The player is a web view holding an `<audio>` or `<video>` element, so each platform plays what its browser does, with no audio code of ours. It keeps playing while messages arrive, stops on ■ or on leaving the conversation, and ↗ opens it in the browser. This is the first step toward voice notes: a link to a recording, wherever it's hosted.

## Translation

Bulgarian messages can show in English, on the device. It's off until turned on in settings; then Mozilla's Bulgarian→English model (Firefox Translations, Bergamot, MPL-2.0) is fetched once the way Firefox gets it, from Remote Settings and its CDN (`lib/bergamot.ts`), into the app's data folder, and run by QVAC's translation addon (`@qvac/translation-nmtcpp`), loaded only then. Nothing is built into the app, and no message leaves the device. On Android and Macs. QVAC's runtime comes as one package per processor, and a Mac build for both Apple Silicon and Intel would need each package in both halves, so the Mac build is Apple Silicon only. Its GPU backends (Vulkan, OpenCL, RPC, about 88 MB) are removed before building (`scripts/qvac-hosts.sh`), since Bergamot runs on the CPU. QVAC's own TranslatePsy models are smaller and better but don't cover Bulgarian yet; one would load the same way.

A received message with some Bulgarian in it (a Cyrillic word of two letters or more, or two of any length) is translated by itself (`lib/translator.ts`), once per session, and shows in English in place of the Bulgarian, marked "translated". People mix English and Bulgarian, in either alphabet, so any received message can be translated from its details, on hold, where the original is too, and a translated one can be shown as written again. Bulgarian typed in Latin letters ("kvo gotvite") is spelled in Cyrillic first, since the model reads Cyrillic: the official transliteration backwards plus chat habits (4 for ч, 6 for ш, w for в, q for я). It's rough, so only messages you ask for go through it.

Translating runs on a path of its own, apart from drawing: showing a message only reads translations already made. What's translated is what's asked: new messages and the latest 30 of a conversation as it's opened or as one arrives, newest first, eight at a time with a short pause between, at most 60 waiting (older asks are dropped). Older messages translate on hold. Each translation is kept between sessions in a Hyperbee (`lib/kept.ts`, a local core per direction, like previews), so it's done once ever. Before this, drawing asked for every message on screen, and scrolling fast through a long channel froze the app and could crash it.

Sent this way, your message shows what you typed, marked "sent in bg", with the Bulgarian that went out in its details (`Message.wrote` keeps what was typed). What you write can go out in Bulgarian: the `→ bg` switch above the box (Mozilla's English→Bulgarian model, a second download when first switched on) shows the Bulgarian above the box as you type, turns the send button amber as "bg ➤", and sends the Bulgarian once it's shown. The byte counter counts the Bulgarian, which takes two bytes a letter.

## IRC commands

A line in the message box starting with `/` is a command, not a message, so nothing typed for IRC goes out over the air by mistake (`lib/commands.ts`). `/whois nick` asks the server and shows the answer above the box, for you only (who they are, their host, account, channels, idle time). `/me does` sends an action: an IRC `ACTION` where IRC carries it, read as `* nick does`; over LoRa it goes as that text. `/msg nick text` opens a conversation with the nick and sends over IRC. `/join #channel` and `/part [#channel]` join and leave as opening a room from search and IRC settings do; the mesh channel can't be left. Anything else starting with `/` is named as unsupported and not sent; `//text` sends `/text`. While a command is typed it shows in the IRC colour, with chips above the box to complete it: the command names, then a nick (people in the channel, or everyone known) or a channel.

## Mentions

Each network writes a mention its own way, and the bridge passes them on as text. MeshCore writes `@[Root 👾]`. Meshtastic's Android app writes `@!0e8666a6`, the node's ID, so it survives a rename. IRC has none: a nick in the line is the convention. ekho shows both written forms as `@name` in bold (a node's ID by the node's name, when the radio knows it), and in another colour when the mention is us: our nick, our radio's names, or our node's ID (`lib/mentions.ts`). A channel line mentioning us by any of these notifies. Sending mentions, each in the form its path expects, is not built yet.

## First P2P step, built: a linked Mac mirrors the phone

The smallest step toward shared history, chosen with the user: the phone stays the only device on the radio and IRC, and other devices link to it. Nothing merges, because only the phone writes.

- **The phone's feed** (`lib/hub.ts`): a Hypercore of JSON entries. The whole state comes first, then every message, state change, contact list and status as the Messenger emits them. Each message gets a `ref`, a number both sides use for it. A restart keeps numbering where it was. A new snapshot is written only when the feed is new or messages arrived from before it. Also what the phone sees around it (`around`): its radio's channels, the server's channel list, the nodes it knows with when each was last heard (to the minute), and who's in each IRC channel. That's written only when it changed, and at most every 15 seconds, so joins and parts in a busy channel don't fill the feed. A linked device shows the channels, people and nodes screens from it, and joining or leaving a channel there asks the phone to do it.
- **A linked device** (`lib/mirror.ts`) replicates the feed and applies it to its own Messenger, so it has the full history and catches up after being away. What it sends, retries or sends via IRC goes into an outbox core of its own. The phone reads the outbox and acts on it through the usual routing rule, and the result comes back through the feed. A sent message carries the linked device's own number (`local`), so it replaces the copy shown while it was waiting.
- **Linking** (`lib/devices.ts`, `lib/code.ts`): blind-pairing with a ten-character code from an alphabet without look-alikes, about 49 bits. It works for 10 minutes and for one device. The code yields both the invite's seed and the key the invite is for, so the other device rebuilds the invite from the code alone. blind-pairing requires the invite's discovery key to be its key's, so the code can't be for the feed itself. The feed's key and its encryption key go back in the answer's additional data, signed with the invite key and sealed to the requester. The request carries the linked device's outbox key, outbox encryption key and swarm key, and the phone checks its size and shape before using it, since anyone holding the code can send one.
- **Encryption, required:** every core is block encrypted with its own random key, so blocks are stored and sent encrypted and a peer, mirror or blind peer without the key sees only ciphertext. The keys are kept in the app's own storage next to the cores, not yet in the system keystore, so they protect against everyone but someone holding the unlocked device. The first version had cores in the clear; saved links from it are dropped (`version` in what's saved) and devices link again.
- **Format and checks:** every feed entry carries a `format`. A linked device that meets a newer one stops applying and asks to be updated, instead of guessing. The phone skips anything in an outbox that isn't a well-formed request.
- **Sleeping with the app:** when Android pauses ekho and the foreground service isn't keeping it running, the Corestore is suspended first (its storage let go, as the OS may stop the app at any moment), then the swarm. Both come back on resume. While the service runs, they stay up, so a linked Mac keeps getting the phone's messages with the phone in a pocket.
- **Replication:** one Corestore and one Hyperswarm per device, on the feed's discovery key. The phone replicates only with swarm keys it has linked. A linked device replicates with whoever is on the topic, who can read only cores whose keys they hold.
- **One login per nick:** while linked, a device doesn't open its own radio or IRC, which would fight the phone for the nick. Unlinking brings them back.

Not yet: renames, joins and read markers made on a linked device stay there; the phone must be online for the other device to catch up (a blind peer later); keys aren't in the system keystore yet. The per-device bee2 design below is where this goes when more than one device writes.

## History in each device's core, so nothing is missed

motaba keeps no history, so a line said while the phone sleeps or loses signal used to be gone for good. Rather than a bouncer or server history, ekho fixes it peer to peer, with anypath's history (`anypath/history`, design in anypath's `docs/history.md`): each device writes what its own carriers do into its own core, and its linked devices replicate that core and read it from where they stopped. A device of the user's that stays on (a Raspberry Pi, a spare phone, a desktop) is just one more linked device that happens to be on when the phone isn't.

- **One core per device.** Every device has a `history` core (its carriers' messages, sends and states, recorded by anypath's `Recorder`) and an `asks` core (what it wants another device's carrier to send). Linking swaps both keys, so each device knows its peers' cores from the start, and history is accepted only from a core linked by code.
- **Whichever device holds the nick records IRC.** The nick has one connection. Each linked device's IRC shows on the others as a path of its own (`RemoteCarrier`, named `irc via pi`, network `irc`), live while that device's IRC is on and its core can be reached. Sending to IRC uses a live IRC carrier on this device or one via a linked device; the holder runs the ask and records the result, which comes back as the message's state. Questions go the same way: `/whois` with the nick held elsewhere is a query in this device's outbox, answered in the holder's core (`RemoteCarrier.query`), and who's in our channels (online or offline) comes from that carrier's peers as the holder recorded them.
- **No device has a special role.** The phone starts its own IRC only when no linked device's IRC is live, and stops it when one is. The always-on device (`bare keeper.ts <code>`, headless, `lib/always-on.ts`) does the same the other way: it connects only while the phone's IRC isn't live. Neither ever ghosts or reclaims the nick from the other (`reclaim` on `lib/irc.ts`), so they never kick each other off. After a restart each first waits up to 30 seconds to hear whether the other holds the nick, as finding it takes 10 to 20 seconds; when the one holding it goes, the other waits only 3 seconds, in case it was a blip, so as little as possible is missed (`lib/turn.ts`). One still trying when it hears the other has the nick stops.
- **Once, not twice.** A line both heard here and read from another core is shown once (anypath folds the same line on the same network within two minutes).
- **Dated as said.** A line read from a core takes the time it was recorded. Threads stay in arrival order, since unread counts from the end: a missed line put back in time order would count as read.
- **The login goes to devices that run IRC, sealed.** The phone sends the IRC setup to a linked device that says it runs IRC (`keeps: ['irc']` in its linking request), as a `sealed` feed entry: a box sealed to that device's swarm key (`lib/seal.ts`), so other linked devices reading the feed, a Mac say, can't read the password (feed format 5; an older phone's clear `keep` entries are still read).
- **Radio stays on the phone,** so LoRa works with no internet.

Not yet: contacts, read markers and joins made on a linked device stay there (beedrive next); history from trusted contacts for conversations shared with them (anypath `docs/history.md`, step 2); a linked Mac still gets IRC through the phone's feed.

## Notifications when ekho is closed

**Off until the user turns it on, and never able to stop ekho starting.** 0.54 crashed on start on a phone: it registered with the push app as soon as ekho started, the phone's Keystore refused the key it asked for (many phones' Keystore hardware can't do key agreement, emulators can), and that error went uncaught. Now the addon isn't loaded until the user turns notifications on in **settings › devices**; every call into it is caught, so a failure shows there ("couldn't start: …", try again) and nothing else changes; its JNI calls never leave a Java exception pending and its receiver can't throw; and its key is proven with a key agreement before use, falling back to a software key kept encrypted under a Keystore AES key, or in the app's own storage if even that fails (`packages/bare-unifiedpush-android/android/Keys.java`). The boot test starts it with a push app chosen (`test/boot/push-on.json`, `test/boot-prefs/`), so the Keystore and the register run on the emulator before every release. The 0.54 setting isn't taken: it's saved as `wakeups` now.

When Android kills ekho, nothing of ekho runs: its code lives in its activity, and an activity can't be started from the background. So the wake-up comes from outside, from the always-on device, through UnifiedPush and the push app the user already has (ntfy, Sunup, or gCompat-UP for those who want Google's delivery). ekho names no push server: the push app chooses.

- **The phone registers** with the push app (`packages/bare-unifiedpush-android`, the UnifiedPush AND_3 app side written for ekho, as the official connector needs Gradle and bare-build has none). Its Web Push key is in the Android Keystore where the phone allows it. One push app is used without asking; several, the user picks in **settings › devices** (`lib/waking.ts`, `lib/ui/devices.ts`).
- **The phone tells only the keeper.** It sends the endpoint, its public key and auth secret, a VAPID key it made, and what should wake it (its names, its saved contacts' nicks) as a `push` entry sealed to the keeper, and only when something changed. Off unregisters and makes new keys next time.
- **The keeper decides and sends** (`lib/wakes.ts`). It reads its own history core, so a crash between recording and pushing loses nothing, and runs one rule shared with `Notifier` (`lib/wake.ts`): direct messages wake (quietly from someone not saved, as a message request), channel lines only when they name you. Each wake-up is Web Push encrypted to the phone (RFC 8291, `lib/push.ts`), padded to one size, with an opaque topic per conversation so the push server keeps only the newest, a count of how many came, urgency high for direct messages, and a 12-hour TTL. It retries until the push server takes it, keeps what's owed across restarts, and waits for the clock (a Pi has none until the network sets it, and a push token carries an expiry). An endpoint the server calls gone is dropped until the phone sends a new one.
- **The keeper says how it goes** as its `push` carrier in its history, one peer per phone with its state, which the phone reads (`Linker.pushState`) to show `on` or `stopped`.
- **The phone shows it.** Closed, the addon decrypts and posts the notification itself; while ekho runs, it hands the wake-up to `Notifier`, which shows it at once and not again when the message replicates. Both use one notification id per conversation (FNV-1a of the contact, or of the address for one ekho doesn't know), so reading a conversation clears what was shown while ekho was closed. A wake-up that doesn't decrypt is dropped: anyone who learns the endpoint can post to it.
- **What it carries:** who wrote, where and the text, encrypted to the phone, so the push server and push app see only that something came and when. The keeper holds these messages anyway.
- **Battery:** with push working and IRC kept by the always-on device, ekho off screen no longer holds a wake lock for IRC.
- **Several people on one always-on device** each run their own keeper (`--data`, `--name`, a service each), so they never share a store, a swarm or a crash. Whoever runs it can read what it keeps, and the devices screen says so.

Not covered yet: radio direct messages while ekho is closed (the radio holds them for the phone; a LoRa gateway on the always-on device is planned: it can't read a direct message to your node, as those are encrypted to its key, but it sees one addressed to you and from whom, and can wake you with that), Nostr and Bluetooth, a second phone of the same person, and phones that block broadcasts to an app swiped away (some Xiaomi and Huawei). No FCM fallback: it would need Google's library and a server credential on every keeper, which means a central server.

## Later P2P step: your devices share one history

Phone and laptop can't both hold the T1000-E, and motaba has no IRC history, so whatever one device sees the other misses. The first P2P piece syncs one person's own devices: the laptop records IRC while the phone sleeps, and the phone's LoRa traffic shows on the laptop.

**One Hyperbee 2 per device, never a shared key.** Each device writes only to its own bee. Two devices writing to one core would fork it, and Hypercore peers reject a forked core, so handing a key between devices only works if exactly one writes at a time, which nothing guarantees.

- **A new device catches up with `move`.** Open another device's bee by key, then `db.move({ key: ownCore })`: the tree continues on the new device's own core, the earlier entries stay where they are and are read from there, lazily.
- **Devices converge by diffing.** bee2 doesn't merge, so each device runs `createDiffStream(other)` against the other devices' bees and writes in what it's missing. Keys are laid out so that merging is mechanical:
  - `msg/<contact>/<time>/<id>`: messages never change, so merging is a union;
  - `contact/<id>`, `read/<contact>`, `channels`: small values with `updatedAt`, newest wins;
  - joins and removals as tombstones, so a merge doesn't bring back what was merged away.
- **Private:** each core is encrypted (bee2 takes an encryption provider per core), and devices find each other on a topic derived from a pairing secret, shared by QR. Nothing usable in the clear.
- **Only while both are online.** A blind peer holding the encrypted cores fills the gaps later; the same piece mirrors for others (option B).

Autobee per identity was considered: one agreed view of shared state is the proper tool if that state grows. It costs pairing writers, indexers and handling lost devices, which ekho's few mutable values (aliases, joins, read markers) don't need yet. Per-device bees move to it naturally: they become its inputs.

## Bluetooth: conversations as replicated logs

For people in the same room, bus or plane with no radio and no internet. Built, not yet tried on phones.

- **A path you turn on.** `setup.bluetooth`, off by default, since advertising tells anyone near that an ekho phone is here. ble-swarm advertises one topic for every ekho phone (`hash('ekho nearby')`).
- **Who's linked is proved inside the link.** ble-swarm sends its key in the clear before the handshake, so that key is new every run (`sessionKeyPair()`) and says nothing about who you are. Each phone's identity key, derived once from the install's Bluetooth seed (`identity(seed)`), is proved on an `ekho/who` channel: the phone signs the link's handshake hash and which side it is. Until then the link carries nothing; a link that proves nothing in 10 s, proves a key with a bad signature, or proves someone who isn't a saved contact (unless you're looking to add someone) is dropped. ble-swarm's pre-handshake check can only cap how many links are still proving (`UNPROVEN`). Another ekho phone that links can learn your identity key; a listener that doesn't can't follow you from day to day (`lib/nearby.ts`).
- **Replication, not packets.** A conversation met in person is a set of Hypercores, one written by each device in it (anypath's `LogCarrier`, in its own namespace of the linking store). A proved link replicates only the conversations that phone is in, so any two devices of a conversation that meet bring each other up to date with all either has seen: messages wait while apart, spread across someone's devices in passing, and through a room, with nobody outside the conversation needed. Each device answers what it read with an entry of its own, so `delivered` comes back by whatever route. `relayed` means another device of the conversation has it.
- **Keys from meeting in person.** Two phones both looking open an `ekho/meet` channel on their link; the card each sends adds the phone's identity key and its log in a conversation started for the meeting (`log: { key, encryption }`). A card whose key isn't the one proved on the link ends the meeting. Saved only once both confirm the words; a meeting that ends otherwise deletes its conversation's log, and one cut short by a restart is deleted at the next start (`prune`). Meeting again adds a conversation; the older ones are kept, so nothing written on them is lost, and the newest is tried first. A contact deleted deletes its conversations; a meeting you confirmed that drops before their yes arrives keeps its log until the next start, since they may have saved you. A device mirroring another (a linked Mac) follows none of the mirrored contacts' conversations and never deletes its own over them. The identity and log derivations are pinned by test vectors: what was handed over in person must keep working.
- **Kept safely.** What the carrier saves (how far each log was read, how long yours is, what's still waiting to be delivered) goes into ekho's state as `logs`. A message sent over Bluetooth keeps its id across a restart and still turns delivered; one read twice (the same log and index) is kept once. A store that comes back shorter than saved refuses to write rather than fork your log, and Android backup is off (`allowBackup="false"`) so a restored phone can't bring back an old copy. The secrets themselves sit in the app's state file like the other keys.
- **Routing.** Bluetooth comes first while one of their devices is linked (no airtime, no internet, receipts), even before the radio for a heard node. With nothing else that reaches them, the message waits in the log for them. Bluetooth never sets the route for everyone else, since it reaches only the room. Still one path per message and no fallback by itself.
- **Limits:** a conversation holds at most 64 logs (devices); a log past 100,000 entries or 64 MB is read no further. Answers wait 3 s so one covers everything read meanwhile. In a room, delivered means one of the others' devices has it, not all; removing someone from a room needs new logs under a new key for those left. Both are later.
- **Next:** try it on two phones and beside the radio's own Bluetooth link; hand a conversation's logs to your other devices and theirs; existing contacts' keys over Nostr; rooms of many started in person; a typed code as the fallback.

## Profiles and pictures

A picture, a name and a line about you, for your saved contacts only. Design doc with the owner's decisions: [ekho profiles and pictures](https://claude.ai/artifact/XdUEodwJ4hZvuUaqwsetkB).

- **What goes.** `ekho/profile/1`: `{ v, name ≤ 64 bytes, about ≤ 140 letters, picture }`, the picture a 160 px square JPEG of at most 10 KB, made by our own picker addon (`packages/bare-pick-image-*`, loaded only on tap), which re-encodes from pixels so the photo's metadata stays behind. An encoded profile is at most 12 KB, checked before it's decoded (`lib/profiles.ts`).
- **Versions.** `v` is the time of the change, or one more than the last: it never goes back, even if the saved profiles are lost. The newest is kept per sender key, not per person, so a friend's new phone starts fresh; one more than a day ahead is refused.
- **Over P2P links** (`lib/profile-link.ts`): an `ekho/profile/1` channel on each proved link (Bluetooth today), where each side says the version of the other's it holds and the newer profile follows. Nothing is kept on the link, so whoever was offline, restarted or upgraded catches up at the next link. Not over the chat logs: they keep every entry, so every old picture would stay in every conversation.
- **Over Nostr** (`lib/profile-nostr.ts`): sealed app data to each saved contact's key, done once a relay takes it; the receiver answers with the version it holds (`ekho/profile-have/1`), which also asks again if it lost it.
- **Trust.** Taken only from a key on that saved contact (their phone's identity key proved on the link, or their Nostr key); data from anyone else is dropped by `Messenger` before it looks up or makes a contact, so it's never a message or a request. Pictures show only for saved contacts; one from someone not met in person says so. No web pictures (a public Nostr picture is a URL whose host would learn your address).
- **Startup.** Profiles live in `profiles.json` and `pictures/`, apart from the main state, and start after the window shows (`lib/profiling.ts`). If they throw, profiles stay off for that run, the file is set aside, and everyone shows their signal.
- **Signals for everyone without a picture** (`lib/sigil.ts`, drawn by `avatar` in `lib/ui/kit.ts`): five columns of falling light on a grid six cells tall, each a bright head under a tail fading 100, 60 and 30% like the logo's arcs, over a faint grid, from a SHA-256 of a seed. A person's seed is the first phone of theirs met in person (its key never changes), else their Nostr key, else their nick (a bridged `ana|mt` as `ana`), else their node; a channel, place or topic its name; your own your phone's key, so your profile shows what the people you meet see until you pick a picture. Anyone can take a nick but not a key, so someone using a met contact's nick is drawn differently; the picture is still never proof. People in the accent, rooms in their path's colour. Drawn from plain views, nothing stored or sent; the seeds and the drawing are pinned by test vectors, so a picture never changes between versions. Chosen over a waveform and the logo's arcs (mockups: https://claude.ai/artifact/W4qUeZCZsADX8nyMBvsaSb). A Nostr-only contact who moves to a new key gets a new picture.
- **Later.** Hyperswarm links to contacts (own design: few topics, `hyperjoin`); a public Nostr profile; mirroring profiles to a linked Mac (a hub feed entry, format 6); a drag-and-zoom crop (the picker takes the middle square today); a line in the chat when a contact's picture changes; setting the radio's name from ekho once bare-meshtastic can.

## First P2P feature: big files between ekho users

LoRa and IRC can't carry files. Between two ekho users with internet, the Holepunch stack can. Keep it to the minimum: the mailbox pattern from [cero-base](https://github.com/lekinox/cero-base/blob/main/docs/core.md), followed rather than depended on.

1. **Each ekho install has a mailbox.** A 32-byte secret stays on the device; its public key is the mailbox address. Anyone can send to the address; only the secret opens what arrives.
2. **Share the address once.** In a direct message on a private Meshtastic port (stock apps ignore unknown ports; confirm on a device), accepted only if it arrived encrypted per contact (firmware 2.5+), or by QR code in person. Receiving someone's address is how ekho learns they run ekho; until then the attach button is greyed out.
3. **Send a file:** put it in a Hyperdrive or Hypercore encrypted with its own key. Mail the recipient a note with the drive's keys, sealed to their address. Nothing usable travels or is stored in the clear.
4. **Deliver the note:** the note goes in a fresh core of the sender's, announced to whoever receives at the address, on the swarm topic derived from the address (protomux-wakeup). The recipient's inbox fetches the core, opens the note, then replicates the drive from the sender.
5. **Later, mirrors:** blind peers that hold notes and drives for a recipient who's offline. Not in the first version: both must be online at some point together.

Privacy, as it stands:

- Notes are sealed to the recipient and drives are encrypted, so peers, DHT nodes and mirrors only ever see ciphertext.
- A note carries no sender unless it signs itself.
- **Presence:** receiving means joining the topic derived from your address, so anyone who has your address can see when your inbox is online. Only contacts you gave it to have it. The inbox could also be open only while ekho is in the foreground, and the address rotated if it leaks.

Rules the mailbox must keep, since anyone with the address can write to it:

- **The address isn't the inbox's topic seed.** The topic receivers announce on and the keys of the inbox's own cores are each derived from the secret under their own name, never from the public address, so knowing the address doesn't open or locate anything private.
- **A note says who it's for and how it came.** The sealed note names the recipient's address and the path it was sent on, under the sender's seal, and the inbox refuses one that names someone else or arrived another way. Otherwise a note sent to one person can be passed on to another, or replayed over a different path.
- **Strangers are capped.** Before any note is opened, an inbox takes only so many cores per sender key and so many unknown senders at once, and drops the rest without fetching them. Contacts aren't capped. Keeping the address to contacts helps, but an address can leak.
- **"Delivered" is signed.** The receipt that says a note arrived names the note's core and is signed by the recipient's mailbox key. Nothing in an envelope is trusted on its own.
- **Write first, then deliver.** A file to send goes into a durable outbox before any network work: each send has an id, survives a restart, is retried until it's delivered or fails, and sending it twice does no harm.
- **Every wait ends.** Fetching a note or a drive has a timeout, after which the send or receive shows failed with a reason, never an endless "sending…".
- **One key per transport.** Hyperswarm and Bluetooth each get their own key pair from the install's seed (the device link already does), and the mailbox key is a third one. Bluetooth advertises its key to anyone in the room, so it must never be the DHT key or the address.

Not used, and why: LoRa broadcasts (noisy for everyone), topics derived from mesh keys (anyone can watch them), sending drive keys unsealed (anyone who sees them can read), and exporting the radio's private key (the root identity stays on the T1000-E).

## Starting: never dies, at worst a feature fails

0.54 opened to chats and then died on a phone linked to an always-on device, from the new push addon, and Play doesn't let a tester go back a version. Since then ekho starts each feature on its own (`lib/starts.ts`): a path, an addon, a key or a saved part that throws is off, named in a banner (`bluetooth didn't start: …`), and the rest of the app runs. The saved state is checked part by part before anything reads it (`lib/saved.ts`), settings setting by setting (`lib/setup.ts`), and a link whose connect throws just retries (`lib/link.ts`). A part that won't load is copied aside first (`state.json.<part>-<time>`), so starting it empty never loses what was there. Warnings and errors are kept in `errors.log`, with the previous run's beside it, so a run that died can be read after.

What JS can't catch is a native abort: a JNI call left with a Java exception pending, or a Java exception on a broadcast receiver's thread. So addons keep every Java call inside a try, and nothing is released before it boots on an Android emulator with every saved state in `test/boot/` (none, current, first run, an old save, damaged, wrong types at the top and inside), as PRs boot on Linux.

## Building it on Bare

One Bare codebase covers phone and desktop.

| Layer          | Module                                                                                                                                                               | Status                            |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| UI             | [bare-native](https://github.com/holepunchto/bare-native): native views, text, inputs, scroll views on iOS, Android, macOS, Linux, Windows; packaged with bare-build | 0.3.x                             |
| Radio protocol | [bare-meshtastic](https://github.com/holepunchto/bare-meshtastic): codec and client, config sync, node database, text, acks, position, telemetry                     | 0.0.1, experimental               |
| Phone link     | bare-bluetooth with bare-meshtastic's `Mailbox`                                                                                                                      | Used in bare-meshtastic's example |
| Desktop link   | bare-meshtastic's `Framed` over a serial stream                                                                                                                      | Serial module to pick             |
| IRC            | `lib/irc.ts` over bare-tls                                                                                                                                           | Written                           |
| P2P (later)    | Hyperswarm, Protomux, Hypercore or Hyperdrive                                                                                                                        | Planned                           |

**Gaps in bare-meshtastic**, best fixed upstream:

1. **Reactions and replies:** `Data` needs the reply-to ID and emoji flag fields.
2. **Every packet:** an event for every packet received, from any node, on any port. `Heard` needs it to see all traffic, and ekho needs it to receive private-port packets, which are dropped today.
3. **Ack sender:** `from` on the `ack` event, to tell relayed from delivered.
4. **Sent over the air:** an event when a packet has been transmitted.
5. **Per-contact encryption flag:** whether a received packet was encrypted per contact, so a shared mailbox address can't be spoofed.

## Prior art

Most pieces exist; nobody has one phone app with one contact per person across networks that works with recipients on stock clients.

| Project                                                                                                                                                            | What it does                                                                                         | Gap                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| [Mesh-Client](https://github.com/Colorado-Mesh/mesh-client)                                                                                                        | Desktop client for Meshtastic, MeshCore and Reticulum                                                | Desktop only; switches between protocols rather than one contact per person |
| [MESH-API](https://github.com/mr-tbot/mesh-api)                                                                                                                    | Hub-side router for Meshtastic and MeshCore radios                                                   | Hub software; no cross-network identity                                     |
| [mtmc bridge](https://sourceforge.net/projects/mtmc-bridge/)                                                                                                       | Relays between MeshCore and Meshtastic radios                                                        | Broadcasts everything to everything                                         |
| [Nostrastic](https://github.com/quixotesystems/nostrastic)                                                                                                         | Nostr over LoRa via a Meshtastic gateway                                                             | One network pair                                                            |
| [Akita Meshtastic IRC Gateway](https://github.com/AkitaEngineering/Akita-Meshtastic-IRC-Gateway)                                                                   | IRC channel to Meshtastic and back                                                                   | One network pair; experimental                                              |
| [Reticulum](https://simeononsecurity.com/articles/meshtastic-vs-meshcore-vs-reticulum-comparison-guide/) and [Sideband](https://www.github.com/markqvist/Sideband) | One identity across LoRa, WiFi, TCP and more                                                         | Everyone must run Reticulum                                                 |
| [cero-base](https://github.com/lekinox/cero-base) mailbox                                                                                                          | Sealed, anonymous messages to a 32-byte address, delivered as cores, with mirrors for offline owners | ekho follows its pattern for P2P                                            |

## Mockups

[Off-Grid Messenger Mockups](https://claude.ai/artifact/764MRSiCRXhoQuWgTLqC2b): dark, monospace, phosphor-green accent for LoRa and your own messages, amber for IRC, red for failures. Screens: chats, conversation (log style, route and state on every line, reactions, retry and send via IRC on failure), contact (linked node and nick), radio (T1000-E status, root key, LoRa and IRC paths), IRC setup (server, nick, password, NickServ log), and a three-pane desktop layout.

## Status indicators

How ekho is connected is said once, in the status line at the top of chats (`lib/overview.ts`, drawn from anypath's carriers and the radio and IRC links). Everything else takes it as read and marks only what differs from it: an `irc` mark on IRC-only channels, `failed ·` on a chat whose last message didn't go, a `── now over irc ──` line where a conversation's path changes, and above the box ekho's own lock, `private` or `not private`, and `via irc`; who can read it and why it goes that way are a tap away, never written into the line. A message carries a lock only when it differs from its conversation. A person is `online` or `offline` under their name (radio heard lately, a nick in our channels, or their phone close by), with how they're reached in their info. Plain words over technical ones: no node, ack or path jargon on screen where a tap can say it. Path, hops and failure reasons live in a message's details; node IDs and nicks in a contact's info. Colour means one thing each: green LoRa, amber IRC, red failed, bright green yours or unread; connecting and waiting are grey. Unread is a count badge, so dots mean presence. There is no tab bar. Chats is home: the status line, one search over every path, and the conversations. Search, tapped, shows the add-in-person button first, then who's close by (saved contacts whose phone is linked over Bluetooth, then radios heard lately, nearest first), then saved contacts and your rooms; typed, it finds rooms (joined first) and people (by name, nick or node, closest first, a saved contact once) on every path (`lib/search.ts`, `lib/ui/find.ts`). It replaces the contacts and channels tabs. Adding someone in person (`lib/meet.ts`) runs over a Noise stream between two phones: each shows three words drawn from the handshake hash (64 words, 18 bits, so someone in the middle is caught all but once in 262,144), and each sends its card (name, node, nick, Nostr key, and over Bluetooth the phone's key and its log) at once, but neither is saved until both people confirm the words match; either saying they don't ends it. A card is checked before it's read: at most 2 KB, a name and at least one valid address. Saving adds the card's addresses to whoever already has one of them, so a radio heard before becomes the same contact. Settings opens from chats, on Paths: every carrier anypath has, in the order it tries them, each `in use`, `ready` or `off`, each opening its own screen (radio, nostr, irc), and the ones still to come marked `coming`, so Hyperswarm and sound appear there once they carry messages. An always-on device keeping IRC is not a path of its own, since its messages still go over IRC: the IRC row says `via` it, and it's listed under devices. Private radio channels show `private · only on the radio` and never an IRC channel. The mesh switch reads "show radio channel messages": all channels or none, since the radio doesn't say which one a message came on.

Before this, the route showed in four places on one screen (the chats card, a tag on every chat, a tag on every message, and the route line), which hid the labels that mattered.
