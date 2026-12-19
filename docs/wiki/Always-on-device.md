# Always-on device

IRC keeps nothing for you: a line said while your phone sleeps or loses signal is gone. An always-on device fixes that. A Raspberry Pi, an old laptop or any computer that stays on holds your IRC connection all the time, and your phone reads everything it saw from where it stopped. Lines you missed arrive when the phone is back, dated when they were said, and count as unread.

It's one of your own linked devices, like [[Linking a Mac]], so nothing goes through anyone else's server: the link is encrypted end to end, peer to peer.

## Set it up

On the always-on device, with [Bare](https://github.com/holepunchto/bare) installed (`npm i -g bare`):

```
git clone https://github.com/Casaide/ekho
cd ekho
npm install
```

1. On the phone, in the **radio** tab, tap **link a device ›** to get a code.
2. On the always-on device, run `bare keeper.ts <code>`. Add `--name pi` to choose how the phone lists it.
3. That's it. The phone hands it your IRC login, closes its own connection, and goes through the always-on device from then on.

After the first time, start it with `bare keeper.ts` and no code; it's still linked. Keep it running with whatever your system uses for services (systemd on a Pi). It keeps its state in `~/.ekho-keeper`, or the folder given with `--data`.

## What changes

- **Your phone doesn't hold IRC any more.** The always-on device does. The nick has one connection, on it, and the phone sends and receives through it. Logging out on the phone logs it out too.
- **The radio stays on the phone.** LoRa still works with no internet at all.
- **If the always-on device is off,** IRC is off too, until it's back. To go back to IRC on the phone alone, **forget** the device on the phone.
- **It holds your IRC password,** sent from the phone over the encrypted link. Treat it like any of your devices.

Not yet tried on a Raspberry Pi: if it doesn't start, see [[Troubleshooting]] and say what it printed.
