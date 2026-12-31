# Public chats

Places, IRC channels and radio channels are open to anyone, so ekho keeps spam out of your way without hiding the people you know.

- **People you know are never hidden.** A saved contact on IRC, logged in with the login they gave you in person, always gets through. So does a sender in a place you chose to **Always show**.
- **Too fast:** someone you haven't saved gets fifteen lines a minute in a chat, more than anyone chatting types. More than that are hidden.
- **Floods:** being new to a chat never hides you, and neither does a busy one. When a chat is busy and the same line keeps coming from different people, the copies are hidden. When more than 60 lines a minute pour in, people who turned up with them are hidden until it calms down, about a minute, and the rest get four a minute. Someone using a saved contact's nick isn't hidden by a flood, but is still held to fifteen a minute: anyone can type a nick.
- **Repeats:** the same long message (or one with a link) from several people within ten minutes shows once, with **+2 more said this** under it. Short ones like "hi" are never folded.
- **Radio data:** some gateways and scripts post the raw packets they hear as text, long rows of letters and numbers under made-up names. ekho hides them, unless they come from a saved contact it can tell is them. A message with anything else in it always shows.
- **Links from people not in your contacts** show as plain words: tapping the message doesn't open them, and no preview is fetched, since that would tell their server where you are. Tap **Show link** to make it work for that message. A contact's links show by themselves, so on a path where anyone can use any name, someone using theirs could get one shown too. When something about it changed, such as another IRC login than their usual one, the link stays as words.
- **Look-alike names:** someone you haven't saved whose name looks like a contact's (with letters from another alphabet, say) shows **Not your Ivan** (or whoever they look like) beside the name.
- **Hidden isn't gone.** Hidden messages show as a quiet line, **3 hidden**. Tap it to see them, each with why. They don't notify you or count as unread (an [[Always-on device]] waking your phone knows only radio data and who you muted, not other spam), and they aren't kept after ekho closes.
- **Mentions:** someone you haven't saved naming you notifies you at most once a minute per chat, unless you set that chat to notify you about **All messages** (see [[Channels]]).

## Looks automated

Some people answer with canned replies: the same question again and again, or two answers a few seconds apart. ekho marks those lines **Looks automated** beside the name. Nothing is hidden, and it's about the line, not the person: someone real can have an auto-reply on. Tap the message, then **Details**, to see why, for example **said "how is your day going" 4 times in their last 20 lines**, **said this word for word 30 minutes ago** or **answered in 3 s, again**. Messages from a contact that came with a key or IRC login they gave you in person are never marked. It works in conversations too, not just public chats.

## Signal reports

When someone asks "do you hear me?", radio apps and test bots answer with a line of numbers. ekho shows it as one short grey line: **heard Ana · 10 hops · -113 dBm**. That's who was heard, how many radios passed the message on, and how strong the last one was (closer to zero is stronger). Tap it, then **Details**, to see the line as it was sent, with every radio on the way.

## Boldly

On Android, the Boldly launcher and Boldly's terminal can show what ekho hears: whether your radio is connected, who's in range, and what's said in the public radio channels, IRC channels and places you're in. No other app can ask, and channels with their own key are never given.

If you allow it in Boldly, it can also show:

- **Who's around**: your saved contacts close by over Bluetooth, Bitchat, the radio or online on IRC, and radios and Bitchat people near, saved or not. Never where they are.
- **Messages for you** from saved contacts, machines and ntfy topics, with an alert's title, picture and how urgent it is. A picture comes as a link, which names your ntfy server. Mark one read in Boldly and it's read up to there in ekho too, and in your read marks if you have them on.
- **News**: that someone or a radio came into reach, a message came or was read, or your radio was lost or is low. It says only that it happened, not who or what.

Nothing is shown until you turn ekho on in Boldly, which lists all of this first. Who's around and your messages then ask you again when they're used, and you can answer always. You turn it all off there. Only the launcher can ask for those, not the terminal. Boldly never gets notes, secrets, or messages from anyone you haven't saved, and it can't send anything.

## Lines that start with !mc!mt!

Some people on IRC start a line with **!mc!mt!**, the short names of MeshCore and Meshtastic. It looks meant for a gateway rather than for you, so ekho leaves it out. Tap the message, then **Details**, to see the line as it was written.

## Mute

Tap a message, then **Details**, then **Mute**: everything from that person is hidden in every public chat on that path (their key in a place, their nick on IRC, their radio). Their messages already in the chat are hidden too. **Settings** › **Messages** › **Muted** lists who you muted, with **Unmute**.

In a place, everyone gets a new key, so even a friend looks like a stranger. Tap their message, then **Details**, then **Always show**, and they're never hidden there.

Muting works on the phone, where messages arrive; a linked Mac shows what the phone shows. Unmuting brings their hidden messages back. The gateway's radio, which repeats IRC lines on the mesh, is never limited or muted: it speaks for everyone on IRC.

Direct messages from people you haven't saved already wait apart, as requests: see [[People]].
