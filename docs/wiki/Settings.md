# Settings

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-settings.png" width="260" align="right" alt="Settings: each way to send, in the order tried, the radio in use">

**settings**, from the button at the top of chats, is where every choice from the first run lives, and where you see how ekho reaches people. Your profile and the ways to send are on it; everything else is a row under **more** that opens a page of its own.

## Ways to send

Every way ekho can send a message, in the order it tries them: the first that reaches someone is used. The one sending now says **in use**; the others say **ready** or **off**. A connected radio with nobody in range says **no radios nearby**. Tap one for its own screen.

- **bluetooth and direct**: your contacts' phones close by, or connected to yours directly over the internet if you both said yes (see [[People]]), tried first while there is one. Bluetooth is on from the start; turn it off from its screen. A computer without Bluetooth shows the row only while someone is connected directly. See [[Bluetooth]].
- **radio**: your Meshtastic radio. Connect or disconnect it, change to another, share it as a code (see [[People]]), make a private channel (see [[Channels]]), choose which of its channels show, and see its battery. When the battery is low, chats says so at the top too. A public channel says which IRC channel it shares (`one chat with irc #name`), or `only on the radio`. A private channel, one with its own key, says `private · only on the radio`: it never goes over IRC or any public path.
- **nostr**: on or off, your key to share with contacts, and your relays: four well-known public ones to begin with. Each message goes to all of them at once, so they have no order. With one of your own there, you and a contact can keep to it, and then your messages go to that one alone: see [[People]].
- **irc**: the server and your login, its log, and the channels to join or leave.
- **ntfy**: the ntfy topics you follow, each a feed of alerts. See [[Messaging]].
- **places**: the Bitchat location channels you follow, by geohash. See [[Messaging]].

If an always-on device keeps IRC for you, the IRC row says **via** it (for example `via pi`). It isn't a path of its own: your messages still go over IRC.

## Show radio channel messages

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-radio.png" width="260" align="right" alt="The radio's screen: its battery, how many radios it hears, and its channels">

On: everything said on your radio's channels shows, strangers included. Off: only messages sent to you arrive. Each channel is its own chat, and with this on you can tap a channel under it to hide just that one. Hiding one never changes which IRC channel a radio channel shares.

<br clear="right">

## Machines

On Android: servers, scripts and home devices that message you, and that you can answer. See [[Machines]].

## Devices and backup

**devices**: link a laptop to this phone, or an always-on device that keeps IRC while the phone sleeps. See [[Linking a Mac]] and [[Always-on device]].

**backup** keeps everything in one locked file, and brings one back. See [[Backup]].

## How messages go out

The panel at the top says how messages go out now, led by the ekho logo: its dot lights while something can send, and one more arc lights for each other way that's up. When there's something to do (connect the radio, set up IRC), tap it. Under it, each way to send has the logo too: all three arcs lit when it's in use, two when it's ready, none when it's off.

## Look

How ekho looks on this device, first asked in the first run. Tap a look or a colour and every screen changes at once, leaving you where you were. Linked devices keep their own choice.

- **calm**: like other messengers, with bubbles, round pictures and your phone's own font. Someone without a picture has their signal, drawn as soft bars. In a channel, a name shows once over the messages someone sends close together, with their picture beside it. Your contacts are in your colour, with a ring round their picture; everyone else has a soft colour of their own. ekho starts in it, in blue.
- **signal**: like a terminal, the look ekho began with. If you had ekho before there was a choice, it moved to calm in blue and says so: **undo** puts back the look and colour you had.

Either comes in green, blue, purple or pink.

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-calm.png" width="260" alt="A conversation in the calm look, in blue: messages in rounded bubbles"> <img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-lumen.png" width="260" alt="The same conversation in the signal look, in blue">

**icons** puts a small mark of the network someone is on after their name, instead of the ending a gateway gives them on IRC (see [[People]]). Turned off, names show whole, such as `lena|mt`. Each device has its own switch.

Long lists have ekho's own scrollbar, a thin bar in your colour at the right edge. On a phone it shows while the list moves; on a desktop it stays, faint, and you can drag it or click above or below it to jump.

## Messages

- **translate**: messages translated on this device. See [[Translation]].
- **mesh**: whether what's said on your radio's channels shows. A tap opens the radio's page, where you change it.
- **muted**: who you've muted, with **unmute**.
- **load links**: whether links show their previews by themselves. Loading one tells its site your internet address; turned off, every link, your contacts' included, waits for you to tap **show link**. Each device has its own switch.

## About

- **what's new**: what changed in this version, and in a newer one if it's out.
- **privacy**: ekho's privacy policy, in your browser: what ekho sends, and who sees it.
- **version**: under it, which ekho this is, for example **ekho 0.62.0**. Settings says it beside **about** too, unless a newer one is out. Say it when you report a problem. Tap it seven times for developer options, which add ekho's connection log to that page.

## Updates

When a newer ekho is out, one line at the top of your chats says so, and where it comes from: the store you got ekho from, or GitHub. Tap **what's new** to read what changed, **update** to get it, or the cross to put it away: it won't come back for that version. After an update, the same place tells you once what's new.

- **From Google Play:** Google asks you first, then it downloads while you keep using ekho, then **restart** finishes it.
- **From another store:** ekho opens the store. The line comes a day after the release, as stores take a while.
- **From GitHub, and on a Mac:** the new version downloads in your browser; open it to install.

ekho hears of updates over Nostr, so with Nostr off only copies from Google Play do. A linked Mac hears from your phone.
