# Settings

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-settings.png" width="260" align="right" alt="Settings: bluetooth, radio, nostr, irc, ntfy and places, in the order messages try them">

**settings**, from the button at the top of chats, is where every choice from the first run lives, and where you see how ekho reaches people.

## Paths

Every way ekho can send a message, in the order it tries them. The one sending now says **in use**; the others say **ready** or **off**. Tap one for its own screen.

- **bluetooth**: your contacts' phones close by, tried first while one is in range. Off until you turn it on, from this row. Desktops without Bluetooth don't show it. See [[Bluetooth]].
- **radio**: your Meshtastic radio. Connect or disconnect it, switch **show radio channel messages** on or off, and see the radio's channels. A public channel says which IRC channel it shares (`also on irc · #name`, or `not on irc yet`). A private channel, one with its own key, says `private · only on the radio`: it never goes over IRC or any public path.
- **nostr**: your key to share with contacts, and your relays. ekho adds no relay for you.
- **irc**: the server and your login, its log, and the channels to join or leave.
- **ntfy**: the ntfy topics you follow, each a channel conversation. See [[Messaging]].
- **places**: the Bitchat location channels you follow, by geohash. See [[Messaging]].

If an always-on device keeps IRC for you, the IRC row says **via** it (for example `via pi`). It isn't a path of its own: your messages still go over IRC.

## Show radio channel messages

On: everything said on your radio's channels shows, strangers included. Off: only messages sent to you arrive. It's one switch for all channels because the radio doesn't say which channel a message came on. Switching it never changes which IRC channel a radio channel shares.

## Your devices

Link a laptop to this phone, or an always-on device that keeps IRC while the phone sleeps. See [[Linking a Mac]] and [[Always-on device]].

## Messages and help

- **translate**: messages translated on this device. See [[Translation]].
- **connection log**: what ekho did, with times. Send it with any bug report.
