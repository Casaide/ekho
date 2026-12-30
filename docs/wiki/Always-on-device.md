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

1. On the phone, go to **Settings** › **Devices** and tap **Link an always-on device ›** to get a code.
2. On the always-on device, run `bare keeper.ts <code>`. Add `--name pi` to choose how the phone lists it.
3. That's it. The phone hands it your IRC login, and no message from your other chats. Whichever of the two is connected keeps the nick, and the other goes through it.

After the first time, start it with `bare keeper.ts` and no code; it's still linked. Keep it running with whatever your system uses for services, set to start it again whenever it stops: after a power cut it may stop once on purpose, to start on fresh history. On a Pi, a systemd unit like this, enabled with `systemctl enable --now ekho-keeper`:

```
[Unit]
Description=ekho always-on device
Wants=network-online.target
After=network-online.target

[Service]
User=pi
WorkingDirectory=/home/pi/ekho
ExecStart=/usr/bin/env bare keeper.ts --name pi
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

It keeps its state in `~/.ekho-keeper`, or the folder given with `--data`.

## Update it

In the `ekho` folder, then start it again (`sudo systemctl restart ekho-keeper` with the unit above):

```
git pull
rm -r node_modules package-lock.json
npm install
```

It stays linked: what it keeps is in its own folder, not this one.

## Notifications when ekho is closed

Android sometimes closes ekho to save memory, and then nothing on the phone is listening. The always-on device can wake it: when a message comes for you, it sends a wake-up through a push app on your phone, and you get the notification even with ekho closed.

1. Install a push app: [ntfy](https://ntfy.sh) or Sunup both work as they are. Any [UnifiedPush app](https://unifiedpush.org/users/distributors/) does. Open it once, so Android lets it run. Some phones, such as those with /e/OS, have one built in, and ekho uses it if it’s the only one.
2. On the phone, go to **Settings** › **Devices**. Under **Notifications when ekho is closed**, tap **Turn on**. ekho uses your push app, or asks which one if you have several. If your push app doesn’t answer, install another and pick it there. If it says it couldn’t set them up, tap **Try again**, or **Turn off**. Messages still come while ekho is open.
3. It says **On** once it works. If your push app says no, or its server has no https address, ekho says so and what to change.

The wake-up is encrypted to your phone: the push app and its server see only that something came, not who wrote or what. Direct messages and lines naming you wake you; busy channels don't, unless you set one to **All messages** in its info. Such a channel wakes you at most once a minute, saying how many came, and at once when someone names you. The always-on device needs updating to at least the same ekho as your phone for that, and for **Nothing**. Radio messages aren't covered yet: they wait on your radio until ekho opens.

Some phones (Xiaomi, Huawei and a few others) block apps you swipe away from receiving anything. If notifications stop after that, open ekho once.

## Photos between two phones on mobile data

Two phones both on mobile data often can't connect to each other. If you agreed to connect directly with someone (see [[People]]), your always-on device then passes the connection on, so photos, files and voice notes still go, at full size. It works by itself, and only one of you needs such a device.

- **It can't open what it passes on**, and keeps none of it.
- **Those you connect to directly can see its internet address**, which may be your home's. To keep it from that, start it with `--no-relay`.
- It carries only your own phone's connections. Update it to at least the same ekho as your phone.
- Connecting this way takes up to half a minute.

## Sharing one with someone

Two people can share one always-on device: each runs their own keeper, with its own folder and name, and links it with their own phone's code:

```
bare keeper.ts --name alex --data ~/.ekho-keeper-alex <code>
bare keeper.ts --name sam --data ~/.ekho-keeper-sam <code>
```

Contacts someone connects to directly can see the device's internet address, so if it's in your home and that someone isn't you, start theirs with `--no-relay`.

They never share history or logins. Whoever runs the device can read what it keeps for both, so share one only with someone you trust. That's your IRC, direct messages there included. Your chats over Nostr, Bluetooth or the radio aren't sent to it. With notifications on, it's also told your radio's name, your contacts' IRC nicks, the IRC nicks you muted and which channels you want more or less from, to know what should wake you.

## What changes

- **One connection for your nick.** Whichever device holds it keeps it, and the other sends and receives through it. They never kick each other off: after a restart, each waits a few seconds to hear from the other first. Your phone's IRC settings then say "logged in via pi", and whois and who's online come through it too. Logging out on the phone logs it out too.
- **Nothing missed.** Lines said while your phone slept arrive when it's back, dated when they were said, and count as unread. Each line shows once, even if both devices heard it.
- **The radio stays on the phone.** It still works with no internet at all.
- **If the always-on device is off,** the phone connects to IRC itself, as before.
- **It holds your IRC password,** sent from the phone over the encrypted link and sealed so only it can read it. If you lose it or stop trusting it, **Forget** it under **Settings** › **Devices**, then change your IRC password: forgetting it stops anything new reaching it, and its wake-ups reaching your phone, but can't take back what it has.

If it doesn't start, see [[Troubleshooting]] and say what it printed.
