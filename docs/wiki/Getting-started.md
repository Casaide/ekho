# Getting started

## Install

- **Android:** the APK from the [latest release](https://github.com/Casaide/ekho/releases/latest). Android 13 or later.
- **Mac:** the zip from the same release. Apple Silicon Macs only. It's signed ad hoc, so macOS asks once before opening it.

## Set it up

![Each step of the first run](https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/onboarding.png)

The first time you open ekho, it walks you through each choice. **Nothing public is joined unless you pick it**, and you can change all of it later in **settings**.

1. **Paths:** turn on the radio, IRC, or both. With both on, messages go over the radio while other radios are heard, and over IRC when none are. **Bluetooth** reaches your contacts' phones close by, with no radio or internet; with it on, the first run ends by offering to add a friend in person (see [[Bluetooth]]). Sound is coming later; Nostr relays, ntfy topics and places are added in settings afterwards.
2. **Radio:** disconnect it from the Meshtastic app first, since it pairs with one phone at a time, then tap **connect t1000-e**. Allow Bluetooth when asked.
   - **mesh** shows or hides your radio's channels, where everyone in range talks, strangers included. It starts hidden. Direct messages to you always arrive.
3. **IRC:** enter a server (host, port and whether it uses TLS), a nick and a password. No server is filled in for you. Tap **register** the first time if the server wants registered nicks, or **log in**. ekho logs in with SASL from then on.
4. **Channels:** the server's channels, to join with a tap. None is joined for you. If the server puts everyone in a channel on connecting, ekho leaves it unless you join it here. You can message people directly without joining any.
5. **Ready:** what ekho will use. Tap **start messaging**, and allow notifications when asked.

Your password stays on the device and is never logged. If the radio doesn't connect, see [[Troubleshooting]].

## Keep it running

On Android, ekho keeps a small notification while it runs in the background, so messages still arrive and notify you. See [[Messaging]] for what notifies.

- The first time, ekho asks to run without battery restrictions. Allow it: otherwise Android, and some phone makers' battery savers, stop ekho after a while. You can change it later in Settings, Apps, ekho, Battery (choose Unrestricted).
- Back from chats and home both leave ekho running. Swiping it away from recent apps closes it.
- If ekho stops anyway (swiped away, the phone restarted, or after an update), a notification says so. Tap it to start listening again.
