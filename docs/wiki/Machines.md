# Machines

A server, a script or a device at home can message you in ekho, and you can answer it. It's a contact like any other: its messages are encrypted so only your phone can read them, and signed, so you know which machine wrote.

You need an Android phone, an [ntfy](https://ntfy.sh) server the machine and the phone both reach, and a push app on the phone. ekho suggests no server: use your own, or one you trust. It passes messages on and sees that something was sent, not what.

## Add one

1. **On the phone**, install a push app if you have none ([ntfy](https://ntfy.sh) works, set to your server; so does any [UnifiedPush app](https://unifiedpush.org/users/distributors/)).
2. **On the machine**, install the `anypath` command ([how](https://github.com/Drache93/anypath/tree/main/cli)) and run `anypath link`. When it asks where messages should go through, type your ntfy server's address (`https://…`): ekho doesn't take machines over Nostr relays yet. Then it shows a link.
3. **Get that link to the phone** and tap it, or copy it and paste it in **settings** › **machines**. ekho shows the machine's name, its server and its key. Check the key is the one on the machine's screen, then **add**.
4. **On the machine**, it now shows your phone's key and asks if it's yours. Compare it with the one ekho shows, and say yes.

Nothing is added by opening a link: ekho always asks first.

## What it can do

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-machine.png" width="230" align="right" alt="A home server asks whether to restart, and is answered">

- `anypath send "backup finished"` sends you a message.
- `anypath ask "restart the server?"` sends it and waits for your answer.
- `anypath read` prints what you wrote to it since last time.
- `anypath listen` runs the commands you listed for it when you write their exact words, and answers with what they said. It runs nothing else, whatever you write.

Its messages notify you even when ekho is closed. If you use Do Not Disturb with ekho's exceptions, a machine's messages come through as those of someone added in person do.

<br clear="right">

## Give it a picture

Tap the machine's name in its conversation, then **add picture**. Pick one and drag the square over the part you want. It shows in your chats, in its notifications, and on a linked Mac. Only you see it: it isn't sent to the machine or anyone else.

**Change picture** and **remove** are in the same place, on your phone. If a linked Mac doesn't show the picture, update ekho there and pick it again.

## When it doesn't arrive

Open the machine's conversation and tap its name. Its details say how it stands:

| It says                               | What to do                                                                                                                     |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| **can message you**                   | Nothing. If messages still don't come, check the machine reaches its ntfy server.                                              |
| **was told how to reach this phone**  | On the machine, say yes when it asks about your phone's key. If it stays like this, run `anypath link` on it and add it again. |
| **telling … how to reach this phone** | Wait until the phone is online and the ntfy server answers.                                                                    |
| **install a push app**                | Install one and open it once.                                                                                                  |
| which push app to use                 | Pick one; you have several.                                                                                                    |
| your push app refused                 | Open the push app and check it's connected, then try again.                                                                    |

**Remove** the machine from your contacts to stop it: its address on your phone ends at once.

A linked Mac shows machines' conversations and can write in them, through the phone.
