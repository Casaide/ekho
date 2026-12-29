# Getting started

## Install

- **Android:** the APK from the newest [release](https://github.com/Casaide/ekho/releases). Android 13 or later.
- **Mac:** the zip from the same page; if the newest release has none, take the one before. Apple Silicon Macs only. It isn't from the App Store, so macOS stops it the first time: open it once, then choose **Open Anyway** in System Settings › Privacy & Security. On macOS 14 or older, right-click it and choose **Open**.

Had ekho before? **Restore it** on the first page brings everything back from a [[Backup]].

## Set it up

These pictures are from a computer with no Bluetooth. A phone lists it too, and ends with adding a friend.

![Each step of the first run](https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/onboarding.png)

The first time you open ekho, it asks a few quick things. **Nothing public is joined unless you pick it**, you can skip any step (or all of it with **Skip setup**), and you can change everything later in **Settings**.

1. **How should ekho look?** Pick **Calm**, like other messengers, or **Signal**, like a terminal, and a colour: green, blue, purple or pink. Calm in blue is picked already. It changes as you tap.
2. **Ways to reach people:** **Internet** (private messages over Nostr, through four well-known public relays that pass messages on but can't read them; they see your internet address, and ekho connects to them only once setup is done) and **Bluetooth** (your contacts' phones close by, no radio or internet) are on. Turn internet off and messages sent to you that way wait until it's back on. If your phone's Bluetooth is off, or ekho isn't allowed to use it, it says so here. Under **If you have them**:
   - **Radio:** tap **Set up**. Disconnect it from the Meshtastic app first, since it pairs with one phone at a time, then tap **Connect radio**. If ekho finds several, tap yours in the list; it stays with that one until you tap **Use another radio**. Any Meshtastic radio with Bluetooth works, such as a Seeed T1000-E. The first time, your phone asks for the radio's PIN. **Show radio channel messages** shows or hides your radio's channels, where everyone in range talks, strangers included; it starts hidden. Direct messages to you always arrive.
   - **IRC:** tap **Set up**, then enter a server (host, port and whether it uses TLS), a nick and a password. No server is filled in for you. Tap **Register** the first time if the server wants registered nicks, or **Log in**. Then pick channels to join, if any; none is joined for you, and if the server puts everyone in a channel, ekho leaves it unless you join it.
3. **You:** a picture and your name. If your radio or IRC has a name for you already, it's filled in to change or keep. People you save see them, and people in your private channels (you can turn that off for each); public chats see your nick or radio name.
4. **Add a friend:** if they're next to you, both tap **Add someone** and check the three words match. Allow nearby devices and notifications when asked.

Already use ekho on another device? Tap **Link this one to it** on the welcome screen and type the code from that device's settings, devices, link a device.

With no chats yet, the chats page offers **Add someone in person** in the middle.

Your password stays on the device and is never logged. If the radio doesn't connect, see [[Troubleshooting]].

## Keep it running

On Android, ekho keeps a small notification while it runs in the background, so messages still arrive and notify you. See [[Messaging]] for what notifies.

- The first time, ekho asks to run without battery restrictions. Allow it: otherwise Android, and some phone makers' battery savers, stop ekho after a while. You can change it later in Settings, Apps, ekho, Battery (choose Unrestricted).
- Back from chats and home both leave ekho running. Swiping it away from recent apps closes it.
- Don't swipe ekho away from recent apps if you want all your messages at once: closed, it hears radio, IRC and Bluetooth messages only once you open it again. Nostr direct messages still say so (below).
- If ekho stops anyway (swiped away, the phone restarted, or after an update), a notification says so: "ekho isn't running. Tap to get your messages.", or with Nostr on, "ekho is closed. You'll still hear of direct messages over the internet. Open it for the rest." Tap it to open ekho. Nostr, ntfy and Bluetooth messages sent meanwhile arrive then; IRC ones only with an always-on device.
- With Nostr on, ekho still tells you of new direct messages over the internet while it's closed, even after a swipe, a restart or an update: a notification says who wrote and what, for your saved contacts. Someone you let in without saving, such as a person in a private channel with you, shows quietly as "Someone new wrote to you", without their words. Nothing shows for anyone else. Your Do Not Disturb choices hold for them too ([[People]]). A second quiet notification, "Listening for messages", is there because Android asks for it; you can hide it in its settings.
- If Android keeps stopping ekho, it says so when you open it, with a button to let it run without battery limits. Some phones (Xiaomi, Huawei, Samsung and others) have their own app killer as well; [dontkillmyapp.com](https://dontkillmyapp.com/) shows what to change on each.
- While the phone sleeps, ekho wakes it for a moment every ten minutes or so, to check its Nostr and ntfy connections are still up, so a message usually waits no longer than that.
