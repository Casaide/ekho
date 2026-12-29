# Settings

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-settings.png" width="260" align="right" alt="Settings: each way to send, in the order tried, the radio in use">

**Settings**, from the button at the top of chats, is where every choice from the first run lives, and where you see how ekho reaches people. Your profile and the ways to send are on it; everything else is a row under **More** that opens a page of its own.

## Ways to send

Every way ekho can send a message, in the order it tries them: the first that reaches someone is used. The one sending now says **In use**; the others say **Ready** or **Off**. A connected radio with nobody in range says **No radios nearby**. Tap one for its own screen.

- **Bluetooth and direct**: your contacts' phones close by, or connected to yours directly over the internet if you both said yes (see [[People]]), tried first while there is one. Bluetooth is on from the start; turn it off from its screen. A computer without Bluetooth shows the row only while someone is connected directly. See [[Bluetooth]].
- **Bitchat**: the chat with everyone close by who has the Bitchat app, over Bluetooth. Off until you turn it on. Android only. See [[Bitchat]].
- **Radio**: your Meshtastic radio. Connect or disconnect it, change to another, share it as a code (see [[People]]), make a private channel (see [[Channels]]), choose which of its channels show, and see its battery. When the battery is low, chats says so at the top too. A public channel says which IRC channel it shares (`One chat with IRC #name`), or `Only on the radio`. A private channel, one with its own key, says `Private · only on the radio`: it never goes over IRC or any public path.
- **Nostr**: on or off, your key, adding someone by theirs (see [[People]]), and your relays: four well-known public ones to begin with. Each message goes to all of them at once, so they have no order. With one of your own there, you and a contact can keep to it, and then your messages go to that one alone: see [[People]].
- **IRC**: the server and your login, its log, and the channels to join or leave.
- **ntfy**: the ntfy topics you follow, each a feed of alerts. See [[Messaging]].
- **Places**: the Bitchat location channels you follow, by geohash. See [[Messaging]].

If an always-on device keeps IRC for you, the IRC row says **via** it (for example `Via pi`). It isn't a path of its own: your messages still go over IRC.

## Show radio channel messages

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-radio.png" width="260" align="right" alt="The radio's screen: its battery, how many radios it hears, and its channels">

On: everything said on your radio's channels shows, strangers included. Off: only messages sent to you arrive. Each channel is its own chat, and with this on you can tap a channel under it to hide just that one. Hiding one never changes which IRC channel a radio channel shares.

<br clear="right">

## Machines

On Android: servers, scripts and home devices that message you, and that you can answer. See [[Machines]].

## Devices and backup

**Devices**: link a laptop to this phone, or an always-on device that keeps IRC while the phone sleeps. See [[Linking a Mac]] and [[Always-on device]].

**Backup** keeps everything in one locked file, and brings one back. See [[Backup]].

## Storage

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-storage.png" width="230" align="right" alt="The storage page: what ekho takes in all, by kind, the biggest chats and a channel left two days ago">

What ekho takes on this device, and what's left on it: photos in chats, link previews, translation, files being sent, messages, what this device shares with linked ones, and ekho's own files.

- **Link previews:** tap **Clear** and the links show plain. A picture in a topic's alerts loads again when you open the topic. Tap **Show link** to load one again.
- **Translation:** tap **Remove** to take a language off this device. It downloads again if you translate with it.
- **Biggest chats:** tap one to see what's in it and to clear its photos and previews. Its messages stay, and so does everything you saved to your downloads.
- **Chats you left:** a channel, place or topic you leave keeps its messages for a week, then they go. Join it again before that and they're back. To have them gone at once, tap **Delete now**.

ekho tidies up by itself once a day: chats you left a week ago, and previews, translations and drawn pictures nothing shows any more. When ekho finds something saved is damaged, it keeps a copy aside, and that goes after a month. It never deletes a chat you're in, a contact or anything in your downloads.

<br clear="right">

## How messages go out

The panel at the top says how messages go out now, led by the ekho logo: its dot lights while something can send, and one more arc lights for each other way that's up. When there's something to do (connect the radio, set up IRC), tap it. Under it, each way to send has the logo too: all three arcs lit when it's in use, two when it's ready, none when it's off.

## Look

How ekho looks on this device, first asked in the first run. Open **Settings** › **Look** and tap a look or a colour: every screen changes at once, leaving you where you were. Linked devices keep their own choice.

- **Calm**: like other messengers, with bubbles, round pictures and your phone's own font. Someone without a picture has their signal, drawn as soft bars. In a channel, a name shows once over the messages someone sends close together, with their picture beside it. Your contacts are in your colour, with a ring round their picture; everyone else has a soft colour of their own. ekho starts in it, in blue.
- **Signal**: like a terminal, the look ekho began with. Signal in green is how it was before there was a choice. If you had ekho then, it moved to calm in blue and says so: **Undo** puts back the look and colour you had. Later, pick them here.

Either comes in green, blue, purple or pink.

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-look.png" width="230" alt="Settings, look: calm and signal side by side, and the four colours under them"> <img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-thread.png" width="230" alt="A conversation in calm: messages in rounded bubbles"> <img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-signal.png" width="230" alt="The same conversation in signal, in green, like a terminal">

This guide's pictures are in calm, in blue. In signal the same words are in small letters.

**Icons** puts a small mark of the network someone is on after their name, instead of the ending a gateway gives them on IRC (see [[People]]). Turned off, names show whole, such as `lena|mt`. Each device has its own switch.

Long lists have ekho's own scrollbar, a thin bar in your colour at the right edge. On a phone it shows while the list moves; on a desktop it stays, faint, and you can drag it or click above or below it to jump.

## Messages

- **Translate**: messages translated on this device. See [[Translation]].
- **Ticks**: ticks by your messages in place of words such as **Delivered**. Each device has its own switch. See [[Messaging]].
- **Delivery reports**: contacts see when their messages reach your phone. On at first. See [[Messaging]].
- **Read marks**: you and contacts who have this on too see what was read. Off at first. See [[Messaging]].
- **Share menu**: on Android, whether the chats you write in are offered by name in other apps' share menu. See [[Files]].
- **Mesh**: whether what's said on your radio's channels shows. A tap opens the radio's page, where you change it.
- **Muted**: who you've muted, with **Unmute**.
- **Older messages**: how long private chats are kept, a month or everything. See [[Messaging]].
- **Load links**: whether links show their previews by themselves. Loading one tells its site your internet address; turned off, every link, your contacts' included, waits for you to tap **Show link**. Each device has its own switch.

## About

- **What's new**: what changed in this version, and in a newer one if it's out.
- **Privacy**: ekho's privacy policy, in your browser: what ekho sends, and who sees it.
- **Version**: under it, which ekho this is, for example **ekho 0.62.0**. Settings says it beside **About** too, unless a newer one is out. Say it when you report a problem. Tap it seven times for developer options, which add ekho's connection log to that page.

## Updates

When a newer ekho is out, one line at the top of your chats says so, and where it comes from: the store you got ekho from, or GitHub. Tap **What's new** to read what changed, **Update** to get it, or the cross to put it away: it won't come back for that version. After an update, the same place tells you once what's new.

- **From Google Play:** Google asks you first, then it downloads while you keep using ekho, then **Restart** finishes it.
- **From another store:** ekho opens the store. The line comes a day after the release, as stores take a while.
- **From GitHub, and on a Mac:** the new version downloads in your browser; open it to install.

ekho hears of updates over Nostr, so with Nostr off only copies from Google Play do. A linked Mac hears from your phone.
