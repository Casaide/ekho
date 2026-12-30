# Linking a Mac

The Mac mirrors your phone: same conversations, channels and people, and what you send from the Mac goes out through the phone, by whichever path the phone would use: the radio, Nostr, IRC, Bluetooth or a place.

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/desktop.png" width="600" alt="ekho on the Mac">

1. On the phone, go to **Settings** › **Devices** and tap **Link a device ›**. It shows a ten-character code, which works for 10 minutes and for one device. The other device gets your chats, the newest 500 messages of each, so type it only on your own.
2. On the Mac, type the code. On a Mac that's new to ekho, tap **Link this one to it ›** on the welcome screen, and the rest of setup is skipped. On one that's set up already, it's under **Settings** › **Devices** › **Or link this device to your phone**.

The Mac then shows "via your phone" with what the phone can send on, and your contacts' and channels' pictures, the photos and voice notes in your chats and your own profile as the phone has them. The link is encrypted end to end, phone to Mac, with no server in between; it uses Holepunch's peer-to-peer stack.

**Anything you do on the Mac happens on the phone too:** saving, renaming or deleting someone, muting someone in a public chat, following a place or ntfy topic, joining a channel. Reading a chat on one reads it on the other, so neither keeps notifying. A chat open on the Mac is read while ekho is the window in front. Lines hidden as spam show as "N hidden" on both.

**The usual shortcuts work** wherever you type: Cmd+C, Cmd+X and Cmd+V to copy, cut and paste, and Cmd+A to select all. Cmd+Q quits ekho.

- **Unlink** on the Mac, or **Forget** the Mac on the phone, to undo it. The Mac goes back to its own paths straight away, no restart needed. A device you forget gets nothing new, but keeps the messages it already has.
- The Mac gets what's new while both are on and online. After a while apart it catches up as soon as they meet: the newest 500 messages of each chat, and what you wrote on the Mac meanwhile goes out then.
- Update both together: a phone on a newer ekho asks the Mac to update. Once the Mac has a newer ekho, going back to an older one means linking it again.

## The radio on the Mac

A Mac on its own can hold the radio too. Plug the radio in over USB and tap **Connect radio**: ekho uses USB when the radio is plugged in, and Bluetooth when it isn't. With several radios it stays with the one you picked, even with another plugged in; **Use another radio** changes it. Your radio pairs with one device at a time, so disconnect it from the phone first.
