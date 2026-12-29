# Notes

A place to write to yourself: the wifi at the hut, a part number, something to ask someone. It works like a chat with nobody else in it.

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-notes.png" width="230" alt="Notes: three notes in bubbles, the newest at the end, and a box to write another"> <img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-notes-info.png" width="230" alt="Where notes are kept: on this phone, in a backup, and a copy on your relay">

Tap the page at the top of chats to open them.

- **Write one** in the box and tap **Save**. It can have several lines.
- **Tap a note** to copy, edit or delete it, or to open a link in it. A deleted one can be put back for a few seconds.
- **Search** with the glass at the top. It looks through every note.
- **Keep a message**: tap it in its chat, then **Keep**. The note says whose it was. A translated message is kept as it was written.
- **Share one with a chat**: tap it, then **Share**, and pick the chat. Each chat says who could read it there. It goes in the message box, and nothing is sent until you tap **Send** there. It goes as one line, the first 2,000 characters or so of a long one.
- **From another app**, share some words to ekho and pick **Notes**.

Nothing in notes goes to anyone by itself, and they're kept until you delete them. The chats list never shows what's in them.

## Secrets

Passwords, codes and keys go in the other half of the page, on Android. Tap **Secrets** at the top.

1. Tap **Lock them with my screen lock**, and give your fingerprint, face or PIN. The phone needs a screen lock for this.
2. **Make a backup** once you have one in there. If you lose the phone, or take its screen lock off, only a backup opens them again.
3. Tap **Add a secret**: a name to find it by, and the secret.

Tap one to open it: it asks for your screen lock each time, and shuts by itself after half a minute or when you leave ekho. After **Copy**, ekho clears the clipboard in a minute, as long as it's still running. Screenshots don't work on this page.

The name can be read without your screen lock, so don't put the secret in it.

If you take the phone's screen lock off, the key to your secrets goes with it. Set a lock again, open **Secrets**, tap **Get it from a backup** and give the backup's passphrase. Only the key is taken from it; your chats and notes stay as they are. A backup made while the key was gone can't open your secrets, and says so: keep the one from before.

## Where they're kept

On your phone. Tap the **i** at the top of notes for the rest:

- **A copy on your relay.** If you run a Nostr relay of your own, add it in **Settings** › **Nostr**, pick it here, then make a backup. Copying starts once the backup is made: the copy is locked, and only your phone and the backup have the key. From then on each note goes there as you write it. On a new phone, restore your backup and your notes come back from the relay.
- **Backup.** One made after picking your relay is enough for the copy there, however old it gets. One from before opens the copy too: add the same relay again on the new phone and pick it. Without a copy, a backup holds the notes as they were when you made it.

Only relays you added yourself are offered, not the public ones ekho starts with. The relay sees your internet address, how many notes there are, their size and when they change, and can tell they're yours if your messages use it too. It never sees what they say.

A relay that others can reach gives the locked copy to anyone who asks for it. They can't open it, but one only you can reach, at home for example, keeps even that to yourself. [Secrets](#secrets) go there with your notes, locked once more with a key the relay never gets. Neither ever goes from device to device.

Turn the copy off and what's already on the relay stays there, locked.

## Good to know

- A linked Mac and an always-on device don't have your notes. They stay on the phone.
- A note holds about 8,000 letters, or 4,000 in Bulgarian and other alphabets.
- Photos and files can't go in a note yet.
