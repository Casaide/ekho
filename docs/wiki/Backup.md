# Backup

Everything ekho has of yours in one locked file, to bring back on another phone or after removing ekho. Nothing is sent anywhere: the file is yours to keep.

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-backup.png" width="230" alt="The backup screen, with a suggested passphrase">

At the top of the page is how old your last backup is.

## Back up by itself

On Android, ekho can save a backup once a day to a folder you pick. It's off until you do.

1. Open settings, **Backup**, and tap **Pick a folder**. It has to be one on your phone, or on a card in it. Android doesn't give out Downloads itself, but a folder in it is fine.
2. Tap **Show the words** once nobody else can see your screen, and write them down. ekho doesn't keep them, so it can't show them again, and nobody can reset them.
3. Type them from your paper, and tap **Turn on**. The first backup is saved and checked right away.

**Have that folder copied to your computer too**, with an app such as Syncthing. Left on the phone alone, a lost phone takes it along.

- ekho saves one a day while it runs, and keeps the newest seven. If one can't be saved, the ones before stay, the page says why, and ekho tries again an hour later. After a week with none, a line above your chats says so.
- **Check my words** tells you whether the words on your paper still open them. If you've lost them, **New words** starts over. Older files still need the old words.
- If you begin keeping [secrets](Notes#secrets) after turning this on, tap **New words**, so your backups can open them too.
- Messages you delete are still in the backups made before, until those are deleted. **Turn off** leaves the files where they are.
- If something ekho had is lost, or the key to your secrets changes, it stops deleting the backups made before then, as they may be all that has it. Delete them yourself when you don't need them.

## Back up by hand

1. Open settings, **Backup**.
2. Tap **Show the words** once nobody else can see your screen: anyone who sees them can open the backup. They're hidden again when you leave, and on Android screenshots don't work on this page.
3. ekho suggests a passphrase of eight words. **Write them down**, or put in your own (12 characters or more). Without them nobody can open the backup, and nobody can reset them. If you keep [secrets](Notes#secrets) it's twelve words, or 24 characters of your own, as the backup opens those too.
4. Tap **Back up**. The file is saved in your downloads, named `ekho-backup-` and the date and time. If you haven't written the words down yet, **Show the words** has them once more.
5. Move it somewhere other than this phone: your computer, a drive, a USB stick.

It's as it was when you made it, so make a new one now and then, or have ekho do it.

## Restore

On a new install, tap **Restore it** on the first page. With ekho already set up, it's in settings, **Backup**; what ekho has now is then replaced.

1. Tap **Choose the file** and pick the backup.
2. Type its passphrase. Capitals and extra spaces don't matter.
3. Tap **Close ekho**, then open it again.

A wrong passphrase, or a file that's damaged, says so and changes nothing. Going back before you close ekho calls it off.

**Use a backup on one phone only.** Two phones as the same person get in each other's way, and messages go missing. Remove ekho from the old phone before you restore on the new one.

## What comes back

- Your contacts, who you met in person, and your chats
- Your settings: paths, relays, channels, places and topics, and your IRC login
- Your keys, so contacts still know messages are yours
- Your profile and pictures
- Your [[Notes]], and what was written since if they're copied to your relay

People you met in person don't have to be met again. Your chats over Bluetooth, or connected directly, go on once your phones next connect, and what they wrote since the backup comes in then. They need this version of ekho or a later one.

What doesn't:

- **Backing up by itself.** Pick the folder again, with new words. The backups already in it stay.
- **Linked devices.** Link your Mac or always-on device again.
- **How your [[Machines]] reach this phone.** They come back as contacts. On another phone, ekho tells each one its new address. One that only sends doesn't hear it: if its messages stop, run `anypath link` on it and add it again.
- **Files on their way.** Ask for them, or send them, again. Files you saved are in your downloads, not in ekho.
- **Messages from after the backup**, but for what relays, servers and other phones still have.
- A Bluetooth message still waiting to be delivered shows as failed. Tap it to send it again.
