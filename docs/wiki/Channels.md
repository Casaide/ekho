# Channels

Your channels are among your chats. To find one, tap the search on **chats**: before you type it shows the rooms you're in; type to find any of the server's channels, those you're in first, and tap one to open it (joining it if you weren't in it).

- **Nothing is joined for you.** You pick the server's channels to join, in setup, in **settings** › **irc**, or by opening one from search. Some servers put everyone in a channel on connecting: ekho leaves it at once unless you joined it yourself.
- **Your radio's channels** each have a chat of their own, everyone in range included. They're hidden until you switch on **show radio channel messages** in **settings** › **radio**; under it, tap a channel to hide or show just that one. Direct messages always arrive. Showing or hiding one never changes which IRC channel it's paired with.
- **Radio channels:** a channel paired with one of your radio's channels shows "radio channel 2 and irc", and its messages go over LoRa when radios are around. One with no radio channel is IRC only.
- **Private radio channels** (ones with their own key) are never paired with an IRC channel, even one with the same name: **settings** › **radio** shows them as "private · only on the radio", and the IRC screen never offers them. Disabled channel slots aren't listed.
- **A picture for a private channel:** open its info and tap **add picture** to give a channel with its own key a picture of its own, picked and cut like your profile's. Everyone in the channel who uses ekho sees it, including someone who joins later, and anyone in it can change or remove it; its info says who set it. It goes over Nostr, and over Bluetooth to people you saved who are close by, sealed so only people with the channel's key can open it. Change the channel's key and it starts with no picture again. LoRa can't carry a picture, so stock Meshtastic apps don't show it. Channels anyone can join keep their drawn one.
- **Who's on ekho in a private channel:** its info lists the people there who use ekho, by the name and picture from their profile. Tap one to chat privately over Nostr, without saving them first. They see you the same way once you've set a name or picture; **show my name and picture here**, in the same place, turns that off for that channel. It can't take back what someone already has. The list says what each person calls themselves, not who they are: only the **✓** from meeting in person says that. Someone who hasn't opened ekho for two months drops off it.
- **Who's here:** each channel shows how many people are in it now. Open its info for the list, and tap someone to message them.
- **Notifications:** open its info and choose under **notify me about**: **all messages**, **only my name** or **nothing**. Each chat starts at **only my name**, meaning your nick or your radio's name, so a busy channel doesn't buzz all day; for a small group of friends, pick **all messages**. An ntfy topic starts at **all messages**. Someone you muted never notifies you, nor do lines hidden as spam while ekho is running. With ekho closed, only IRC channels can notify you, and only with an [[Always-on device]].
- **Rename:** open its info and tap **edit** to give it a name of your own.

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-room.png" width="280" alt="A private channel's details, with its picture and who's there on ekho">

You can also join and leave by typing `/join #sofia` and `/part`: see [[IRC commands]].

Anyone can write in a channel or a place: see [[Public chats]] for what ekho hides, and how to mute someone.
