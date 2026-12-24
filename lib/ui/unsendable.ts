import type Ui from './index.ts'
import type { Contact } from '../types.ts'
import type { NoFile } from '../attachments.ts'
import { whatConnects, namesIn } from './contact.ts'

export interface Unsendable {
  // Beside what can't be done, before it's tapped.
  short: string
  // Why, and what to do about it.
  words: string
  // Those in the words, shown as they are.
  names: string[]
  // The one thing that helps, where it's a tap away. `done`: nothing left to
  // do here after it, as they have to say yes.
  action: { label: string; done: boolean; go: () => void } | null
}

// What nothing here helps with.
const FIXED = {
  off: { short: 'not working', words: "files didn't start. close ekho and open it again." },
  linked: {
    short: 'on your phone',
    words: 'photos and files go from your phone. open this chat there.'
  },
  computer: { short: 'not here yet', words: "ekho can't send files from this computer yet." },
  channel: { short: 'private chats only', words: 'photos and files go only to one person.' },
  machine: { short: 'not to machines', words: "machines can't take photos or files yet." }
}

// Why a photo or a file can't go to someone, in words, and what to do about it.
export function unsendable(ui: Ui, contact: Contact, why: NoFile | 'off'): Unsendable {
  if (why === 'unconnected') return unconnected(ui, contact)
  const { name } = ui.called(contact)
  if (why !== 'unsaved') return { ...FIXED[why], names: [], action: null }
  return {
    short: 'contacts only',
    words: 'photos and files go only to your contacts, and ' + name + " isn't one yet.",
    names: [name],
    action: {
      label: 'save to contacts',
      done: false,
      go: () => ui.messenger.save(contact, true)
    }
  }
}

// They go straight from one ekho to another, so both have to be connected.
function unconnected(ui: Ui, contact: Contact): Unsendable {
  const { messenger } = ui
  const { name } = ui.called(contact)
  const says = (words: string) => ({ short: 'connect first', words, names: [name], action: null })
  const needs = 'to send ' + name + ' photos and files, connect on ekho first.'

  if (!messenger.canConnect(contact)) {
    return says(needs + ' add each other in person when you next meet.')
  }
  if (!ui.setup.nostr) return says(needs + ' turn on nostr in settings, then ask them here.')

  const ask = messenger.asking(contact)
  if (ask !== null) {
    return {
      ...says(name + ' wants to connect on ekho. ' + whatConnects(messenger, ask)),
      names: [name, ...namesIn(messenger, ask)],
      action: { label: 'connect', done: true, go: () => messenger.connect(contact, ask) }
    }
  }
  if (messenger.asked(contact)) {
    return says(needs + " you've asked: it's up to them to say yes.")
  }
  return {
    ...says(needs + " this asks them with a short message. you'll see each other's profile too."),
    action: { label: 'ask to connect', done: true, go: () => messenger.connect(contact) }
  }
}
