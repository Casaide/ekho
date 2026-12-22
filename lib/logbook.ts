import type EventEmitter from 'bare-events'
import b4a from 'b4a'
import c from 'compact-encoding'
import Protomux from 'protomux'
import type Messenger from './messenger.ts'
import type { Contact } from './types.ts'

// The slice of anypath's LogCarrier this uses.
interface Logs {
  // Each of your logs, once it's ready to write.
  mine(id: string): Promise<{ key: string; encryption: string }>
}

interface Connection extends EventEmitter {
  destroyed: boolean
}

const PROTOCOL = 'ekho/logs'
// A few conversations at most, one per time you met.
const MAX = 16 * 1024
// The most logs taken in one conversation: one for each time their ekho was
// restored.
const LOGS = 16

// The log you write in each conversation, said again on every link to a
// contact's phone. It's the one they got when you met, until ekho is
// restored from a backup: a restored phone never writes on in its old log,
// which would clash with what they have of it, so it starts another. The
// link proved whose phone it is by the key they got in person, so what it
// says its log is counts as much as that key does.
export default class Logbook {
  _messenger: Messenger
  _logs: Logs

  constructor(messenger: Messenger, logs: Logs) {
    this._messenger = messenger
    this._logs = logs
  }

  // A link proved to be the phone with key `by`. An older ekho doesn't open
  // the channel, and nothing is said.
  add(conn: Connection, by: string): void {
    const channel = Protomux.from(conn).createChannel({
      protocol: PROTOCOL,
      onopen: () => this._say(by, message, conn).catch(noop)
    })
    // Already on this link.
    if (channel === null) return
    const message = channel.addMessage({
      encoding: c.raw,
      onmessage: (data: Uint8Array) => void this._hear(by, data).catch(noop)
    })
    channel.open()
  }

  async _say(by: string, message: any, conn: Connection): Promise<void> {
    const contact = this._messenger.contacts.byBle(by)
    if (contact === null) return
    const mine = await Promise.all(
      contact.conversations.map(async ({ id }) => ({ id, ...(await this._logs.mine(id)) }))
    )
    if (!conn.destroyed) message.send(b4a.from(JSON.stringify(mine)))
  }

  async _hear(by: string, data: Uint8Array): Promise<void> {
    const ids = this._messenger.conversations()
    const own = await Promise.all(ids.map((id) => this._logs.mine(id)))
    const ours = new Set(own.map((log) => log.key))
    const contact = this._messenger.contacts.byBle(by)
    if (contact === null) return
    for (const { id, key, encryption } of read(data)) {
      const known = contact.conversations.find((c) => c.id === id)
      if (known === undefined || known.logs.length >= LOGS) continue
      // Ours, which they follow: what's in it isn't theirs.
      if (ours.has(key) || known.logs.some((log) => log.key === key)) continue
      if (taken(this._messenger, key)) continue
      this._messenger.newLog(contact, id, { key, encryption }, by)
    }
  }
}

// Whether it's in someone's conversation already: nobody can pass off
// another's log as theirs.
function taken(messenger: Messenger, key: string): boolean {
  return messenger.contacts
    .all()
    .some((contact: Contact) =>
      contact.conversations.some((c) => c.logs.some((log) => log.key === key))
    )
}

function read(data: Uint8Array): { id: string; key: string; encryption: string }[] {
  if (data.byteLength > MAX) return []
  let list: any
  try {
    list = JSON.parse(b4a.toString(data))
  } catch {
    return []
  }
  if (!Array.isArray(list)) return []
  return list.filter((l) => typeof l?.id === 'string' && isKey(l.key) && isKey(l.encryption))
}

function isKey(value: unknown): boolean {
  return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)
}

function noop() {}
