# Troubleshooting

**The radio won't connect.**
Make sure the Meshtastic app isn't connected to it: the radio pairs with one phone at a time, and stops advertising while paired. Close the Meshtastic app, or turn Bluetooth off and on, and ekho tries again.

**It's slow getting the radio's list of radios.**
A radio that has heard many others sends them one by one, and ekho shows the count as they come. It can take a few minutes the first time; keep the radio close. If it stops, ekho asks again, then starts over by itself. Still stuck: turn the radio off and on.

**It says connected, but I walked away from the radio.**
Android reports the loss some seconds later, up to about 20. Then the radio shows as gone, and messages go over IRC.

**I see each IRC line twice.**
The bridge's own radio (named `irc`) repeats IRC lines onto the mesh. While you're on IRC, ekho skips those copies. If you still see doubles from one person, join their node and nick into one person: see [[People]].

**My direct message failed straight away.**
Their node isn't known to your radio, and they have no IRC nick to fall back on. Add their nick to their contact, or wait until your radio hears them.

**Translation says failed.**
The model download needs the internet once. Tap **translate** in **settings** again to retry; it shows the error.

**The devices screen says my always-on device's saved messages no longer match.**
It lost the end of what it saved (a power cut on a Pi's SD card, or a backup put back) and wrote on, so the two copies differ and neither can be read any more. Your phone takes IRC back itself, and the always-on device stops and says so. On the phone, forget it in **settings** › **devices**, tap **link a device ›**, and run `bare keeper.ts <code>` on it again. What it heard after it lost its data didn't reach the phone.

**Something else went wrong?**
[Open an issue](https://github.com/Casaide/ekho/issues) saying what you did and what happened.
