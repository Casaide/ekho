# People

Find anyone with **Find** at the top of **Chats**. Before you type it has the map, **Someone beside you** (see [[Bluetooth]]) and **Someone far away**, then who's **Close by now** (saved contacts whose phone is in range over Bluetooth, then radios yours heard directly), then your **Saved contacts**, **Your rooms** and the others your radio heard. Type, and it searches every path: rooms first, then people by name, nick or node, the closest first, one row per person, **Online** or **Offline**. Tap someone to open your conversation with them. The arrow at the top, or back, leaves it.

## Save to contacts

Talking to someone doesn't make them a contact. Open them (tap their name, or their info in your conversation) and tap **Save**. They show under **Saved contacts** in search, seen or not. To take them out again, tap **Edit**, then **Remove from contacts**; your conversation stays either way.

## Your profile and pictures

In **Settings › Profile** you set a picture, a name and a line about you (up to 140 letters). Tap the picture on your card to pick one from your phone, drag the square over the part you want, and tap one of the prints under it if you'd like it drawn like the cards, in flat layers of two colours: **Yours** has your own card's, and then yellow, red, blue, rose and cream. **None** keeps it as it is. Only a small square copy is shared, and where and when the photo was taken stays on your phone. Press **Save**.

Your saved contacts get it privately: straight from your phone when you're close by over Bluetooth, or over Nostr when you share a relay. When you change it, they get the new one the next time either way reaches them. People in your private radio channels who use ekho see your name and picture, not the line about you, unless you turn that off in the channel's info (see [[Channels]]). Nobody else sees it unless you make it public: IRC, the radio and places keep showing your nick, radio name or place name, listed under **How others see you**.

### Show it to everyone

Turn on **Show my profile to everyone** on the same screen, and people who use ekho see your picture, name and line without either of you adding the other. It's off until you turn it on.

- **Who sees it:** people in the same IRC channels as you, and anyone who has your Nostr key, in other Nostr apps too. People who know you only by radio or from a Bitchat place don't.
- **What it shows:** it's kept on your Nostr relays, where anyone can read it, and it shows that your IRC nick and your Nostr key are both you.
- **Turning it off** takes it down, but copies people made can stay. Do it while Nostr is on, and before you uninstall ekho: neither turning Nostr off nor uninstalling takes it down.
- On some IRC servers, turning it on or off reconnects you for a moment.

You see theirs the same way: their picture in chats, and their name and line on their info, marked **From their public profile**. Anyone can pick any name and picture, so it doesn't tell you who somebody is. Public profiles don't show on a linked Mac yet.

Their profiles work the same way for you. A saved contact's picture shows in chats and on their info, with their own words and where it came from (**from their phone** or **from them over Nostr**). Someone you met in person shows by the name in their profile, unless you gave them one of your own; then theirs shows under it as **their name: …**, as it does for anyone you haven't met. Everyone has a card, and one without a picture shows the landscape on it: drawn from who they are, the same on every phone. Someone you met in person is drawn from their phone's key, so a stranger using their nick looks different; anyone else from their nick or radio. Channels and places get one too, drawn as their place is (mountains, sea or plain) where ekho knows it, unless someone set a private channel's picture (see [[Channels]]). You can give a [[machine|Machines]] of yours, or an ntfy topic you follow, a picture too. Until you pick a picture, yours is your own landscape. A linked Mac shows the same pictures, and your own, as your phone has them; you change yours on the phone.

### Their card

Tap someone's name for their card. Three boxes under it say what's between you: **Saved** and when, **Private** once the two of you can write privately, and **Met** and when, if you added each other in person. An empty box says nothing against them.

The landscape is never proof of who someone is: go by the boxes.

## When something about a message changed

Saving someone is up to you, and so is trusting them: ekho puts no mark on your contacts or their messages. It only says when something isn't as it was, in a few words beside the message's time. Tap the message for more; what's wrong shows first:

- **Their radio's key changed.** Normal after a radio is reset or replaced. It shows once, on the first message with the new key.
- **Not their usual login.** On IRC, it was sent from another account than the one they gave you when you added them in person, or without logging in. This shows in channels too, on servers that say who's logged in (most modern ones do).

## Add someone in person

Adding someone in person (see [[Bluetooth]]) swaps keys between your phones, so ekho can tell their messages by them. Their info then says **added in person**, and lists those keys.

If someone you met adds a key later (say they turn on Nostr, or set up an IRC login), their phone tells yours by itself, signed by the phone you met. A line in your conversation says what changed, like **🔑 a new Nostr key, signed by the phone you met**, and ekho knows their messages by it from then on. A new phone can't vouch for itself: meet again.

If you'd already heard their radio or seen their nick before meeting, ekho doesn't assume it's them (anyone can put a name on their card): open them, tap **Edit** and use **Same person as…** to join the two.

## Add someone far away

Adding someone is a choice you both make, so you swap keys, like phone numbers:

1. Tap **Find** at the top of **Chats**, then **Someone far away**.
2. Tap **Copy key** on your card and send it to them with any app you both have.
3. Paste the key they send you, and their card appears. Type their name and tap **Add**. If you're looking at each other's screens, the code on your card is your key too.

They do the same with yours. Until they have, their info says **Asked** and what you write waits; it goes by itself once they've added you, and a line in the chat says they did. If they wrote to you before you added them, those messages come in then, as long as a relay still has them (up to a month).

Only people you've added can write to you over Nostr. Nobody else gets through, and you aren't told that they tried. The exceptions are people you let in some other way: someone who says yes when you ask to connect, people in a private channel with you, people you saved from [[Bitchat]], and anyone you'd already written to there.

Someone in a private channel with you gets what you write as long as your name shows there: set one in **Settings › Profile** (see [[Channels]]).

If they use another Nostr app instead of ekho, what you write waits until they write to you first.

It needs Nostr on (**Settings › Nostr**), and it's done on your phone, not on a linked Mac.

## Let someone through Do Not Disturb (Android)

Messages that came with a key you got from someone in person arrive as their own conversation, listed under **Conversations** in the notification shade. Any other message, even from them, arrives as an ordinary notification, so nobody using their nick can get through. To let one person through Do Not Disturb:

1. When a message from them arrives, long-press the notification and choose **Priority**.
2. In **Settings › Notifications › Do Not Disturb › People › Conversations**, allow **Priority conversations**.

This holds whether ekho is open or closed. Nobody else, no channel, and no message without their key gets through. ekho doesn't need access to your phone's contacts for this.

## Connect with someone from IRC or the radio

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-connect.png" width="230" alt="Someone from IRC asking to connect">

You know someone from IRC or their radio, and you both use ekho? Open their info, tap **Connect**, then **Ask to connect**. They get a short message with your ekho contact, the way you already talk. In ekho it shows as a card: if they tap **Connect** on it, you're in each other's contacts: from then on you chat privately over Nostr whenever a radio isn't in reach, and see each other's name and picture. If they don't use ekho, they just see the message. The card in your chat says whether they've said yes yet.

Nobody is added until they say yes, and an ekho contact someone already has is never replaced. Anyone can use a nick or a radio name, so check with them if you're not sure. You need Nostr on (**Settings › Nostr**), and it's done on your phone, not on a linked Mac.

## Message requests

When someone who isn't in your contacts writes to you first, on the radio, on IRC or close by, their message waits under **Message requests** at the top of chats instead of among your chats, with one quiet notification for all of them. Open one to read it. Reply and it becomes a normal chat; **Save to contacts** saves them; **Delete** removes them and what they sent.

Someone in a private radio channel with you isn't a stranger, so their message comes in as a normal chat, marked with the channel you share. If you'd rather not hear from them, **Mute and delete** removes the chat and drops anything more they send privately. Undo it in **Settings › Messages › Muted**.

## Tap a name

Tap the name above anyone's message in a channel to open them: your conversation with them, and their info.

Tap a message in a channel, then **Details**. If it's from one of your contacts under a nick or a radio's name, they say whose it is, what else they go by and how ekho knows; tap their name there for their info.

People in a Bitchat place open the same way. ekho knows them only by their key in that place, so there's no private chat with them: their info shows which place they're from, and **Open** takes you to its chat. A place's own details list everyone who **wrote here**, each a tap from their info.

Someone on the radio goes by their radio's full name, the one they gave it, as they do in the Meshtastic app's list. Until your radio has heard it, ekho shows the short one (up to 4 characters), or the radio's ID; what they said before is renamed too once it has. A name too long for the line is cut; the message's **Details** have all of it.

## The icon after a name

Some IRC servers have a gateway that brings in people from other networks, and ends their nicks with where they're from: `Rowan|mt`, `Rowan|mc`. ekho shows the name alone, with a small icon after it:

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-networks.png" width="260" alt="A channel where each name has its network's icon after it, and two people called Rowan are on different networks">

- three linked dots: **Meshtastic**
- a ring with a dot in it: **MeshCore**
- a speech bubble: **Bitchat**
- an N: **Nostr**

Nobody on IRC itself has one, nor anyone in a chat where everyone is on the same network. Their info says it in words, **on MeshCore**, and has the whole nick, which is still what messages go to. Notifications show the whole nick too. Anyone can type such an ending, so the icon says where someone seems to be, not who they are.

Rather see names as they come? Turn **Icons** off in **Settings › Look**.

## One person, two paths

The same person often shows up twice: as their radio node, and as their IRC nick (`Tomas` and `Tomas|mt` are the same person). ekho can't know that by itself, as anyone can type any nick. You can:

1. Open one of them, tap **Edit**, type the other's name, nick or node under **Same person as…**, and tap them.
2. They're now one contact, reached on both paths, in one conversation.
3. In channels, their lines from either nick or node show under one name: the name you gave them, else the name they gave in person or in their profile.
4. From then on, the same message from them over both paths within two minutes shows once. Tap it, then **Details**, to see that it came both ways.

It works for people in Bitchat places too: join someone there with their nick or radio, or two people from two places with each other. Bitchat gives everyone a new key in each place, so join them once per place. Got it wrong? **Not them**, beside the place in their info, takes it off again (on the phone).

### Take someone apart again

If you joined two people by mistake, open them, tap their name for their info, then **Edit**, and tap **Not them** beside the IRC nick or radio that isn't theirs. The next message from it starts a chat of its own, under **Message requests** until you answer or save them. What was said so far stays where it is, and you can join them again at any time.

It shows once they have more than one way to be reached. With a linked Mac, do it on the phone.

You can type anyone ekho has seen, even if you never opened them: on IRC, on your radio, or writing in a place.

Joining is only your word for it, so it isn't a check of who they are.

## Who is this nick?

In a person's info, tap **Whois** beside their nick. The server's answer shows underneath: real name, host, account, channels, how long they've been idle, and anything else it says, such as how a radio is heard. It says so when nobody has that nick now. Typing `/whois nick` does the same (see [[IRC commands]]).

If the nick belongs to someone's radio, shown on IRC by a gateway, ekho asks by itself when you open their info. When IRC says which radio it is, **Add radio** puts it in their info with one tap, and you reach them both ways. ekho never adds it for you, as anyone can take a nick, and doesn't offer a radio that someone you know already has. If that radio is a relay that takes no messages, it says so instead.

## Add a radio from its link

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-radio-link.png" width="260" align="right" alt="A radio's link opened: its name, id and key, and adding it to someone">

Meshtastic's apps share a radio as a link starting `https://meshtastic.org/v/#`. In a chat, ekho shows whose radio it is under the message. Tap it to open it, or paste a link into **Find** on **Chats** or into someone's info. Then:

- **Add to …** adds the radio to whoever sent you the link. **Add as someone new** makes a new contact. ekho says so when it can't be sure who sent the link, as on IRC. If you write to them privately now, messages go by radio instead whenever yours hears others nearby, unless your phones are connected directly.
- If someone you know already has that radio, ekho says who, and never adds it to whoever sent the link. If they really are one person, open the one you know, tap **Edit** and join them under **Same person as…**.
- **Give my radio its key** hands the radio's key to yours. Your radio can then encrypt what you send to that radio alone, without having heard it first. It's sent over Bluetooth or USB, so do it on the device your radio is connected to.
- If your radio already has **a different key** for that radio, ekho says so in red. They may have reset it. Check with them before you replace it. Your radio can still refuse a new key.
- A relay or a gateway that **doesn't take messages** can't be added, as nobody would read what you send it.

Anyone can make a link with any name on it, so add one only if you know whose it is.

## Share your radio

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-radio-share.png" width="230" align="right" alt="Your radio as a code to scan, with copy link">

With your radio connected, open **Settings › Radio** and tap **Share your radio**. Anyone with a Meshtastic app can scan the code. For someone on ekho, tap **Copy link** and send it to them. It holds your radio's name, id and public key, which your radio already tells everyone in range.

<br clear="right">

## Connect directly

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-direct.png" width="230" alt="A contact asking to connect directly, with allow and not now">

Your phone and a saved contact's can connect straight to each other over the internet, with no relay in between. In their info, find **Direct** in the list of how ekho reaches them and turn its switch on. ekho asks them, and they see **wants to send photos and files directly** in their chat with you. It works once you both say yes.

- **You'll see each other's internet address**, as with any direct connection. That's why it's off until you both agree. Nothing about yours is given out by asking.
- You connect while you both have ekho open and one of you has the chat open or a message waiting. **Direct** says **Connected now** meanwhile.
- With someone you added in person, private messages get through even with every relay down. Tapping one says how it went. While you're connected, messages go that way first, before the radio and Nostr. With anyone else it's for photos and files.
- Turn it off any time: the connection ends at once.
- Some networks, such as some offices, hotels and mobile operators, block direct connections, and two phones both on mobile data often can't connect. ekho says so: try Wi-Fi on either phone. Everything else still works.

## Use only one relay

If you run a Nostr relay of your own, you and a saved contact can keep your private messages to it, so no public relay sees when you write to each other. Public relays never see what you say either way.

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-relay.png" width="230" align="right" alt="A contact asks for your messages to use only one relay">

1. Add your relay in **Settings** › **Nostr**, and keep the public ones there for everyone else.
2. Open the contact's info and turn on **Use only** your relay.
3. They see the ask in their chat with you and tap **Allow**. Their ekho then connects to it for messages with you, and nobody else.

- **Nothing changes until it works for both.** Your messages use every relay until each phone has heard the other through yours.
- **Messages wait.** While your phone can't reach the relay, a message says **Waiting**, or **Waiting for internet** if you're offline. While theirs can't, the relay holds it for them for as long as it's set to keep messages, so set yours to keep them a good while.
- **Photos, files and voice notes go through it too**, up to 25 MB each, if the relay is on a private network: Tailscale, or your home's. ekho can't tell whether any other relay is public, so files don't go there. They're encrypted, wait there until the other downloads them, and ekho then asks the relay to delete them. Any that are never downloaded carry a date, a week on, for the relay to delete them by itself. A relay you've stopped using is asked again only if you use it again. You don't both need ekho open, or a direct connection. Your relay needs to take app data (event kind 30078) of up to 64 KB, as most do. Bigger files need a direct connection.
- It's about relays only: messages still go by radio or Bluetooth when those reach them. They never go over IRC by themselves.
- Turn it off any time, either of you, or take the relay off your list. It ends for both, and what was waiting, or they may not have seen yet, goes over all your relays.
- Whoever runs the relay sees both your internet addresses and when you write.

<br clear="right">

## Online or offline

Tap a person's name in their conversation and ekho says **Online** or **Offline**, as it does when you search: online means their radio was heard lately, their nick is in one of your channels, or their phone is close by over Bluetooth or connected directly. Tap their name for their info, which lists how ekho reaches them, each path with when it last saw them. For someone added in person that begins with Bluetooth, which carries your messages first while your phones are connected close by, and a direct connection over the internet, with what it means under it. Nostr can't tell who's there, so someone only it reaches shows offline when you search. You can still write: it keeps your message until they're back, and a conversation that goes over the internet doesn't say **Offline**.

In a channel, the names of people you saved are in the main colour, so you can pick them out. That's the name you know, not proof it's them.
