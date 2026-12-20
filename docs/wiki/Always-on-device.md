# Always-on device

IRC keeps nothing for you: a line said while your phone sleeps or loses signal is gone. An always-on device fixes that. A Raspberry Pi, an old laptop or any computer that stays on keeps your IRC connection while your phone's is off, writes everything it hears into its own history, and your phone copies that history from where it stopped. Lines you missed arrive when the phone is back, dated when they were said, and count as unread.

It's one of your own linked devices, like [[Linking a Mac]], so nothing goes through anyone else's server: the link is encrypted end to end, peer to peer.

## Set it up

On the always-on device, with [Bare](https://github.com/holepunchto/bare) installed (`npm i -g bare`):

```
git clone https://github.com/Casaide/ekho
cd ekho
npm install
```

1. On the phone, go to **settings** › **devices** and tap **link a device ›** to get a code.
2. On the always-on device, run `bare keeper.ts <code>`. Add `--name pi` to choose how the phone lists it.
3. That's it. The phone hands it your IRC login. Whichever of the two is connected keeps the nick, and the other goes through it.

After the first time, start it with `bare keeper.ts` and no code; it's still linked. Keep it running with whatever your system uses for services (systemd on a Pi). It keeps its state in `~/.ekho-keeper`, or the folder given with `--data`.

## What changes

- **One connection for your nick.** Whichever device holds it keeps it, and the other sends and receives through it. They never kick each other off: after a restart, each waits a few seconds to hear from the other first. Your phone's IRC settings then say "logged in via pi". Logging out on the phone logs it out too.
- **Nothing missed.** Lines said while your phone slept arrive when it's back, dated when they were said, and count as unread. Each line shows once, even if both devices heard it.
- **The radio stays on the phone.** LoRa still works with no internet at all.
- **If the always-on device is off,** the phone connects to IRC itself, as before.
- **It holds your IRC password,** sent from the phone over the encrypted link. Treat it like any of your devices.

Not yet tried on a Raspberry Pi: if it doesn't start, see [[Troubleshooting]] and say what it printed.
