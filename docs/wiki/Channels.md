# Channels

Your channels are among your chats. To find one, tap **Find** on **Chats**: before you type it shows the rooms you're in; type to find any of the server's channels, those you're in first, and tap one to open it (joining it if you weren't in it).

- **Nothing is joined for you.** You pick channels to join, in setup, in **Settings** › **IRC**, or by opening one from search. Some servers put everyone in a channel on connecting: ekho leaves it at once unless you joined it yourself.
- **Join by name:** in **Settings** › **IRC**, type it under **Channels**, or type it with its `#` in **Find** on **Chats**.
- **Find channels:** in the same settings, shows the server's channels, the busiest first, with how many people are in each. Tap one to join and open it.
- **Who's here:** each channel shows how many people are in it now. Open its info for the list, and tap someone to message them.
- **Notifications:** open its info and choose under **Notify me about**: **All messages**, **Only my name** or **Nothing**. Each chat starts at **Only my name**, meaning your nick or your radio's name, so a busy channel doesn't buzz all day; for a small group of friends, pick **All messages**. An ntfy topic starts at **All messages**. Someone you muted never notifies you, nor do lines ekho has hidden as spam. With ekho closed, only IRC channels can notify you, and only with an [[Always-on device]].
- **Rename:** open its info and tap **Edit** to give it a name of your own.

## Radio channels

- **Your radio's channels** each have a chat of their own, everyone in range included. They're hidden until you switch on **Show radio channel messages** in **Settings** › **Radio**; under it, tap a channel to hide or show just that one. Direct messages always arrive. Showing or hiding one never changes which IRC channel it's paired with.
- **Paired with IRC:** a channel paired with one of your radio's channels shows "Radio and IRC", and its messages go by radio when radios are around. One with no radio channel is IRC only.
- **Leaving one** keeps its messages for a week: tap **Undo**, or join it again, and they're back. After that they're gone. See [[Settings]], **Storage**.

## Private radio channels

A channel with a key of its own, that only people you hand it to can read. It works with no internet, and with people on the Meshtastic app.

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-channel-new.png" width="230" alt="A private radio channel just made, with contacts to send it to"> <img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-channel-link.png" width="230" alt="A chat where someone sent a private radio channel, shown as a card"> <img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-room.png" width="230" alt="A private channel's details, with its picture and who's there on ekho">

- **Make one:** tap **Find** on **Chats**, then **New private group** (or **Settings** › **Radio** › **+ New private channel**), with your radio connected. Give it a short name and ekho makes its key and puts it on your radio, beside the channels already there. Your radio holds 8 channels.
- **Add people to it:** ekho then lists the contacts you have a private chat with: tap **Send** and they get the channel in that chat, never over IRC. For someone beside you, tap **Show a code to scan**: it works with the Meshtastic app too. Later, open the channel's info and tap **Add people**. Everyone needs their radio on the same region and preset as yours, and the same first channel. Whoever has the channel's link or code can read it, so hand it only to people you want in. ekho can't take someone out again: make a new channel without them.
- **Asked into one:** a channel someone sends you shows as a card. Tap it, then **Add to my radio**. Nothing goes on your radio until you do. People in it who use ekho then see your name and picture, as in any private channel. A channel's link from the Meshtastic app works the same way, pasted in **Find** too.
- **Leave one:** open its info, tap **Leave**, then **Take it off my radio**. The others aren't told, and people using ekho may see your name in it for up to two months. To come back someone in it has to send it to you again.
- **Give it a picture:** open its info and tap the picture to give a channel with its own key a picture of its own, picked, cut and printed like your profile's. Everyone in the channel who uses ekho sees it, including someone who joins later, and anyone in it can change or remove it; its info says who set it. It goes over Nostr, and over Bluetooth to people you saved who are close by, sealed so only people with the channel's key can open it. Change the channel's key and it starts with no picture again. LoRa can't carry a picture, so stock Meshtastic apps don't show it. Channels anyone can join keep their drawn one.
- **Who's on ekho in it:** its info lists the people there who use ekho, by the name and picture from their profile. Tap one to chat privately over Nostr, without saving them first. They see you the same way once you've set a name or picture; **Show my name and picture here**, in the same place, turns that off for that channel. It can't take back what someone already has. The list says what each person calls themselves, and anyone can use any name. Someone who hasn't opened ekho for two months drops off it.
- **Never on IRC:** private channels are never paired with an IRC channel, even one with the same name: **Settings** › **Radio** shows them as "Private · only on the radio", and the IRC screen never offers them. Disabled channel slots aren't listed.

## By typing

You can also join and leave IRC channels by typing `/join #hiking` and `/part`: see [[IRC commands]].

Anyone can write in a channel or a place: see [[Public chats]] for what ekho hides, and how to mute someone.
