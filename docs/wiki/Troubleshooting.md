# Troubleshooting

**The radio won't connect.**
Make sure the Meshtastic app isn't connected to it: the radio pairs with one phone at a time, and stops advertising while paired. Close the Meshtastic app, or turn Bluetooth off and on, and ekho tries again.

**I have several radios. Which one does ekho use?**
One at a time: the one named at the top of **Settings** › **Radio**. It never moves to another by itself, even when yours is off or far away. To change, tap **Use another radio** there and pick from the list. The four letters and numbers at the end of each name are the last four of its node ID, as in the Meshtastic app. One missing from the list is off, or still connected to another app or phone.

**It's connected, but hears no radios.**
Radios hear only those set the same way. Open **Settings** › **Radio** › **Country** and pick yours: ekho shows what your radio needs changed, if anything. If your first channel is a private one, others can't see your radio's name, nor you theirs; this moves it down the list, with its chat, and puts the public one first. Still nobody: there may be none in reach. Try by a window or up high.

**My radio hasn't come back after a change.**
It restarts, which takes about 20 seconds. Keep it close. After two minutes, turn it off and on, and connect it again.

**It's slow getting the radio's list of radios.**
A radio that has heard many others sends them one by one, and ekho shows the count as they come. It can take a few minutes the first time; keep the radio close. If it stops, ekho asks again, then starts over by itself. Still stuck: turn the radio off and on.

**It says connected, but I walked away from the radio.**
Android reports the loss some seconds later, up to about 20. Then the radio shows as gone, and messages go over IRC.

**I see each IRC line twice.**
The gateway's own radio (named `irc`) repeats IRC lines onto the mesh. While you're on IRC, ekho skips those copies. If you still see doubles from one person, join their node and nick into one person: see [[People]].

**My message says Waiting.**
No private way reaches them yet: you may be offline, or your radio hasn't heard theirs. It goes by itself once one does. If they have an IRC nick, tap the message to send it that way instead, where others can read it.

**Translation says failed.**
The model download needs the internet once. Tap **Translate** in **Settings** › **Messages** again to retry; it shows the error.

**The devices screen says my always-on device's history broke.**
It lost the end of what it saved (a power cut on a Pi's SD card, say) and wrote on, so the two copies differ. It normally mends this itself within a minute: it starts new history, tells your phone, and starts again, while your phone keeps IRC. If the message stays, forget it in **Settings** › **Devices**, tap **Link an always-on device ›**, and run `bare keeper.ts <code>` on it again. What it heard after it lost its data stays on it.

**Something else went wrong?**
[Open an issue](https://github.com/Casaide/ekho/issues) saying what you did, what happened, and the version, in **Settings** beside **About**. For a connection problem, the connection log helps: open **About**, tap the version seven times and it shows just above. Read it before you share it, as it can name your server and nick.
