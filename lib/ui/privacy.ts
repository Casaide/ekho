import type Messenger from '../messenger.ts'
import type { Contact, Via } from '../types.ts'

// Whether a message on a path is encrypted so only the people it's for can
// read it, and who else can, in plain words: shown as a lock on each message
// and on the line above the message box, and said in full on tap.
export interface Privacy {
  locked: boolean
  icon: string
  says: string
}

const LOCKED = '🔒'
const OPEN = '🔓'

export function privacy(messenger: Messenger, contact: Contact, via: Via): Privacy {
  if (via === 'nostr') {
    return locked('encrypted end to end: only they can read it. relays see when, not what.')
  }
  if (via === 'ble') {
    return locked('encrypted between your device and theirs, close by.')
  }
  if (via === 'lora') {
    const index = contact.channel ? messenger.radioChannel(contact) : null
    if (!contact.channel) {
      return locked(
        "encrypted to their radio by meshtastic (firmware 2.5 and later). an older radio uses the channel's key, which anyone with a radio can read."
      )
    }
    if (index !== null && messenger.radioChannelPrivate(index)) {
      return locked(
        "encrypted with this private channel's key: everyone who has the key can read it."
      )
    }
    return open(
      "not encrypted for you alone: the channel's key is public, so anyone with a radio can read it."
    )
  }
  if (via === 'irc') {
    return open(
      contact.channel
        ? 'not encrypted: the irc server, its operators, the bridge and everyone in the channel can read it.'
        : 'not encrypted: the irc server, its operators and any bridge on the way can read it.'
    )
  }
  if (via === 'ntfy') {
    return open('not encrypted: the ntfy server and anyone on the topic can read it.')
  }
  return open('not encrypted: public, anyone following this place can read it.')
}

function locked(says: string): Privacy {
  return { locked: true, icon: LOCKED, says }
}

function open(says: string): Privacy {
  return { locked: false, icon: OPEN, says }
}
