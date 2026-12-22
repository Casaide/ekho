# ekho

A messenger for Meshtastic radios. You message people, not networks: one conversation per person or channel, whichever way each message travelled.

- **LoRa first:** ekho talks to any Meshtastic radio over Bluetooth, and sends over the mesh when other radios are around.
- **IRC when they aren't:** it falls back to an IRC server you choose. One with a mesh bridge carries messages into the mesh and back.
- **Nobody else needs it:** people keep their Meshtastic apps or IRC clients.

<p>
  <img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-chats.png" width="230" alt="Chats">
  <img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-thread.png" width="230" alt="A conversation">
  <img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-translate.png" width="230" alt="Translation">
</p>

## Pages

- [[Getting started]]: install, then choose your paths, server and channels
- [[Messaging]]: how a message goes, what its labels mean, replies, links, voice notes
- [[Channels]]: joining, the radio's channels, who's here
- [[Map]]: the radios around you and the public chats near them, offline
- [[People]]: contacts, joining someone's radio and nick, whois
- [[Translation]]: Bulgarian in English, and writing in other languages
- [[IRC commands]]: `/whois`, `/me`, `/msg`, `/join`, `/part`
- [[Linking a Mac]]: the desktop, mirroring your phone
- [[Always-on device]]: a Pi that keeps IRC, so nothing said while your phone sleeps is lost
- [[Backup]]: a locked copy of everything, and bringing it back on another phone
- [[Troubleshooting]]

These pages live in the repository, in `docs/wiki/`, and are published here on every merge. Edit them there.
