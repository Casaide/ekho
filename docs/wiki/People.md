# People

The **contacts** tab lists the people you saved first, seen or not, then everyone else **around now**: radio nodes ekho has heard, and IRC nicks in your channels. One search covers both. Filter by `lora`, `irc`, or the network a bridge marks on someone's nick (`|mt` Meshtastic, `|mc` MeshCore, `|bc` Bitchat, `|ns` Nostr), and sort by when they were last seen.

## Save to contacts

Talking to someone doesn't make them a contact. Open them (tap their name, or their info in your conversation) and tap **save to contacts**. They move to the top of the contacts tab. **remove from contacts** takes them out again; your conversation stays either way.

## Tap a name

Tap the name above anyone's message in a channel to open them: your conversation with them, and their info.

## One person, two paths

The same person often shows up twice: as their radio node, and as their IRC nick (`BLAGOY` and `BLAGOY|mt` are the same person). ekho can't know that by itself, as anyone can type any nick. You can:

1. Open one of them, and under **same person as…** tap the other.
2. They're now one contact, reached on both paths, in one conversation.
3. In channels, their lines from either nick or node show under one name: the name you gave them, or the first one's.
4. From then on, the same message from them over both paths within two minutes shows once, labelled `[lora + irc]`.

## Who is this nick?

In a person's info, tap **whois** beside their nick. The server's answer shows underneath: real name, host, account, channels, how long they've been idle. Typing `/whois nick` does the same (see [[IRC commands]]).
