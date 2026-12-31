<p align="center">
  <img src="assets/icon.png" width="96" alt="ekho">
</p>

<h1 align="center">ekho</h1>

<p align="center">
  Message people over whatever works.<br>
  A LoRa radio, the internet or Bluetooth: one conversation each, and ekho finds the way.
</p>

<p align="center">
  <a href="https://github.com/Casaide/ekho/releases"><b>Download</b></a> ·
  <a href="https://github.com/Casaide/ekho/wiki"><b>Guide</b></a> ·
  <a href="#getting-started">Getting started</a> ·
  <a href="#questions">Questions</a> ·
  <a href="#for-developers">For developers</a>
</p>

<p align="center">
  <img src="docs/screenshots/phone-chats.png" width="250" alt="Chats: people, channels, a public place and a home server in one list, sending by radio">
  &nbsp;
  <img src="docs/screenshots/phone-thread.png" width="250" alt="A conversation with Lena, with a reply and a reaction, private by radio and over the internet">
  &nbsp;
  <img src="docs/screenshots/phone-map.png" width="250" alt="The map: the radios around you, and a public chat you're in">
</p>

## One conversation, any way there

You write to a person. ekho sends it by the first of these that reaches them, and says which, and whether others can read it.

| Way           | Needs                             | Private                 |
| ------------- | --------------------------------- | ----------------------- |
| **Bluetooth** | Their phone in the same room      | Yes                     |
| **Direct**    | Internet, and a yes from you both | Yes                     |
| **Radio**     | A Meshtastic radio, no internet   | Yes, if both radios can |
| **Nostr**     | Internet                          | Yes                     |
| **IRC**       | Internet, and a server you choose | No                      |

- **Nobody else needs ekho.** People keep their Meshtastic app, IRC client or Nostr app. Bluetooth, direct connections and files are between two ekhos, and messages go the first two ways once you've added each other in person.
- **Nothing public until you choose.** ekho joins no server or channel by itself.
- **You decide on failures.** A message goes one way, once. If it doesn't get there, ekho says so and you pick what's next.

## What else it does

<p align="center">
  <img src="docs/screenshots/features.gif" width="300" alt="ekho in use: a reply, a mention and reactions in a group, weather alerts, a link and a position from a contact, making a private radio channel, answering a home server with a tap, and Claude saying it needs an answer">
</p>

<p align="center">
  <img src="docs/screenshots/phone-position-map.png" width="250" alt="A position a contact sent, on the map with the radios around it">
  &nbsp;
  <img src="docs/screenshots/phone-link.png" width="250" alt="A link from a contact, shown as a preview with its picture">
  &nbsp;
  <img src="docs/screenshots/phone-channel-new.png" width="250" alt="A private radio channel just made, with contacts to send it to">
</p>

<p align="center">
  <img src="docs/screenshots/phone-machine.png" width="250" alt="A home server's questions, one answered and one with buttons to answer">
  &nbsp;
  <img src="docs/screenshots/phone-feed.png" width="250" alt="Weather alerts from an ntfy topic as a feed, an urgent one outlined in red">
</p>

**With people**

- **[Replies and reactions](https://github.com/Casaide/ekho/wiki/Messaging#replies-and-reactions)** whichever way a message travels. Tap a reply to go to the message it answers.
- **[Positions](https://github.com/Casaide/ekho/wiki/Map#sending-a-position).** Send where you are, exactly or roughly, and see where someone is and how far.
- **[Files](https://github.com/Casaide/ekho/wiki/Files)** of any size, straight from your phone to a contact's. On Android, share photos, links and words into a chat from other apps.
- **[Links, pictures and videos](https://github.com/Casaide/ekho/wiki/Messaging#links-pictures-sound-and-video)** from your contacts show in the chat. A stranger's wait for your tap.
- **[Add someone in person](https://github.com/Casaide/ekho/wiki/Bluetooth)** by comparing three words. From then on their phone reaches yours over Bluetooth, with no internet.

**With a radio**

- **[Private radio channels](https://github.com/Casaide/ekho/wiki/Channels#private-radio-channels).** Make one in ekho, and hand it to people in a chat or as a code to scan.
- **[Radios as contacts](https://github.com/Casaide/ekho/wiki/People#add-a-radio-from-its-link).** Open a radio's Meshtastic link to add it to someone, and share your own as a code.
- **[A map](https://github.com/Casaide/ekho/wiki/Map)** of the radios around you and the public chats near them, with no internet.

**And the rest**

- **[Machines](https://github.com/Casaide/ekho/wiki/Machines).** Your server or a script messages you privately, over Nostr or ntfy, and you answer it.
- **[Claude](https://github.com/Casaide/ekho/wiki/Machines#hear-from-claude).** A message when Claude needs you, with [a plugin](https://github.com/Drache93/anypath/tree/main/claude) you add to it.
- **[Alerts](https://github.com/Casaide/ekho/wiki/Messaging#ntfy)** from the ntfy topics you follow, as a feed with their titles, emoji and pictures.
- **[Bitchat over Bluetooth](https://github.com/Casaide/ekho/wiki/Bitchat).** Chat with everyone close by who has the Bitchat app, or privately with one of them, with no internet. Save each other and you can go on once you're apart.
- **[Bitchat's public chats](https://github.com/Casaide/ekho/wiki/Messaging#places-bitchat-location-channels)** by area, and **[spam kept out](https://github.com/Casaide/ekho/wiki/Public-chats)** of every public chat.
- **[Translation](https://github.com/Casaide/ekho/wiki/Translation)** on your phone: read Bulgarian in English, write in many languages.
- **[A locked backup](https://github.com/Casaide/ekho/wiki/Backup)** in one file, to bring everything to a new phone.
- **[Your Mac](https://github.com/Casaide/ekho/wiki/Linking-a-Mac)** alongside your phone, and **[a device that's always on](https://github.com/Casaide/ekho/wiki/Always-on-device)** so nothing on IRC is missed.

<p align="center">
  <img src="docs/screenshots/desktop.png" width="820" alt="ekho on a computer: conversations, a thread and its details side by side">
</p>

## Everyone brings their own card

<p align="center">
  <img src="docs/screenshots/phone-night-chats.png" width="250" alt="Chats by night, each with its own landscape">
  &nbsp;
  <img src="docs/screenshots/phone-night.png" width="250" alt="A conversation by night, under the landscape on Lena's card">
  &nbsp;
  <img src="docs/screenshots/phone-look.png" width="250" alt="Settings: as the phone is, by day or by night">
</p>

Every person and every room has a landscape of its own, drawn from their key and the same on everyone's phone. Add a photo and it goes on your card. ekho is nearly white by day and midnight blue by night, as your phone is.

## Getting started

ekho is new, and still being tested. Get the latest from the [releases page](https://github.com/Casaide/ekho/releases).

**Android** (13 or newer): open the `.apk` on your phone, and allow installing apps from your browser if it asks. New versions install over the old one and keep your conversations.

**Mac** (Apple Silicon): unzip the `-macos.zip` and drag **ekho** into Applications. Open it once, then allow it in System Settings › Privacy & Security with **Open Anyway** (on macOS 14 or older, right-click it and choose **Open**): it isn't from the App Store. If the newest release has no Mac file, take it from the one before.

<img src="docs/screenshots/phone-onboarding.png" width="220" align="right" alt="The welcome screen">

Then ekho asks a few things, all of which you can skip or change later:

1. **Your card.** A name and a photo, for people you save and people in your private channels.
2. **People near you.** Type your town to join its public chat, or add a friend who's next to you.

Private messages over the internet and Bluetooth are on from the start. Add a radio or an IRC server if you have one, then or later.

A radio pairs with one phone at a time, so disconnect it from the Meshtastic app first. The [guide](https://github.com/Casaide/ekho/wiki/Getting-started) has each step.

<br clear="right">

## Questions

**Do I need a radio?**
No. Without one, ekho uses the internet and Bluetooth. With one, it works with no internet at all. Any Meshtastic radio with Bluetooth does, such as the Seeed T1000-E.

**Who can read my messages?**
A closed lock means only the people in the chat. An open one means others can too: the IRC server, a gateway, or people on a public channel. A direct message by radio is locked to the other person's radio when both have Meshtastic 2.5 or later. ekho checks that for each person and says private only then. See [Private or not](https://github.com/Casaide/ekho/wiki/Messaging#private-or-not).

**Do messages arrive while ekho is closed?**
Left in the background, ekho keeps listening. Swiped away, or closed by Android to save memory:

| Way           | While ekho is closed                                                                                               |
| ------------- | ------------------------------------------------------------------------------------------------------------------ |
| Nostr         | You're still notified, and it's there when you open ekho.                                                          |
| Your machines | You're still notified: over ntfy through a push app, over Nostr by ekho itself.                                    |
| ntfy topics   | They come in when you open ekho, while your server still has them.                                                 |
| Radio         | It waits on your radio until you open ekho.                                                                        |
| Bluetooth     | It waits on their phone until you're close again.                                                                  |
| IRC           | It's missed, unless an [always-on device](https://github.com/Casaide/ekho/wiki/Always-on-device) keeps it for you. |

A Nostr relay that makes you sign in is the exception: what's only there waits until you open ekho. Only **Force stop** in Android's settings silences everything until you open ekho again.

**Why didn't my radio connect?**
Most often the Meshtastic app still has it. Close that, then try again. More in [Troubleshooting](https://github.com/Casaide/ekho/wiki/Troubleshooting).

**Something's wrong, or missing?**
[Open an issue](https://github.com/Casaide/ekho/issues).

## For developers

ekho is built on [Bare](https://github.com/holepunchto/bare) with [bare-native](https://github.com/holepunchto/bare-native) for the UI, [bare-meshtastic](https://github.com/holepunchto/bare-meshtastic) for the radio and [anypath](https://github.com/Drache93/anypath) for every way of reaching someone, in TypeScript (erasable syntax only). Start with [`AGENTS.md`](AGENTS.md), then [`docs/design.md`](docs/design.md), [`docs/plan.md`](docs/plan.md) and [`docs/connections.md`](docs/connections.md).

```
npm install
npm test             # bare-native-test test.ts
npm run lint         # prettier --check . && lunte
npm run typecheck    # tsc --noEmit
npm start -- --host darwin-arm64
sh scripts/build-macos.sh   # the macOS app, zipped
```

The screenshots above, and the Play listing's in `store/play/`, come from the real app with made-up demo data (`scripts/demo-state.py`). On Linux, `sudo sh scripts/screens-linux.sh` builds the app and renders every one under Xvfb, online to a made-up radio and servers (`docs/screenshots/world.py`); on a Mac, run the **Screens** workflow and decode the images from its log (`.github/workflows/screens.yml`).

### The core, without the UI

```js
import { Messenger, Irc } from 'ekho'

const messenger = new Messenger()

messenger.setRadio(client) // a bare-meshtastic Client
messenger.setIrc(irc) // an Irc over a TLS socket

const ivan = messenger.contacts.add({ name: 'ivan', node: '!a7c3e91f', nick: 'ivanp' })

const msg = messenger.send(ivan, 'take the spare cable')
messenger.on('update', (m) => console.log(m.via, m.state))
```

#### `const messenger = new Messenger([options])`

Options:

- `contacts`: a `Contacts` instance
- `heard`: a `Heard` instance, which sets the "recently heard" window
- `node`: our own node ID
- `nostr`, `ntfy`, `geo`: anypath carriers for the other ways
- `keep`: messages kept in each channel, machine, room to control and unanswered request, default 500; a chat with one person is kept whole

#### `messenger.setRadio(client)`, `messenger.setIrc(irc)`

Attach the radio and the IRC client as each one connects.

#### `messenger.route()`

`'lora'` if any node was heard inside the window, otherwise the next way that's up.

#### `const msg = messenger.send(contact, text[, { via }])`

Send a message by the current route, or by `via`. `msg.state` moves through `sending`, then `delivered` or `failed` on LoRa, `relayed` or `failed` on a LoRa channel, or `sent` on IRC and Nostr.

#### `messenger.retry(msg)`, `messenger.sendViaIrc(msg)`

For a failed message: try again, privately only if it went privately, or send it over IRC instead.

#### `messenger.thread(contact)`, `messenger.status()`

A contact's messages, and `{ radio, irc, heard, route, live }`.

Events: `message (msg, contact)`, `update (msg)`, `status`.

#### `const irc = new Irc(stream, { nick, password, channels })`

A minimal IRC client over a duplex stream: SASL or NickServ login, ghost reclaim, keepalive. `connect()`, `register([email])`, `identify()`, `join(channel)`, `part(channel)`, `list()`, `privmsg(target, text)`, `probe()`, `quit()`. Events: `ready`, `message`, `notice`, `error`, `close`.

### Releases

Every merge to `main` builds the Android APK and the macOS app and publishes them as a GitHub release. The version comes from the [Conventional Commits](https://www.conventionalcommits.org) since the last release: `feat` bumps minor, a breaking change bumps minor while on 0.x and major after, anything else bumps patch. When squash-merging, give the pull request a Conventional Commits title.

Android builds are signed with a fixed, public debug key (`android/debug.keystore`) for now, so updates install over each other, and are marked as pre-releases. To sign with your own key, add three repository secrets (Settings › Secrets and variables › Actions):

```
keytool -genkeypair -keystore release.keystore -alias ekho -keyalg RSA -keysize 4096 -validity 10000
base64 -w0 release.keystore   # the value of ANDROID_KEYSTORE
```

- `ANDROID_KEYSTORE`: the keystore, base64-encoded
- `ANDROID_KEYSTORE_PASSWORD`: its password
- `ANDROID_KEY_ALIAS`: `ekho`

Keep the keystore safe: Android only installs updates signed with the same key, so switching keys means uninstalling once.

Older versions are told of a release once it's out, over Nostr, by a notice signed with a key of its own. Make it once, and keep the copy: ekho built with one key takes no other's word.

```
mkdir -p ~/Keys && (umask 077 && openssl rand -hex 32 > ~/Keys/ekho-release-notice.key)
gh secret set RELEASE_NOTICE_KEY --repo Casaide/ekho < ~/Keys/ekho-release-notice.key
```

Without that secret, releases go out the same and nobody is told. The first release made with it tells nobody who has an older one, as those don't know the key.

### Releasing to testers (Google Play)

Each release can also go to Google Play's closed test: testers you name by email, after Google's review of each one. The release workflow builds an app bundle (`bare-build --package`), signs it with the upload key, and sends it with fastlane (`fastlane/Fastfile`). The version code comes from the release's version (`major * 1000000 + minor * 1000 + patch`), so each release is higher than the last.

Once:

1. Make the upload key, outside the repository, with a password you choose:
   `keytool -genkeypair -v -keystore ~/Keys/ekho-upload.jks -keyalg RSA -keysize 2048 -validity 10000 -alias upload`.
   Back it up with its password. Play App Signing holds the key that signs what testers install; a lost upload key can be reset through Play support.
2. Add two repository secrets:
   - `ANDROID_UPLOAD_KEYSTORE_BASE64`: `base64 -i ~/Keys/ekho-upload.jks | pbcopy`
   - `ANDROID_UPLOAD_KEYSTORE_PASSWORD`: its password

   From then on, each release has a signed `ekho-v….aab` beside the APK.

3. In the Play Console, create the app, set up Testing › Internal testing with your testers' emails (or a Google Group), and upload that `.aab` by hand to an internal testing release. Play's API can't make an app's very first release, and the package name, `casa.cassidy.ekho`, comes with this first upload. Copy the opt-in link for testers.
4. Give a service account with the Google Play Android Developer API enabled access to ekho in Play Console › Users and permissions, with permission to release to testing tracks. Add its JSON key as the secret `PLAY_SERVICE_ACCOUNT_JSON`.
5. While the app is still a draft on Play (its setup isn't finished), uploads must be drafts too: set the repository variable `PLAY_RELEASE_STATUS` to `draft`, and delete it once the app is set up.
6. Until your closed test is approved, set the repository variable `PLAY_TRACK` to `internal`: up to 100 testers, no review, on their phones within minutes.

Then every release goes to Play by itself: to the closed test, or to the track named in the repository variable `PLAY_TRACK`.

To move to a closed test, which any number of testers can join: finish the Play Console's setup (its dashboard lists what's left, the privacy policy and the foreground service declaration included), choose testers and countries under Testing › Closed testing, and send it for review. Once Google approves, delete `PLAY_TRACK`, and releases go there instead. Google reviews each one first, so they take longer to arrive. Someone who joined the internal test has to leave it before Play gives them the closed one.

The APK on GitHub and the app from Play are signed with different keys, so a phone can't update one with the other: uninstall to switch.

## License

Apache-2.0
