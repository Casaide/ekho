# Backup

Everything ekho has of yours in one locked file, to bring back on another phone or after removing ekho. Nothing is sent anywhere: the file is yours to keep.

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-backup.png" width="230" alt="The backup screen, with a suggested passphrase">

## Back up

1. Open settings, **backup**.
2. ekho suggests a passphrase of eight words. **Write them down**, or put in your own (12 characters or more). Without them nobody can open the backup, and nobody can reset them.
3. Tap **back up**. The file is saved in your downloads, named `ekho-backup-` and the date and time, and the screen says which words open it.
4. Move it somewhere other than this phone: your computer, a drive, a USB stick.

It's as it was when you made it, so make a new one now and then.

## Restore

On a new install, tap **restore it** on the first page. With ekho already set up, it's in settings, **backup**; what ekho has now is then replaced.

1. Tap **choose the file** and pick the backup.
2. Type its passphrase. Capitals and extra spaces don't matter.
3. Tap **close ekho**, then open it again.

A wrong passphrase, or a file that's damaged, says so and changes nothing. Going back before you close ekho calls it off.

**Use a backup on one phone only.** Two phones as the same person get in each other's way, and messages go missing. Remove ekho from the old phone before you restore on the new one.

## What comes back

- Your contacts, who you met in person, and your chats
- Your settings: paths, relays, channels, places and topics, and your IRC login
- Your keys, so contacts still know messages are yours
- Your profile and pictures

People you met in person don't have to be met again. Your chats over Bluetooth, or connected directly, go on once your phones next connect, and what they wrote since the backup comes in then. They need this version of ekho or a later one.

What doesn't:

- **Linked devices.** Link your Mac or always-on device again.
- **Files on their way.** Ask for them, or send them, again. Files you saved are in your downloads, not in ekho.
- **Messages from after the backup**, but for what relays, servers and other phones still have.
- A Bluetooth message still waiting to be delivered shows as failed. Tap it to send it again.

## Move from the APK to Google Play

Android won't update one with the other, as they're signed differently, so ekho has to be removed in between. That deletes everything it has, so back up first.

1. Update the APK to the newest version, and make a backup.
2. Check that the file is in your downloads, and that you have the passphrase.
3. Remove ekho, and install it from Google Play.
4. On the first page, tap **restore it**.
