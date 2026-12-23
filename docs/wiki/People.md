# People

Find anyone from the search at the top of **chats**. Tap it before typing and it shows a button to **add someone in person** (see [[Bluetooth]]), then who's **close by now** (saved contacts whose phone is in range over Bluetooth, then radios heard lately, the most recent first), then your **saved contacts**, then **your rooms**. Type, and it searches every path: rooms first, then people by name, nick or node, the closest first, one row per person, **online** or **offline**. Tap someone to open your conversation with them. **cancel** or back leaves search.

## Save to contacts

Talking to someone doesn't make them a contact. Open them (tap their name, or their info in your conversation) and tap **save to contacts**. They show under **saved contacts** in search, seen or not. **remove from contacts** takes them out again; your conversation stays either way.

## Your profile and pictures

In **settings › you › profile** you set a picture, a name and a line about you (up to 140 letters). Tap **change picture** to pick one from your phone; only a small square copy is shared, and where and when the photo was taken stays on your phone. Press **save**.

Your saved contacts get it privately: straight from your phone when you're close by over Bluetooth, or over Nostr when you share a relay. When you change it, they get the new one the next time either way reaches them. People in your private radio channels who use ekho see your name and picture, not the line about you, unless you turn that off in the channel's info (see [[Channels]]). Nobody else sees it: IRC, the radio and places keep showing your nick, radio name or place name, listed under **how others see you**.

Their profiles work the same way for you. A saved contact's picture shows in chats and on their info, with their own words and where it came from (**from their phone** or **from them over nostr**). Someone you met in person shows by the name in their profile, unless you gave them one of your own; then theirs shows under it as **their name: …**, as it does for anyone you haven't met. If you haven't met them in person, their info says **not met in person**, since anyone could use a friend's photo. Everyone else shows their **signal**: a small pattern of falling light drawn from who they are, the same on every phone. Someone you met in person is drawn from their phone's key, so a stranger using their nick looks different; anyone else from their nick or radio. Channels and places get one too, in their path's colour, unless someone set a private channel's picture (see [[Channels]]). You can give a [[Machines|machine]] of yours a picture too. Until you pick a picture, yours is your own signal. A linked Mac shows the same pictures, and your own, as your phone has them; you change yours on the phone.

## Verified: people you met in person

Anyone can use any IRC nick or radio name, so a name alone doesn't prove who wrote something. Add someone in person (see [[Bluetooth]]) and they become **verified**: their info shows **✓ met in person**, and lists **what proves it's them**, the keys their phone handed over (their Nostr key, their phone's key, their Bluetooth chat).

From then on, their messages are expected to be proven theirs, signed by a key you got when you met (Nostr, or Bluetooth chat). In your chat with them, only what's out of the ordinary is marked:

- **not proven**: it came over a path that can't tell who sent it, like IRC or the radio. It may still be them, but anyone could have used their name. Tap the message to see why.
- **⚠ may not be them**: the IRC server says someone else's account sent it, or nobody logged in at all, not the account they gave you when you met. This shows in channels too.

A message with neither is proven. Its details say how. Nothing said in a channel can be proven, so only the warning shows there.

People you haven't met show none of these: their info says **not verified**.

If they log in to IRC with a password, their card also carries their IRC account. That's only the server's word, so it never proves a message, but it lets ekho warn you when someone else is using their nick. It works on servers that tag messages with the sender's account (most modern ones do).

If someone you met adds a key later (say they turn on Nostr, or set up an IRC login), their phone tells yours by itself, signed by the phone you met. A line in your conversation says what changed, like **🔑 a new Nostr key, signed by the phone you met**, and their messages over it count as proven from then on. A key they stop using proves only what came before. A new phone can't vouch for itself: meet again.

If you'd already heard their radio or seen their nick before meeting, ekho doesn't assume it's them (anyone can put a name on their card): open them and use **same person as…** to join the two.

## Let someone through Do Not Disturb (Android)

Messages proven to be from someone you met in person arrive as their own conversation, listed under **Conversations** in the notification shade. Messages that aren't proven, even from them, arrive as ordinary notifications, so nobody using their nick can get through. To let one person through Do Not Disturb:

1. When a message from them arrives, long-press the notification and choose **Priority**.
2. In **Settings › Notifications › Do Not Disturb › People › Conversations**, allow **Priority conversations**.

Nobody else, no channel, and no unproven message gets through. ekho doesn't need access to your phone's contacts for this.

## Connect with someone from IRC or the radio

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-connect.png" width="230" alt="Someone from IRC asking to connect">

You know someone from IRC or their radio, and you both use ekho? Open their info and tap **ask to connect on ekho**. They get a short message with your ekho contact, the way you already talk. In ekho it shows as a card: if they tap **connect** on it, you're in each other's contacts: from then on you chat privately over Nostr whenever a radio isn't in reach, and see each other's name and picture. If they don't use ekho, they just see the message. The card in your chat says whether they've said yes yet.

Nobody is added until they say yes, and an ekho contact someone already has is never replaced. Connecting doesn't prove who someone is, as anyone can use a nick or a radio name: they stay **not verified** until you meet. You need Nostr on (**settings › nostr**), and it's done on your phone, not on a linked Mac.

## Message requests

When someone who isn't in your contacts writes to you first, on the radio or IRC, their message waits under **message requests** at the top of chats instead of among your chats, with one quiet notification for all of them. Open one to read it. Reply and it becomes a normal chat; **save to contacts** saves them; **delete** removes them and what they sent.

Someone in a private radio channel with you isn't a stranger, so their message comes in as a normal chat, marked with the channel you share. If you'd rather not hear from them, **mute and delete** removes the chat and drops anything more they send privately. Undo it in **settings › muted**.

## Tap a name

Tap the name above anyone's message in a channel to open them: your conversation with them, and their info.

People in a Bitchat place open the same way. ekho knows them only by their key in that place, so there's no private chat with them: their info shows which place they're from, and **open** takes you to its chat. A place's own details list everyone who **wrote here**, each a tap from their info.

## One person, two paths

The same person often shows up twice: as their radio node, and as their IRC nick (`Tomas` and `Tomas|mt` are the same person). ekho can't know that by itself, as anyone can type any nick. You can:

1. Open one of them, type the other's name, nick or node under **same person as…**, and tap them.
2. They're now one contact, reached on both paths, in one conversation.
3. In channels, their lines from either nick or node show under one name: the name you gave them, else the name they gave in person or in their profile.
4. From then on, the same message from them over both paths within two minutes shows once. Tap it to see that it came both ways.

It works for people in Bitchat places too: join someone there with their nick or radio, or two people from two places with each other. Bitchat gives everyone a new key in each place, so join them once per place. Got it wrong? **not them**, beside the place in their info, takes it off again (on the phone).

You can type anyone ekho has seen, even if you never opened them: on IRC, on your radio, or writing in a place.

Joining is only your word for it, so it never makes a message proven to be theirs.

## Who is this nick?

In a person's info, tap **whois** beside their nick. The server's answer shows underneath: real name, host, account, channels, how long they've been idle. Typing `/whois nick` does the same (see [[IRC commands]]).

If the nick belongs to someone's radio, shown on IRC by a bridge, ekho asks by itself when you open their info. When IRC says which radio it is, **add radio** puts it in their info with one tap, and you reach them both ways. ekho never adds it for you, as anyone can take a nick, and doesn't offer a radio that someone you know already has. If that radio is a relay that takes no messages, it says so instead.

## Add a radio from its link

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-radio-link.png" width="260" align="right" alt="A radio's link opened: its name, id and key, and adding it to someone">

Meshtastic's apps share a radio as a link starting `https://meshtastic.org/v/#`. In a chat, ekho shows whose radio it is under the message. Tap it to open it, or paste a link into the search on **chats** or into someone's info. Then:

- **add to …** adds the radio to whoever sent you the link. **add as someone new** makes a new contact. ekho says so when it can't be sure who sent the link, as on IRC. If you write to them privately now, messages go by radio instead whenever yours hears others nearby, unless your phones are connected directly.
- If someone you know already has that radio, ekho says who, and never adds it to whoever sent the link. If they really are one person, open the one you know and join them under **same person as…**.
- **give my radio its key** hands the radio's key to yours. Your radio can then encrypt what you send to that radio alone, without having heard it first. It's sent over Bluetooth or USB, so do it on the device your radio is connected to.
- If your radio already has **a different key** for that radio, ekho says so in red. They may have reset it, or someone may be posing as them: ask before you replace it. Your radio can still refuse a new key.
- A relay or a gateway that **doesn't take messages** can't be added, as nobody would read what you send it.

Anyone can make a link with any name on it, so a radio added this way never makes someone **verified**.

## Share your radio

With your radio connected, open **settings › radio** and tap **share your radio**. Anyone with a Meshtastic app can scan the code. For someone on ekho, tap **copy link** and send it to them. It holds your radio's name, id and public key, which your radio already tells everyone in range.

## Connect directly

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-direct.png" width="230" alt="A contact asking to connect directly, with allow and not now">

Your phone and a saved contact's can connect straight to each other over the internet, with no relay in between. Turn on **connect directly** in their info. ekho asks them, and they see **wants to connect directly** in their chat with you. It works once you both say yes.

- **You'll each see the other's internet address**, as with any direct connection. That's why it's off until you both agree. Nothing about yours is given out by asking.
- You connect while you both have ekho open and one of you has the chat open or a message waiting. Their info says **connected now**.
- With someone you added in person, private messages get through even with every relay down. Tapping one says how it went. While you're connected, messages go that way first, before the radio and Nostr.
- Turn it off any time: the connection ends at once.
- Some networks, such as some offices, hotels and mobile operators, block direct connections. Everything else still works.

## Use only one relay

If you run a Nostr relay of your own, you and a saved contact can keep your private messages to it, so no public relay sees when you write to each other. Public relays never see what you say either way.

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-relay.png" width="230" align="right" alt="A contact asks for your messages to use only one relay">

1. Add your relay in **settings** › **nostr**, and keep the public ones there for everyone else.
2. Open the contact's info and turn on **use only** your relay.
3. They see the ask in their chat with you and tap **allow**. Their ekho then connects to it for messages with you, and nobody else.

- **Nothing changes until it works for both.** Your messages use every relay until each phone has heard the other through yours.
- **Messages wait.** While your phone can't reach the relay, a message says **waiting for your relay** and goes by itself once it can. While theirs can't, the relay holds it for them for as long as it's set to keep messages, so set yours to keep them a good while.
- It's about relays only: messages still go by radio or Bluetooth when those reach them. They never go over IRC by themselves.
- Turn it off any time, either of you, or take the relay off your list. It ends for both, and what was waiting, or they may not have seen yet, goes over all your relays.
- Whoever runs the relay sees both your internet addresses and when you write.

<br clear="right">

## Online or offline

Under a person's name, in their conversation and in search, ekho says **online** or **offline**: online means their radio was heard lately, their nick is in one of your channels, or their phone is close by over Bluetooth or connected directly. Tap their name for their info, which lists how ekho reaches them, each path with when it last saw them. Nostr can't tell who's there, so someone only it reaches shows offline, but you can still write: it keeps your message until they're back.

In a channel, the names of people you saved are in the main colour, so you can pick them out. That's the name you know, not proof it's them.
