# Messaging

## Which way a message goes

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-chats.png" width="230" align="right" alt="Chats: how messages go out on top, a mark on channels that are only on IRC, unread counts">

The line at the top of **Chats** says how messages go out right now, such as `Radio · Bluetooth`. Tap it for more, such as how many radios were heard and who's close by, and what to do if something is off. **Settings** lists every path in the order ekho tries them and marks the one **In use**; tap one for its own screen.

1. **Bluetooth or a direct connection**, while one of their devices is linked with yours. Only with someone you added in person. See [[Bluetooth]] and [[People]].
2. **Radio** (LoRa), while your radio has heard any other in the last 15 minutes and knows theirs.
3. **Nostr**, if you have their key and one of your relays is connected. Only they can read it. If you two keep to one relay, it waits for that one.
4. **IRC**, if they have a nick. A server with a gateway carries it into the mesh.

If no private way reaches someone right now, a private message waits, and goes by itself once one does. It never goes over IRC unless you tap it and say so. A channel goes over the radio while others are heard, and over IRC otherwise, if it's on both.

A message never goes two ways at once: a gateway copies one path onto the other, so people would get it twice.

### ntfy

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-feed.png" width="230" align="right" alt="A weather topic as a feed: an urgent storm warning outlined in red, a picture from a webcam and a dimmed minor alert">

If you use [ntfy](https://ntfy.sh) for notifications from your own services, follow its topics in ekho instead of running the ntfy app. In **Settings**, open **ntfy** and type a topic's URL (`https://your-server/topic`). ekho follows none for you.

- **A feed.** Each topic is a feed of its alerts in your chats, the newest at the bottom, with their titles, emoji and pictures. Urgent ones are outlined in red, and minor ones are dimmed and notify without a sound. Tap an alert for its tags, its links in full and to copy it.
- **Pictures and links.** A picture shows by itself only when it's kept on the topic's own server, and only the latest ones when there are many; anything else is a link that says where it goes. Buttons an alert carries aren't offered, as they could act on your home network.
- **Notifications.** Every alert notifies you while ekho is in the background, or none if you choose **Nothing** in the topic's info.
- **Posting.** Tap the topic's name and write under **Post to this topic**. **Unfollow** is there too.
- **A picture of its own.** Tap the topic's name, then **Edit** and **Add picture** (on your phone), in a colour if you like. It shows in your chats and on a linked Mac, and only you see it. If the Mac doesn't show it, update ekho there and pick it again.
- **What you missed.** Alerts sent while ekho was closed come in when you next open it, as long as your server still keeps them (12 hours, unless its `cache-duration` says otherwise). Following a topic brings nothing from before ekho first reached it.

ntfy topics aren't private: the server reads every message. A machine that should write to you privately, and that you can answer, is a contact instead: see [[Machines]].

<br clear="right">

### Places (Bitchat location channels)

A place is the public chat of everyone in an area, the same one [Bitchat](https://bitchat.free) users see as a location channel, so you can talk with them from ekho. In **Settings**, open **Places** and type a town: ekho lists the towns with that name, with their region and country, and **Follow** joins the town's place, about 5 km across. Bulgarian towns work in Cyrillic too (`Русе`). Or type the place's code, the way Bitchat names it (`gcx4z`, also called a [geohash](https://geohash.org)): 4 letters covers about 40 km, 5 about 5 km, 6 about 1 km. Share the code so others can join. Add a name after it to call the place that (`gcx4z york`), or rename it later from its details. Each place becomes a chat named for its town (**York**), or **near** one when no town is inside it (**near York**), or the biggest town's **area** for a bigger place (**York area**); your own name wins. A place doesn't follow town limits: people just across its edge are in the next one. Its details show its region and country, its size and its code. A place far from any town is called by its code (`#gcx4z`). Town names come from a list built into ekho (adapted from [GeoNames](https://www.geonames.org), CC BY 4.0), so they work offline. Places are marked `Bitchat` in chats. People show as their nickname and the last four characters of their key (`ivan#beef`), since anyone can pick any name. Tap a name to see who it is, or to join them with someone you know (see [[People]]). You show as your IRC nick, with a key of its own for each place, so places can't be tied to each other or to your Nostr key. ekho follows no place for you, and places are public: anyone there can read them. Messages aren't kept by the relays, so there's no history from before you joined.

#### Places a gateway copies onto a channel

Some IRC servers run a gateway, a bot on the server that copies a place into one of its channels and back: everything said in the place shows in the channel, and the other way round. ekho doesn't run one; it only notices it. Bitchat users then show in the channel with `|ns` after their name, the gateway's mark for someone on Bitchat. When ekho sees this happen (the same words from the same person on both sides, or your own message coming back), the place's chat says so, with **Show as one chat** and **Keep apart**. ekho never joins them by itself.

As one chat, the place moves into the channel, and every message is marked with where it came from (`[LoRa]`, `[IRC]`, `[Bitchat]`). A message that arrived both ways shows once, marked with both (`[IRC + Bitchat]`), and a Bitchat user goes by one name. What you write goes once, through the channel, and the gateway passes it on to the place: the line above the message box says so. Your own messages that the gateway copies back fold into the one you sent. **Split off**, in the channel's details beside the place, gives the place its own chat again; what was said so far stays in the channel. Leaving the channel splits its places off too.

If you haven't joined them, your message in the place still shows in the channel as yours, marked **copied from** the place, and the same the other way round.

### Nostr

Nostr carries private messages over the internet, encrypted so only the person you write to can read them, and readable in any Nostr app that supports NIP-17. Relays hold them while someone is offline.

- In **Settings** › **Nostr** you'll find your key (npub1…) to copy and share, and your relays. It starts with four well-known public relays (the ones Bitchat uses), which pass messages on but can't read them. Type another (`wss://…`) to add it, **Remove** any, or turn Nostr off at the top; any of the four you removed are offered again to **Add**.
- To write to someone over Nostr, open their contact and paste their npub in the link field.
- With a relay of your own, you and a contact can keep your messages to it: see [[People]].
- A Nostr message from someone you haven't saved waits with the other requests. Strangers can send only a few messages a minute.

## The message box

The message box runs along the bottom. It's one line, and grows as you write more. How much of the limit you've used fills along its bottom edge, red once it's too long. From the second line on (on a computer, from the first letter), a count and a small **✕** that clears it all are by **Send**, which lights once there's something to send: in your colour when it goes privately, orange when it doesn't. What you type stays in its own conversation: open another and it's waiting when you come back.

Radio and IRC messages have to be short. In a private chat over the internet or Bluetooth, one can be about 2,000 letters (1,000 in Cyrillic). One to a machine on ntfy, or from a linked Mac, has to be short too.

The plus at its left has the rest: **Send photos**, **Take a photo**, **Send a file** and **Record a voice note** (see [[Files]]), **Send a position** (see [[Map]]), and the language to send in (see [[Translation]]).

## Private or not

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-private.png" width="230" align="right" alt="A conversation that stopped being private for one message, and is private again">

ekho's own lock shows whether only the people in the conversation can read a message. In **Chats**, a closed lock beside a name means every way that chat has is private, a radio channel with its own key for example. ekho shows it only when it knows, so a channel on Meshtastic's published key has none.

Inside a conversation it's about the next message. It's at the top right: a closed lock in your colour and **Private**, or an open orange lock and **Not private**. Tap it for who can read it and which way it goes.

A message goes by whichever way is up. When that stops being private, because Nostr is down and it goes over IRC for example, you see it in three places: an orange bar across the conversation (**Now over IRC · not private**), **Not private** at the top, and an orange **Send**. If you had already started typing while it was private, the first tap on **Send** only tells you; tap again to send it. A message already on its way privately is never moved to a way others can read, and a reply that goes where others can read it doesn't quote what was said privately.

<br clear="right">

| Lock        | Path                                                                                              | Who can read it                                                                              |
| ----------- | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| private     | Nostr, Bluetooth, a direct connection, a radio direct message, a private radio channel, a machine | Only the people in the conversation.                                                         |
| not private | IRC, a public radio channel, places, ntfy                                                         | The server, a gateway, and others in range, in the channel, or following the place or topic. |

A single message carries its own lock only when it differs from the conversation, for example a Nostr message in a conversation that now goes over IRC. A place or channel that's public throughout shows no lock on its lines.

A public radio channel is encrypted on the air, but its key is public, so anyone with a radio can read it. That's why it's not private.

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-radio-private.png" width="230" align="right" alt="Tapping private: only the two of you can read it, locked to their radio">

A radio direct message is private when it's locked to their radio, so only that radio can read it. ekho checks for each person, and when the chat says **Private** it has your radio send it that way or not at all. It takes Meshtastic 2.5 or later on both radios, and yours having heard the key of theirs, which it does by itself in time. Where it can't be done the chat says **Not private**, and a tap says why, for example that their radio runs an old version of Meshtastic. Before your radio is connected, it may say **Can't tell yet**. Messages from before ekho kept this say nothing either way.

A message that came both ways (`LoRa + IRC`) is not private, since one copy crossed IRC. A radio channel is private only when ekho knows it has its own key.

<br clear="right">

## What the labels mean

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-failed.png" width="230" align="right" alt="A conversation, and a message that failed">

ekho marks only what matters while you read, so a quiet conversation has no labels at all. Tap a message, then **Details**, for the rest: which way it went, who can read it, and whether it reached you later than it was written. A late message sits where it was written, not at the end.

| Label                                   | Meaning                                                                                                                                                                    |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Now over IRC · not private`, in orange | From here on, others can read the messages.                                                                                                                                |
| `Now over Nostr · private`              | From here on, only the two of you can.                                                                                                                                     |
| `Delivered`                             | Their radio, or their phone, has it. It doesn't mean they read it.                                                                                                         |
| `Read`                                  | They read it, and you both have read marks on. See below.                                                                                                                  |
| `Relayed`                               | Another radio repeated your channel message. It says nothing about who read it. Over Bluetooth or a direct connection, another device in the chat has it and passes it on. |
| `Sent`                                  | IRC took it, or a Nostr relay did. IRC never says more. Over Nostr it turns to **Delivered** if they use ekho too.                                                         |
| `Waiting`                               | It can't reach them privately yet. Tap it to see each way it can go and what each needs, to stop it, or to send it over IRC.                                               |
| `Waiting for internet`                  | The same, and your phone is offline.                                                                                                                                       |
| `Not sent`                              | You stopped it while it was waiting. Tap it to send it after all.                                                                                                          |
| `Failed · tap to retry or use IRC`      | Tap it to retry by radio or send via IRC. You choose; ekho never switches by itself. Where there's one way only, it says just that.                                        |
| `IRC` beside a channel in **Chats**     | The channel is IRC only: your radio has no channel for it.                                                                                                                 |
| `Failed ·` before a chat's last message | That message didn't go. Open the chat and tap it.                                                                                                                          |

Tap one that failed to see why, and to send it again: the way it was going, or the other way beside it.

<br clear="right">

### Ticks in place of words

If you prefer ticks, turn on **Ticks** in **Settings** › **Messages**: one for sent, two for delivered, and two in your colour for read. They show only what ekho knows, so on IRC there's never more than one. A message that waits or didn't go still says so in words.

### Delivery reports

When a contact's message reaches your phone over the internet, ekho tells theirs, so they see **Delivered**. It never says you read it, and it goes only to people in your contacts. Turn it off in **Settings** › **Messages**, and they see **Sent** instead.

### Read marks

Off until you turn them on, in **Settings** › **Messages**. Once you and a contact both have them on, each sees which messages the other read. Until then neither sees what the other read. It counts from when you turned it on, only in private chats with people in your contacts, and it travels only privately, over the internet or Bluetooth, never by radio or IRC.

## Pasted text over IRC

IRC sends every line as a message of its own, so someone pasting a list or some code reaches you as many. ekho puts the lines back together: one message, with its line breaks and indents, one notification, and one to answer. A reply or a reaction to any of its lines shows on it.

It goes by speed: lines from one person that come faster than anyone types. Short messages typed one after another stay apart. Lines that waited while your phone slept stay apart too, as they arrive together however they were written. What you paste goes out the same way: people using ekho see one message, and other IRC apps a line for each.

## Replies and reactions

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-message.png" width="230" align="right" alt="A message tapped: reactions in a row, and reply under them">

Tap a message to react or reply. The reactions used most are in one row; **+** has more, and a field for any other emoji. Under them is **Reply**, and under that **Copy**, **Keep** (saves it to your [[Notes]]) and, for a translated message, **Original**. Everything known about the message is behind **Details**: when it came and which way, who can read it, and who reacted.

To reply without opening anything, swipe the words of a message left.

Photos and files take reactions and replies the same way. A tap on a photo opens it large, so it has the two buttons beside its time too, and holding it opens the rest.

A message with a link opens the link on a tap, so it has two buttons beside its time: a face to react and an arrow to reply. Holding a message, its preview or its picture opens the same as a tap does on others.

By radio they're real ones: a reply shows what it answers above it, a reaction sits under the message. They're sent the way the Meshtastic app sends its own, so people using it get them as replies and reactions, and theirs show here.

Between people using ekho they show the same way over Nostr, Bluetooth and direct connections. The text says what's answered too, so other apps and older versions of ekho still make sense of it:

```
↩️ "lena: and the…": 👍
```

IRC has no replies, so there that text is all that goes, written the way people on IRC asked for. ekho recognises it and shows a reply or a reaction where it can tell which message is meant. Where it can't, it shows the text.

Someone's reaction to what you said notifies you. A machine's to its own message doesn't, such as a ✅ on something that's done.

Tap the line above a reply to go to the message it answers, which lights up for a moment.

## Mentions

Type `@` in a channel or a place to mention someone: a list opens above the message box with who's there, whoever wrote last first, and narrows as you type. Tap a name, or press Return for the first one, then write the rest and send. The name takes your colour in the box, so you know it's a mention (not on a Mac yet). A tap anywhere else puts the list away.

They get it the way their own app knows it, so it works for people without ekho too:

| Where                 | What goes out                                    |
| --------------------- | ------------------------------------------------ |
| Radio                 | `@!0e8666a6`, as Meshtastic's Android app has it |
| IRC, Bitchat places   | `@nick`                                          |
| Someone from MeshCore | `@[name]`                                        |

In ekho they all show as a bold **@name**, amber when it's you. Any app, bot or script that writes `@[name]` or `@!node` shows the same way.

A channel line mentioning you notifies you, unless you set that channel to **Nothing**; you can also have every message notify you: see [[Channels]].

## Links, pictures, sound and video

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-link.png" width="230" align="right" alt="A link from a contact, shown as a preview with its title and picture">

- Links are tappable, and tapping a message with a link opens it.
- Once a link has something to show, its preview, picture or player takes the link's place, with any words around it above. The full address is in the message's details, with **Copy link**: hold the message, or tap the line under a player, to get to them.
- Pages show a small preview: their picture, title and the site the link goes to. YouTube links show the video's title and thumbnail.
- A link to a picture shows the picture.
- A link to a sound or video file (mp3, wav, ogg, m4a, mp4, webm and more) plays in the conversation. To someone in your contacts you can also send the file itself, with nothing to upload: see [[Files]].
- Previews load three at a time, and are kept as long as a chat has the link, so they don't load again. To clear them, see [[Settings]], **Storage**.
- Links, pictures and videos from people in your contacts show by themselves, however they reach you. Loading one tells its site your internet address, so for anyone else's, tap **Show link**. The same goes for a message under a contact's name when something about it changed, such as another IRC login than their usual one, or their radio's key. Someone you chose to **Always show** in a place counts as a contact here. To have every link wait for your tap, turn off **Load links** in **Settings** › **Messages**.
- The latest two videos show their first frame, ready to play, and new ones do as they arrive, up to four at once. For older ones, or a link sent twice, tap **Play video**.
- Only secure (`https`) links have previews.
- A link to a point on a map shows as a position and opens on ekho's map: see [[Map]].

<br clear="right">

## Long conversations

A conversation opens on its latest 40 messages, so a busy channel opens quickly. Scroll up and older ones load as you go. Previews load for the messages on show.

Your phone keeps private chats for **a month**, or **everything**, as you choose in **Settings** › **Messages** › **Older messages**. If you had ekho before there was a choice, it keeps everything until you say, and tells you how many messages would go before they do. One chat can have its own way: tap its name, then **Older messages**, where you can also delete all its messages.

Messages that go are gone for good from your phone, your linked computer and their photos. The other person still has theirs. What you haven't read, or wasn't sent, stays. Your linked computer needs an ekho that's up to date.

ekho doesn't clear photos in your downloads, backups you made before, what an always-on device kept from IRC, or its own files of what you wrote on your linked computer.

Channels, places, ntfy topics, machines, rooms to control and message requests you haven't answered keep their newest 500 messages, and so does every chat on a linked Mac.

## Tidy up

A lit dot on the corner of a picture in chats means that person is online now (their radio heard lately, their nick on IRC, or their phone close by), or that room is live (a path that carries it is up). No dot: offline, and messages wait or go the slower way.

Swipe a chat in the list:

- **Right** marks it read. If it's read already, it marks it unread, so you remember to come back to it (on that device only).
- **Left** opens two buttons. **Pin** keeps it at the top of chats. **Remove** takes it off the list.
- **All the way left** removes it at once.

Removing deletes nothing: tap **Undo** just after, find it in search, or it comes back when someone writes in it. A pinned chat can't be removed until you unpin it.

You can pin from a chat's info too (tap the name at the top): the pin is at the top right.
