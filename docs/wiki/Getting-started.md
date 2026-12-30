# Getting started

## Install

- **Android:** the APK from the newest [release](https://github.com/Casaide/ekho/releases). Android 13 or later.
- **Mac:** the zip from the same page; if the newest release has none, take the one before. Apple Silicon Macs only. It isn't from the App Store, so macOS stops it the first time: open it once, then choose **Open Anyway** in System Settings › Privacy & Security. On macOS 14 or older, right-click it and choose **Open**.

Had ekho before? **Restore a backup** on the first page brings everything back from a [[Backup]].

## Set it up

![Each step of the first run](https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/onboarding.png)

The first time you open ekho, tap **Get started**. **Nothing public is joined unless you pick it**, you can skip any of it, and everything can change later in **Settings**.

1. **Your card:** your name, and a photo if you like. The landscape on it is drawn for you alone. People you save see your card, and people in your private channels (you can turn that off for each); public chats see your nick or radio name.
2. **Find people near you:** type your town, and the map opens on its public chat. Or tap **Someone beside you** if a friend is next to you: check the three words match and you're in each other's contacts.

That's all it takes, with only a phone. **Internet** (private messages over Nostr, through four public relays that pass messages on but can't read them; they see your internet address, and ekho connects to them only once setup is done) and **Bluetooth** (your contacts' phones close by) are on from the start.

Have a radio, or use IRC? Tap **Ways to reach people**, there or later in **Settings**:

- **Radio:** disconnect it from the Meshtastic app first, since it pairs with one phone at a time, then tap **Connect**. If ekho finds several, tap yours in the list; it stays with that one until you tap **Use another radio**. Any Meshtastic radio with Bluetooth works, such as a Seeed T1000-E. The first time, your phone asks for the radio's PIN. **Show radio channel messages** shows or hides your radio's channels, where everyone in range talks, strangers included; it starts hidden. Direct messages to you always arrive. A new radio can't send until you choose your country: tap **Set up**.
- **IRC:** enter a server (host, port and whether it uses TLS), a nick and a password. No server is filled in for you. Tap **Register** the first time if the server wants registered nicks, or **Log in**. Then pick channels to join, if any; none is joined for you, and if the server puts everyone in a channel, ekho leaves it unless you join it.

Already use ekho on another device? Tap **Link to my other device** on the first page and type the code from that device's settings, devices, link a device.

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
