# People

Find anyone from the search at the top of **chats**. Tap it before typing and it shows a button to **add someone in person** (see [[Bluetooth]]), then who's **close by now** (saved contacts whose phone is in range over Bluetooth, then radios heard lately, the most recent first), then your **saved contacts**, then **your rooms**. Type, and it searches every path: rooms first, then people by name, nick or node, the closest first, one row per person, **online** or **offline**, with the ways they're around now (radio, IRC, Bluetooth). Tap someone to open your conversation with them. **cancel** or back leaves search.

## Save to contacts

Talking to someone doesn't make them a contact. Open them (tap their name, or their info in your conversation) and tap **save to contacts**. They show under **saved contacts** in search, seen or not. **remove from contacts** takes them out again; your conversation stays either way.

## Let someone through Do Not Disturb (Android)

Messages from people in your contacts arrive as their own conversation, listed under **Conversations** in the notification shade. To let one person through Do Not Disturb:

1. When a message from them arrives, long-press the notification and choose **Priority**.
2. In **Settings › Notifications › Do Not Disturb › People › Conversations**, allow **Priority conversations**.

Nobody else, and no channel, gets through. ekho doesn't need access to your phone's contacts for this.

## Message requests

When someone who isn't in your contacts writes to you first, on the radio or IRC, their message waits under **message requests** at the top of chats instead of among your chats, with one quiet notification for all of them. Open one to read it. Reply and it becomes a normal chat; **save to contacts** saves them; **delete** removes them and what they sent.

## Tap a name

Tap the name above anyone's message in a channel to open them: your conversation with them, and their info.

## One person, two paths

The same person often shows up twice: as their radio node, and as their IRC nick (`BLAGOY` and `BLAGOY|mt` are the same person). ekho can't know that by itself, as anyone can type any nick. You can:

1. Open one of them, and under **same person as…** tap the other.
2. They're now one contact, reached on both paths, in one conversation.
3. In channels, their lines from either nick or node show under one name: the name you gave them, or the first one's.
4. From then on, the same message from them over both paths within two minutes shows once, labelled `[lora + irc]`.

## Who is this nick?

In a person's info, tap **whois** beside their nick. The server's answer shows underneath: real name, host, account, channels, how long they've been idle. Typing `/whois nick` does the same (see [[IRC commands]]).

## Online or offline

Under a person's name, in their conversation and in search, ekho says **online** or **offline**: online means their radio was heard lately, their nick is in one of your channels, or their phone is close by over Bluetooth. Tap their name for their info, which lists how ekho reaches them, each path with when it last saw them. Nostr can't tell who's there, so it doesn't count; it keeps your message until they're back.
