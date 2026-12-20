# Settings

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-settings.png" width="260" align="right" alt="Settings: bluetooth, radio, nostr, irc, ntfy and places, in the order messages try them">

**settings**, from the button at the top of chats, is where every choice from the first run lives, and where you see how ekho reaches people.

## Paths

Every way ekho can send a message, in the order it tries them. The one sending now says **in use**; the others say **ready** or **off**. Tap one for its own screen.

- **bluetooth**: your contacts' phones close by, tried first while one is in range. Off until you turn it on, from this row. Desktops without Bluetooth don't show it. See [[Bluetooth]].
- **radio**: your Meshtastic radio. Connect or disconnect it, switch **show radio channel messages** on or off, and see the radio's channels. A public channel says which IRC channel it shares (`also on irc · #name`, or `not on irc yet`). A private channel, one with its own key, says `private · only on the radio`: it never goes over IRC or any public path.
- **nostr**: on or off, your key to share with contacts, and your relays: four well-known public ones to begin with.
- **irc**: the server and your login, its log, and the channels to join or leave.
- **ntfy**: the ntfy topics you follow, each a channel conversation. See [[Messaging]].
- **places**: the Bitchat location channels you follow, by geohash. See [[Messaging]].

If an always-on device keeps IRC for you, the IRC row says **via** it (for example `via pi`). It isn't a path of its own: your messages still go over IRC.

## Show radio channel messages

On: everything said on your radio's channels shows, strangers included. Off: only messages sent to you arrive. It's one switch for all channels because the radio doesn't say which channel a message came on. Switching it never changes which IRC channel a radio channel shares.

## Your devices

Link a laptop to this phone, or an always-on device that keeps IRC while the phone sleeps. See [[Linking a Mac]] and [[Always-on device]].

## How messages go out

The panel at the top says how messages go out now, led by the ekho logo: its dot lights while something can send, and one more arc lights for each other way that's up. When there's something to do (connect the radio, set up IRC), tap it. Under it, each way to send has the logo too: all three arcs lit when it's in use, two when it's ready, none when it's off.

## Colour

ekho's colour on this device. Each name is shown in its own colour; tap one to switch, and every screen changes at once, leaving you where you were. Linked devices keep their own choice.

- **phosphor**: green on black, the first look and the default.
- **lumen**: electric blue on black.

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-lumen.png" width="260" alt="A conversation in the lumen theme: electric blue on black">

Long lists have ekho's own scrollbar, a thin bar in the theme's colour at the right edge. On a phone it shows while the list moves; on a desktop it stays, faint, and you can drag it or click above or below it to jump.

## Messages and help

- **translate**: messages translated on this device. See [[Translation]].
- **connection log**: what ekho did, with times. Send it with any bug report.
