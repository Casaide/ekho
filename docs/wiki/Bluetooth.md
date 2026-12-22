# Bluetooth

Talk to your contacts when you're in the same room, bus or plane, with no radio and no internet.

## Turn it on

**settings › paths › bluetooth**, or the **bluetooth** path in the first run. It's on from the start, so you can add people in person; turn it off if you'd rather not, since while it's on, phones near you can tell that an ekho phone is here. Only your saved contacts' phones stay linked with yours. Each phone proves who it is inside the link, and anyone who isn't a saved contact is dropped before any messages move. The name your phone uses over the air changes every time, so nobody listening can follow your phone from day to day.

## Add someone in person

Bluetooth reaches only the people you've added in person:

1. Both of you open **add in person**: from chats when you have none yet, from search on chats (**+ add someone in person**), from the bluetooth screen, or at the end of the first run. Once you're added, your chat with them opens.
2. Keep the phones near each other. Each shows the other's name and three words.
3. If both phones show the same three words, both tap **they match**. If they don't, tap **they don't**, and nothing is saved.

Matching words mean nobody sits between the two phones. You're saved in each other's contacts with every path you both have: radio node, IRC nick, Nostr key and phone.

## How messages go

When a saved contact's phone is close, ekho sends to them over Bluetooth first. It uses no airtime, needs no internet, and says **delivered** once their phone has it. When they're not linked, messages take the usual way (radio, Nostr, IRC). If no other way reaches them, the message waits on your phone and goes the next time your phones link.

ekho looks for phones only while **add in person** is open, to save battery and leave Bluetooth free for your radio. Your phones stay linked after that until you move apart or turn Bluetooth off. To link again when you're back together, one of you opens **add in person**; with someone you've already added, there's nothing to confirm.

Each conversation is kept as a log on every device in it: one written by each phone or laptop. When any two devices of a conversation link, they bring each other up to date with everything either has. So a message can reach your friend through your laptop, or through their laptop, and **relayed** means another device of the conversation has it and will pass it on. Each log is encrypted with its own key, swapped when you added each other. A message sent while apart still turns **delivered** after ekho restarts. Adding the same person in person again keeps your earlier conversation too.

## Close by now

Search on chats lists saved contacts whose phone is linked first, under **close by now**, before radios heard lately. The bluetooth screen lists them too. While someone is close, they show **online**, the bluetooth path in settings says who and shows **in use**, and the status line adds **bluetooth** (for example **irc · bluetooth**). With nobody linked it says **none of your contacts linked**, or what's stopping it, such as your phone's own Bluetooth being off.

While Bluetooth is on, ekho keeps running when you leave it, with a notification, as it does for the radio and IRC. Otherwise Android pauses ekho and your contacts close by would see you go offline.

Range is roughly 10 to 30 metres, phone to phone. Nothing hops through a phone that isn't part of the conversation.
