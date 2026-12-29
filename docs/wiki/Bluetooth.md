# Bluetooth

Talk to your contacts when you're in the same room, bus or plane, with no radio and no internet.

## Turn it on

**Settings › Bluetooth and direct**, or the **Bluetooth** path in the first run. It's on from the start, so you can add people in person; turn it off if you'd rather not, since while it's on, phones near you can tell that an ekho phone is here. Only your saved contacts' phones stay linked with yours. Each phone proves who it is inside the link, and anyone who isn't a saved contact is dropped before any messages move. The name your phone uses over the air changes every time, so nobody listening can follow your phone from day to day.

## Add someone in person

Bluetooth reaches only the people you've added in person:

1. Both of you open **Add in person**: from chats when you have none yet, from search on chats (**+ Add someone in person**), from the bluetooth screen, or at the end of the first run. Once you're added, your chat with them opens.
2. Keep the phones near each other. Each shows the other's name and three words.
3. If both phones show the same three words, both tap **They match**. If they don't, tap **They don't**, and nothing is saved.

Matching words mean nobody sits between the two phones. You're saved in each other's contacts with every path you both have: radio node, IRC nick, Nostr key and phone.

## How messages go

When a saved contact's phone is close, ekho sends to them over Bluetooth first. It uses no airtime, needs no internet, and says **Delivered** once their phone has it. When they're not close, messages take the usual way (radio, Nostr, IRC). If no other way reaches them, the message waits on your phone and goes once one of their devices comes near.

To save battery, ekho looks for your contacts for a few seconds every 5 minutes rather than all the time, so someone who just came close can take a few minutes to show. Opening a chat with someone no other way reaches looks for them at once. Once linked, you stay linked until you move apart.

Each conversation is kept as a log on every device in it: one written by each phone or laptop. When any two devices of a conversation come close, they bring each other up to date with everything either has. So a message can reach your friend through your laptop, or through their laptop, and **Relayed** means another device of the conversation has it and will pass it on. Each log is encrypted with its own key, swapped when you added each other. A message sent while apart still turns **Delivered** after ekho restarts. Adding the same person in person again keeps your earlier conversation too.

## Close by now

Search on chats lists saved contacts whose phone is in range first, under **Close by now**. The bluetooth screen lists them too. While someone is close, they show **Online**, the bluetooth path in settings says who and shows **In use**, and the status line adds **Bluetooth** (for example **IRC · Bluetooth**). With nobody close it says **None of your contacts close by**, or what's stopping it, such as your phone's own Bluetooth being off.

While Bluetooth is on, ekho keeps running when you leave it, with a notification, as it does for the radio and IRC. Otherwise Android pauses ekho and your contacts close by would see you go offline. Their messages notify you as any other does while ekho runs. Swiped away or closed, it hears nothing over Bluetooth until you open it; what they wrote waits on their phone and comes the next time you're close.

Search also lists radios: under **Close by now** only those your radio heard directly and not from far off, and under **Also heard by your radio** the rest, with how many radios they came through, or that they came over the internet, and how far away they are where both of you share a position.

Range is roughly 10 to 30 metres, phone to phone. Nothing hops through a phone that isn't part of the conversation.

To talk with people close by who aren't your contacts, or who use Bitchat, see [[Bitchat]].
