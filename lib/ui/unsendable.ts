import type Ui from './index.ts'
import type { Contact } from '../types.ts'
import type { NoFile } from '../attachments.ts'
import { whatConnects, namesIn } from './contact.ts'

export interface Unsendable {
  // Beside what can't be done, before it's tapped.
  short: string
  // Why.
  words: string
  // Those in the words, shown as they are.
  names: string[]
  // The one thing that helps, where it's a tap away.
  action: Action | null
}

interface Action {
  label: string
  // What it does, to read before tapping it.
  about: string
  // The message it answers.
  id?: number
  // Nothing left to do here after it, as they have to say yes.
  done: boolean
  go: () => void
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

const NOBODY = {
  short: 'nobody close by',
  words: 'photos and files go here once someone with bitchat is close by.'
}

// Why a photo or a file can't go to someone, in words, and what to do about it.
export function unsendable(ui: Ui, contact: Contact, why: NoFile | 'off'): Unsendable {
  if (why === 'unconnected') return unconnected(ui, contact)
  if (why === 'away' && contact.channel) return { ...NOBODY, names: [], action: null }
  const { name } = ui.called(contact)
  if (why === 'away' || why === 'old') {
    const words =
      why === 'away'
        ? 'photos and files go to ' + name + " while you're close by, with bitchat."
        : name + "'s bitchat can't take photos or files yet. it needs updating."
    const short = why === 'away' ? 'when close by' : 'not to an old bitchat'
    return { short, words, names: [name], action: null }
  }
  if (why !== 'unsaved') return { ...FIXED[why], names: [], action: null }
  return {
    short: 'contacts only',
    words: 'photos and files go only to your contacts, and ' + name + " isn't one yet.",
    names: [name],
    action: {
      label: 'save to contacts',
      about: '',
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

  if (messenger.isBridge(contact)) {
    const words = name + " passes on what everyone on irc says, so photos and files can't go to it."
    return { ...says(words), short: 'not to a bridge' }
  }
  if (!messenger.canConnect(contact)) {
    return says(needs + ' add each other in person when you next meet.')
  }
  if (!ui.setup.nostr) return says(needs + ' turn on nostr in settings, then ask them here.')

  const ask = messenger.asking(contact)
  if (ask !== null) {
    return {
      ...says(needs + ' they asked you to.'),
      names: [name, ...namesIn(messenger, ask)],
      action: {
        label: 'connect',
        about: whatConnects(messenger, ask),
        id: ask.id,
        done: true,
        go: () => messenger.connect(contact, ask)
      }
    }
  }
  if (messenger.asked(contact)) {
    return says(needs + " you've asked: it's up to them to say yes.")
  }
  return {
    ...says(needs),
    action: {
      label: 'ask to connect',
      about: "this asks them with a short message. you'll see each other's profile too.",
      done: true,
      go: () => messenger.connect(contact)
    }
  }
}
