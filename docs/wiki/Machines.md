# Machines

A server, a script or a device at home can message you in ekho, and you can answer it. It's a contact like any other: its messages are encrypted so only your phone can read them, and signed, so you know which machine wrote.

Its messages travel one of two ways, which you choose on the machine:

- **Nostr relays.** The quickest to set up: nothing to install on the phone. Use your own relay, or public ones.
- **An [ntfy](https://ntfy.sh) server**, your own or one you trust. It needs an Android phone with a push app.

Whichever it is passes messages on and sees that something was sent, not what. ekho suggests none. Each machine has its own way, so you can have some on one and some on the other.

## Add one

1. **On the machine**, install the `anypath` command ([how](https://github.com/Drache93/anypath/tree/main/cli)) and run `anypath link`. It asks for a relay (`wss://…`, up to five) or an ntfy server, and shows a link and its code.
2. **On the phone**, scan the code with your camera, tap the link, or paste it in **Settings** › **Machines**. ekho shows the machine's name, what it goes through and its key. Check the key is the one on the machine's screen, then **Add**.
3. **On the machine**, it now shows your phone's key and asks if it's yours. Compare it with the one ekho shows, and say yes.

Nothing is added by opening a link: ekho always asks first.

For one on ntfy, the phone needs a push app too ([ntfy](https://ntfy.sh) works, set to your server; so does any [UnifiedPush app](https://unifiedpush.org/users/distributors/)). ekho says so when there's none.

A machine's relays are used for that machine alone, unless you also have them in **Settings** › **Nostr**. Your messages to people never go there, nor its messages anywhere else.

## What it can do

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-machine.png" width="230" align="right" alt="A home server asks whether to restart, with yes and no as buttons">

- `anypath send "backup finished"` sends you a message.
- `anypath ask "restart the server?" -c yes -c no` asks, and ekho shows **yes** and **no** as buttons: tap one, or type it. They go once you've answered, or once the machine says it's too late. Without `-c`, whatever you write is the answer.
- `anypath read` prints what you wrote to it since last time.
- `anypath listen` runs the commands you listed for it when you write their exact words, and answers with what they said. It runs nothing else, whatever you write.

One machine can send for several things. `anypath send --from "build status" "all tests pass"` says which, and ekho shows it beside the message's time. `ask` takes `--from` too.

A machine on Nostr relays can also send you pictures, such as a screenshot, once you turn them on: tap its name, then **Pictures**, and pick the relay for them. It's off for every machine until then. They go through that relay and no other; it can be one of yours that the machine isn't on, as long as the machine can reach it. `anypath picture screenshot.png` sends one, in parts sealed for your phone alone. The relay can't open them, but it decides how long it keeps them, so one of your own is best. A picture shows in the machine's chat once ekho is open; tap it to keep it.

Its messages notify you even when ekho is closed (on Android). A relay that makes you sign in is the exception: what comes through one waits until you open ekho. If you use Do Not Disturb with ekho's exceptions, a machine's messages come through as those of someone added in person do.

<br clear="right">

## Hear from Claude

If you use [Claude](https://claude.ai), [a plugin](https://github.com/Drache93/anypath/tree/main/claude) messages you when it needs you: to allow something, or to answer a question. It works in Claude Code and in Claude's projects, over Nostr relays.

1. **On your computer**, get the plugin and make its link ([how](https://github.com/Drache93/anypath/tree/main/claude#set-it-up)).
2. **On the phone**, scan its code, or paste the link in **Settings** › **Machines**. Check the key is the one on your computer, then **Add**.
3. **On your computer**, finish with your phone's key, and install the plugin in Claude.

A message comes once a chat has waited a minute, and says which chat and what for. Answer in Claude, not in ekho: what you write to it here doesn't reach the chat. Once you have, the message gets a ✅.

## Rename it

A machine starts with the name in its link. To change it, tap its name in its conversation, then **Edit**, type the new one and press **Done**. It goes by that name everywhere in ekho, and keeps it if you add the machine again. The machine isn't told.

## Give it a picture

Tap the machine's name in its conversation, then the picture on its card, which has a pencil on it. Pick one, drag the square over the part you want, tap a print if you like, then **Use this**: it's saved. It shows in your chats, in its notifications, and on a linked Mac. Only you see it: it isn't sent to the machine or anyone else.

To change it, tap it again. **Edit** has **Remove picture**. Both are on your phone. If a linked Mac doesn't show the picture, update ekho there and pick it again.

## Control a room

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-controls.png" width="230" align="right" alt="A room's controls: a puzzle being played, with buttons to show hints, solve or reset it, and a computer with a restart beside what can be restarted, its temperature, memory and disk">

Machines that work together, such as the puzzles in an escape room, can be controlled from ekho when they run as [subsystems](https://github.com/subsystemio/runtime) under a [Master Control](https://github.com/subsystemio/master-control). The room is one contact. ekho draws its buttons from what each machine says it can do.

1. **On the computer running Master Control**, run `mcp device`. It prints a key.
2. **On the phone**, paste it in **Settings** › **Machines**, check it's the same key, and give the room a name.
3. **On Master Control's console**, approve your phone. ekho shows the code it goes by there.

The room opens on its controls. Each machine shows what you can do, then how it is now. If one says something in it is wrong, that's named in red, and under the room's name in your chats too. A computer can show its temperature, memory and disk, and since when each thing runs: tap one with a **›** for more about it. Something that matters, such as resetting a puzzle while it's being played, asks first. If no answer comes, ekho says it may have run, and never tries again by itself.

Tap **Log** for what happened and what you ran, with a line across it where things start afresh, such as after a reset. What happens while ekho is closed isn't there, unless your Master Control keeps a record of it.

For everything a machine reported, tap **Everything it reported ›** under its controls: each thing it said, with the start of what it sent along, and each command, newest first. That isn't saved on your phone. Restart ekho and it's there again only if your Master Control keeps a record.

ekho connects to the room directly over the internet, while ekho is open, so Master Control sees your internet address. **Remove this room**, in its details, ends that. The details are also where you give the room a picture, which only you see. A linked Mac shows the log, not the controls, and no longer has the room once unlinked.

<br clear="right">

## When it doesn't arrive

Open the machine's conversation and tap its name. Its details say how it stands:

| It says                        | What to do                                                                                                                     |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| **can message you**            | Nothing. If messages still don't come, check the machine reaches its relay or ntfy server.                                     |
| **hasn't written yet**         | On the machine, say yes when it asks about your phone's key. If it stays like this, run `anypath link` on it and add it again. |
| **Telling … how to reach you** | Wait until the phone is online and the relay or ntfy server answers.                                                           |
| **Its relay isn't connected**  | Check the phone reaches it: one at home may need your VPN on. What you write waits, and goes by itself.                        |
| **Nostr is off**               | Turn it on with the button there.                                                                                              |
| **install a push app**         | Install one and open it once.                                                                                                  |
| which push app to use          | Pick one; you have several.                                                                                                    |
| your push app refused          | Open the push app and check it's connected, then try again.                                                                    |

**Remove** the machine from your contacts to stop it: what it sends is dropped, and its address on your phone or its relays are let go.

A linked Mac shows machines' conversations and can write in them, through the phone.
