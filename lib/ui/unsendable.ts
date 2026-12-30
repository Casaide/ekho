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
  off: { short: 'not working', words: "files didn't start. restart ekho." },
  linked: {
    short: 'on your phone',
    words: 'send photos and files from your phone.'
  },
  computer: { short: 'not here yet', words: "can't send files from this computer yet." },
  channel: { short: 'private chats only', words: 'send photos and files in private chats.' },
  machine: { short: 'not to machines', words: "machines can't take photos or files yet." }
}

const NOBODY = {
  short: 'nobody close by',
  words: 'nobody with bitchat is close by.'
}

// Why a photo or a file can't go to someone, in words, and what to do about it.
export function unsendable(ui: Ui, contact: Contact, why: NoFile | 'off'): Unsendable {
  if (why === 'unconnected') return unconnected(ui, contact)
  if (why === 'away' && contact.channel) return { ...NOBODY, names: [], action: null }
  const { name } = ui.called(contact)
  if (why === 'away' || why === 'old') {
    const words =
      why === 'away'
        ? 'send ' + name + " photos and files while you're close by, with bitchat."
        : name + "'s bitchat needs an update to take photos and files."
    const short = why === 'away' ? 'when close by' : 'not to an old bitchat'
    return { short, words, names: [name], action: null }
  }
  if (why === 'asked') {
    const words = name + " hasn't added you yet."
    return { short: 'when they add you', words, names: [name], action: null }
  }
  if (why !== 'unsaved') return { ...FIXED[why], names: [], action: null }
  return {
    short: 'contacts only',
    words: 'save ' + name + ' to your contacts to send photos and files.',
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
    const words = name + " is a gateway to irc, so it can't take photos or files."
    return { ...says(words), short: 'not to a bridge' }
  }
  if (!messenger.canConnect(contact)) {
    return {
      ...says(needs),
      action: ui.nearby && {
        label: 'add in person',
        about: '',
        done: true,
        go: () => ui.lookNearby()
      }
    }
  }
  if (!ui.setup.nostr) {
    return {
      ...says(needs + ' nostr is off, so you can’t ask them yet.'),
      action: {
        label: 'turn on nostr',
        about: '',
        done: false,
        go: () => ui.actions.setNostr(true)
      }
    }
  }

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
    return says(needs + ' waiting for them to accept.')
  }
  return {
    ...says(needs),
    action: {
      label: 'ask to connect',
      about: "sends a short message. you'll see each other's profile.",
      done: true,
      go: () => messenger.connect(contact)
    }
  }
}
