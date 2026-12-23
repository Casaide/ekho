# Machines

A server, a script or a device at home can message you in ekho, and you can answer it. It's a contact like any other: its messages are encrypted so only your phone can read them, and signed, so you know which machine wrote.

Its messages travel one of two ways, which you choose on the machine:

- **Nostr relays.** The quickest to set up: nothing to install on the phone. Use your own relay, or public ones.
- **An [ntfy](https://ntfy.sh) server**, your own or one you trust. It needs an Android phone with a push app.

Whichever it is passes messages on and sees that something was sent, not what. ekho suggests none. Each machine has its own way, so you can have some on one and some on the other.

## Add one

1. **On the machine**, install the `anypath` command ([how](https://github.com/Drache93/anypath/tree/main/cli)) and run `anypath link`. It asks for a relay (`wss://…`, up to five) or an ntfy server, and shows a link and its code.
2. **On the phone**, scan the code with your camera, tap the link, or paste it in **settings** › **machines**. ekho shows the machine's name, what it goes through and its key. Check the key is the one on the machine's screen, then **add**.
3. **On the machine**, it now shows your phone's key and asks if it's yours. Compare it with the one ekho shows, and say yes.

Nothing is added by opening a link: ekho always asks first.

For one on ntfy, the phone needs a push app too ([ntfy](https://ntfy.sh) works, set to your server; so does any [UnifiedPush app](https://unifiedpush.org/users/distributors/)). ekho says so when there's none.

A machine's relays are used for that machine alone, unless you also have them in **settings** › **nostr**. Your messages to people never go there, nor its messages anywhere else.

## What it can do

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-machine.png" width="230" align="right" alt="A home server asks whether to restart, with yes and no as buttons">

- `anypath send "backup finished"` sends you a message.
- `anypath ask "restart the server?" -c yes -c no` asks, and ekho shows **yes** and **no** as buttons: tap one, or type it. They go once you've answered, or once the machine says it's too late. Without `-c`, whatever you write is the answer.
- `anypath read` prints what you wrote to it since last time.
- `anypath listen` runs the commands you listed for it when you write their exact words, and answers with what they said. It runs nothing else, whatever you write.

One machine can send for several things. `anypath send --from "build status" "all tests pass"` says which, and ekho shows it over the message. `ask` takes `--from` too.

Its messages notify you even when ekho is closed (on Android). A relay that makes you sign in is the exception: what comes through one waits until you open ekho. If you use Do Not Disturb with ekho's exceptions, a machine's messages come through as those of someone added in person do.

<br clear="right">

## Rename it

A machine starts with the name in its link. To change it, tap its name in its conversation, then **rename**, type the new one and press **done**. It goes by that name everywhere in ekho, and keeps it if you add the machine again. The machine isn't told.

## Give it a picture

Tap the machine's name in its conversation, then **add picture**. Pick one, drag the square over the part you want, and tap a colour for it if you like. It shows in your chats, in its notifications, and on a linked Mac. Only you see it: it isn't sent to the machine or anyone else.

**Change picture** and **remove** are in the same place, on your phone. If a linked Mac doesn't show the picture, update ekho there and pick it again.

## When it doesn't arrive

Open the machine's conversation and tap its name. Its details say how it stands:

| It says                        | What to do                                                                                                                     |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| **can message you**            | Nothing. If messages still don't come, check the machine reaches its relay or ntfy server.                                     |
| **was told how to reach you**  | On the machine, say yes when it asks about your phone's key. If it stays like this, run `anypath link` on it and add it again. |
| **telling … how to reach you** | Wait until the phone is online and the relay or ntfy server answers.                                                           |
| **its relay isn't connected**  | Check the phone reaches it: one at home may need your VPN on. What you write waits, and goes by itself.                        |
| **nostr is off**               | Turn it on with the button there.                                                                                              |
| **install a push app**         | Install one and open it once.                                                                                                  |
| which push app to use          | Pick one; you have several.                                                                                                    |
| your push app refused          | Open the push app and check it's connected, then try again.                                                                    |

**Remove** the machine from your contacts to stop it: what it sends is dropped, and its address on your phone or its relays are let go.

A linked Mac shows machines' conversations and can write in them, through the phone.
