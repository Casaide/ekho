---
name: ui-text
description: Use when writing, changing or reviewing any words an app shows people, such as labels, buttons, statuses, errors, notes, empty states, dialogs or notifications.
---

# UI text

Say the one thing someone needs right now, in the fewest plain words. Then stop. Built on Google's Material writing guidelines, with the rules that stop text sounding machine-written.

## Ask first

Before writing a line, in this order:

1. **Can it go?** If the layout, icon, title or button already says it, write nothing.
2. **Would they expect it anyway?** A waiting message sends later. A saved setting stays saved. Don't say so.
3. **Is it for now?** Why, how and what else belong behind a tap.
4. **What's left?** Write that, state or goal first.

## Never cut

Shorter never means hiding what someone would be upset to find out later. Keep, in plain words, before they act:

- what is deleted, or can't be undone
- who can read something, and who sees their address or location
- what they can lose for good (a key, a passphrase, a backup)
- what it costs, or uses of their data
- what to do next, when something failed

## Material's rules

- **Be concise.** Short, scannable pieces, one idea each.
- **Write simply and directly.** Common words. No jargon and no names of our own for things.
- **Say "you" and "your".** Never "we". Never "my" and "your" in one phrase.
- **Most important first.** People skim in an F shape, and the end gets cut off.
- **Say what an action does, neutrally,** and how to undo it. No alarm, and no steering what they choose.
- **Start with the goal,** then the action: "To add people, connect your radio".
- **Reveal detail as needed.** The state on screen, the reason a tap away.
- **Present tense.** "Messages wait", not "messages will be waiting".
- **One word per thing.** Pick delete or remove, and use it everywhere for that.
- **Name a control by its label,** not its kind: "Tap Add", not "tap the Add button".
- **Numerals:** "3 messages".
- **Sentence case.** Contractions. No exclamation marks.
- **No full stop** after a label, a button, a status or a sentence on its own. Two sentences or more have them.
- **No em dashes,** no colon after a heading, no dots on a button ("Add", not "Add…"). Brackets only to explain a word.
- **Spell it out.** "For example", not "e.g.". Never all capitals.

## How long

| Text                  | Length                                              |
| --------------------- | --------------------------------------------------- |
| Button                | 1 to 3 words, starting with a verb                  |
| Status                | 1 to 3 words                                        |
| Line under a setting  | Up to 8 words                                       |
| Empty state           | One short sentence, and a button                    |
| Error                 | What happened, then what to do. Up to 12 words      |
| Note                  | One sentence. Two if the second is from "Never cut" |
| Question before doing | The action as a question, then what can't be undone |
| Notification title    | Under 29 characters                                 |
| Notification text     | Under 40 characters shut, 80 open                   |

A notification says what happened, then what to do. Leave out the app's name, which the system shows already, and name the day ("Friday"), as "tomorrow" may be read tomorrow.

Over a length, cut again or move it behind a tap. Don't shrink the font.

## What gives it away as machine-written

Delete on sight:

- **Reassurance:** "goes by itself", "sends on its own", "there's nothing to do", "don't worry"
- **The obvious consequence:** "off: messages don't arrive until it's on, and once it is they do"
- **Both sides of a fact:** "only you can read it, and nobody else"
- **How it works inside:** relays, sessions, handshakes, "encrypted once more"
- **Clauses hung on with a comma:** ", so", ", as", ", which", ", and that". End the sentence instead
- **Every case at once:** "if it's close, it may be locked, or off, or…". Say the likely one
- **Selling:** "easily", "simply", "just", "seamlessly"
- **Hedging:** "it seems", "at the moment", "right now", "currently"

## Before and after

| Before                                                                                                       | After                                                                                     |
| ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| Waiting for Lena, sends on its own                                                                           | Waiting                                                                                   |
| That file is empty, so there's nothing to send                                                               | That file is empty                                                                        |
| Nobody. Tap a line in a chat, then details, to mute who wrote it.                                            | Nobody muted. To mute someone, tap their message, then details.                           |
| The connection ended before you both confirmed, so nothing was saved.                                        | Disconnected before you both confirmed. Nothing was saved.                                |
| The server took it; IRC has no delivery receipts, so this is as far as ekho can see                          | IRC doesn't confirm delivery                                                              |
| 3 messages are older than a month. They go now, for good. ekho can't bring them back.                        | Delete 3 messages older than a month? This can't be undone.                               |
| It goes straight from your phone to Lena's, once they say yes. You'll each see the other's internet address. | Goes straight to Lena's phone once they accept. You'll see each other's internet address. |

The last one is still two sentences: the address is something they'd want to know first.

## State, then a tap

A status is a word, not an explanation. When it raises a question, a tap answers it, best with a picture and a few words rather than a paragraph. In ekho, a waiting message says "Waiting". A tap shows you as a dot with a ring for each way out, and beside it "Bluetooth: not close by", "Internet: offline".

## Check it

1. Read only the bold and the buttons. Is it clear what to do?
2. Cover the second sentence. If nothing is lost, delete it.
3. Read it aloud. Would you say it to a friend?
4. Look at it on the narrowest phone.
5. Check every fact in it against the code. Shorter and wrong is worse.

## In ekho

- Write text in small letters and put it through `style.say`, with names, nicks and addresses in its second argument.
- State who can read a message as a fact. No alarm, and no push towards another way to send.
- A note under a setting keeps its full stop, even on its own, as all of them have one.
- Say "radio", not "LoRa" or "node". A relay is named only where someone picks relays.
- Change the tests and wiki pages that quote a line along with it.

## Sources

Material 3's content design: [best practices](https://m3.material.io/foundations/content-design/style-guide/ux-writing-best-practices), [word choice](https://m3.material.io/foundations/content-design/style-guide/word-choice), [grammar and punctuation](https://m3.material.io/foundations/content-design/style-guide/grammar-and-punctuation) and [notifications](https://m3.material.io/foundations/content-design/notifications). Also Google's course on [Material's communication principles](https://codelabs.developers.google.com/codelabs/material-communication-guidance), and the original [Material writing guide](https://m1.material.io/style/writing.html).
