import { answer, read } from 'anypath/replies'
import type { Alert } from 'anypath'
import { heading, level, saying } from './alerts.ts'
import b4a from 'b4a'
import { brief, briefQuoted } from './brief.ts'
import { withoutReport } from './signal-report.ts'
import { withoutKeys } from './channel-link.ts'
import type Messenger from './messenger.ts'
import { isReaction } from './reactions.ts'
import { isPhoto } from './photos.ts'
import type { Contact, Message, Reaction, SentFile } from './types.ts'
import { displayName } from './contacts.ts'
import { ircLower } from './irc.ts'
import { TEXT, names } from './wake.ts'
import type { Wake } from './wake.ts'

// The one notification all message requests share.
const REQUESTS = 1
// A wake-up and a message with the same words this close are one line.
const SAME = 60_000
// A line older than this is history catching up.
const OLD = 2 * 60_000

// Where notifications go: the system's, on Android.
export interface Sink {
  // `quiet`: shown without sound or vibration. `person`: someone you met,
  // proven to be who it's from, so the system shows it as their
  // conversation, one the user can make a priority to get through Do Not
  // Disturb, with an image file of their picture if there is one.
  show(
    id: number,
    opts: {
      title: string
      body: string
      quiet?: boolean
      person?: { key: string; name: string; picture: string | null }
    }
  ): void
  cancel(id: number): void
}

// What to tell the user while ekho is off screen: a notification per
// conversation for messages to you, and for channel lines as the user chose
// for each channel: those that name you, unless they said all or none
// (`Messenger.notifies`). Message requests, from people not saved
// who wrote first, share one quiet notification. A conversation's
// notification goes once it's read.
export default class Notifier {
  messenger: Messenger
  sink: Sink
  // On screen: nothing is shown then, as the app shows it.
  foreground: boolean
  // Our names, matched in channel lines: the IRC nick and the radio's names.
  names: () => string[]
  // The image file for someone, or null: shown with what they write.
  picture: (contact: Contact) => string | null
  elsewhere: (msg: Message) => boolean
  // How long old lines have to come together, in milliseconds.
  gather: number

  _ids: Map<string, number>
  _contacts: Map<number, string>
  _counts: Map<string, number>
  // Messages in the requests notification, since it was last cleared.
  _requests: number
  // Shown from a wake-up before the message itself arrived from the device
  // that stays on: it's not shown again then.
  _woken: { contact: string; from: string; text: string; at: number }[]
  // When someone not proven last named us in each channel and it was shown.
  _named: Map<string, number>
  // Messages told of, so the rest of a paste isn't.
  _told: WeakSet<Message>
  // Old lines waiting to be one notification, by conversation: the last.
  _gathered: Map<string, { msg: Message; timer: ReturnType<typeof setTimeout> }>

  constructor(
    messenger: Messenger,
    sink: Sink,
    opts: {
      names?: () => string[]
      picture?: (contact: Contact) => string | null
      // Whether something else shows it: the push addon does a machine's, on the
      // phone that has the machine, whether ekho runs or not.
      elsewhere?: (msg: Message) => boolean
      gather?: number
    } = {}
  ) {
    this.messenger = messenger
    this.sink = sink
    this.foreground = true
    this.names = opts.names ?? (() => [])
    this.picture = opts.picture ?? (() => null)
    this.elsewhere = opts.elsewhere ?? (() => false)
    this.gather = opts.gather ?? 2000

    this._ids = new Map()
    this._contacts = new Map()
    this._counts = new Map()
    this._requests = 0
    this._woken = []
    this._named = new Map()
    this._gathered = new Map()
    this._told = new WeakSet()

    messenger.on('message', (msg: Message, contact: Contact) => this._onmessage(msg, contact))
    messenger.on('more', (line: Message, msg: Message, contact: Contact) =>
      this._onmessage(line, contact, msg)
    )
    messenger.on('reaction', (reaction: Reaction, msg: Message, contact: Contact) =>
      this._onreaction(reaction, msg, contact)
    )
    // Read only in part, it still says what's left.
    messenger.on('read', (contact: Contact) => {
      if (messenger.unread(contact) === 0) this.clear(contact)
    })
  }

  // Whether a notification is the one for message requests.
  isRequests(id: number): boolean {
    return id === REQUESTS
  }

  // The conversation a notification is for, once it's tapped.
  contact(id: number): Contact | null {
    const contactId = this._contacts.get(id)
    if (contactId !== undefined) return this.messenger.contacts.get(contactId)
    // One shown before this run, from here or while ekho was closed.
    return this.messenger.contacts.all().find((c) => this.id(c) === id) ?? null
  }

  // Read: its notification goes, even one shown while ekho was closed (the
  // same id, lib/wake.ts).
  clear(contact: Contact): void {
    this._counts.delete(contact.id)
    const gathered = this._gathered.get(contact.id)
    if (gathered !== undefined) clearTimeout(gathered.timer)
    this._gathered.delete(contact.id)
    this.sink.cancel(this.id(contact))
  }

  // A conversation's notification id: the same every run, and the same the
  // push addon uses for it while ekho is closed.
  id(contact: Contact): number {
    let id = this._ids.get(contact.id)
    if (id === undefined) {
      id = notificationId(contact.id)
      this._ids.set(contact.id, id)
      this._contacts.set(id, contact.id)
    }
    return id
  }

  // For the push addon, while ekho is closed: each conversation's address
  // (`irc:#channel`, `irc:nick`) with its notification id and name.
  directory(): Record<string, { id: number; name: string }> {
    const map: Record<string, { id: number; name: string }> = {}
    for (const contact of this.messenger.contacts.all()) {
      for (const nick of contact.nicks) {
        map['irc:' + nick.toLowerCase()] = { id: this.id(contact), name: displayName(contact) }
      }
    }
    return map
  }

  // A wake-up from the device that stays on, while ekho runs off screen:
  // shown now, as the message itself may take a while to replicate, and not
  // again when it does.
  wake(wake: Wake): void {
    if (this.foreground) return
    const [network, address] = split(wake.conversation)
    if (network !== 'irc') return
    const contact = this.messenger.contacts.byNick(address)
    if (contact === null) {
      if (wake.quiet) return this._wakeRequest(wake)
      this.sink.show(notificationId(wake.conversation), {
        title: wake.channel ? wake.from + ' in ' + address : wake.from,
        body: wake.text
      })
      return
    }
    if (wake.channel && !this._news(contact, wake)) return
    this._woken.push({ contact: contact.id, from: wake.from, text: wake.text, at: Date.now() })
    if (this._woken.length > 50) this._woken.shift()
    // As it is here, whatever the wake-up says: the device that sent it may not
    // know yet that they were answered.
    if (this.messenger.wouldAsk(contact)) return this._wakeRequest(wake)
    this._show(contact, wake.from, wake.text, false)
  }

  // Whether a wake-up from a channel is wanted there, and not from someone
  // muted or a line that's here already: heard by radio too, or replicated
  // first, it was shown or hidden then.
  _news(contact: Contact, wake: Wake): boolean {
    const { messenger } = this
    if (messenger.notifies(contact) !== 'all' && !this._naming(contact, wake.text)) return false
    const sender = 'irc:' + ircLower(wake.from)
    if (messenger.muted().some((s) => s.key === sender)) return false
    return ![...messenger.thread(contact), ...messenger.hidden(contact)].some(
      (m) => m.state === 'received' && Math.abs(m.time - wake.at) < SAME && sameLine(wake, m)
    )
  }

  _wakeRequest(wake: Wake): void {
    this._requests++
    this.sink.show(REQUESTS, {
      title: 'message request',
      body: wake.from + ': ' + wake.text,
      quiet: true
    })
  }

  // `whole`: the message this is a line of, when it's more of a paste. One
  // paste notifies once.
  _onmessage(msg: Message, contact: Contact, whole = msg): void {
    if (msg.state !== 'received' || msg.notice === true) return
    if (this.elsewhere(msg)) return
    // Even on screen: its wake-up stands for it and nothing said later.
    const woken = this._wasWoken(contact, msg)
    if (woken) this._told.add(whole)
    if (this.foreground || woken || this._told.has(whole)) return
    if (this._onTheirs(contact, msg)) return
    const all = contact.channel && this.messenger.notifies(contact) === 'all'
    if (contact.channel && !all && !this._naming(contact, msg.text)) return
    // Anyone not proven naming you, at most once a minute a channel: anyone
    // can type a name.
    if (contact.channel && !all && this.messenger.standing(contact, msg) !== 'trusted') {
      const now = this.messenger.now()
      if (now - (this._named.get(contact.id) ?? -Infinity) < 60_000) return
      this._named.set(contact.id, now)
    }
    this._told.add(whole)
    if (this.messenger.isRequest(contact)) return this._request(msg, contact)
    if (all && this.messenger.now() - msg.time > OLD) return this._gather(contact, msg)
    // Through Do Not Disturb only when it's proven to be from someone you
    // met: anyone can use their nick.
    const proven = !contact.channel && this.messenger.trust(msg) === 'proven'
    if (msg.alert !== undefined) return this._alert(contact, msg.alert)
    const words = msg.file === undefined ? msg.text : offering(msg.file)
    this._show(contact, msg.from, words, proven)
  }

  // An ntfy alert: its title first, then the topic. One its sender marked low
  // is quiet. None gets through Do Not Disturb, however urgent, as anyone who
  // can post to a topic can say it is.
  _alert(contact: Contact, alert: Alert): void {
    const count = (this._counts.get(contact.id) ?? 0) + 1
    this._counts.set(contact.id, count)
    const title = alert.title === undefined ? null : brief(heading(alert)!)
    const name = displayName(contact)
    this.sink.show(this.id(contact), {
      title: (title === null ? name : title + ' · ' + name) + (count > 1 ? ' · ' + count : ''),
      body: brief(saying(alert)),
      quiet: level(alert) === 'low'
    })
  }

  // Whether a message's wake-up was shown already, once each.
  _wasWoken(contact: Contact, msg: Message): boolean {
    const i = this._woken.findIndex((w) => w.contact === contact.id && sameLine(w, msg))
    if (i === -1) return false
    const [{ at }] = this._woken.splice(i, 1)
    return Date.now() - at < 10 * 60_000
  }

  // Someone's emoji on what they said themselves, such as a machine ticking off
  // what's done: nothing said to you.
  _onTheirs(contact: Contact, msg: Message): boolean {
    if (contact.channel || !isReaction(msg.text)) return false
    const original = this.messenger.original(msg)
    if (original !== null) return original.state === 'received'
    // A person may have the same name as you.
    if (contact.machine === null) return false
    return [contact.name, displayName(contact)].includes(read(msg.text)!.name)
  }

  // An emoji on something you said to a contact is often their whole answer.
  _onreaction(reaction: Reaction, msg: Message, contact: Contact): void {
    if (this.foreground || contact.channel || !contact.saved || msg.state === 'received') return
    this._show(contact, null, reaction.emoji + ' to: ' + msg.text, false)
  }

  // Lines said a while ago, on a channel that notifies about them all: they
  // come together, as another device's history catches up, so they make one
  // notification rather than a sound each.
  _gather(contact: Contact, msg: Message): void {
    const gathered = this._gathered.get(contact.id)
    if (gathered !== undefined) {
      // An urgent alert isn't lost among minor ones after it.
      if (urgency(msg) >= urgency(gathered.msg)) gathered.msg = msg
      this._counts.set(contact.id, (this._counts.get(contact.id) ?? 0) + 1)
      return
    }
    const timer = setTimeout(() => {
      const { msg } = this._gathered.get(contact.id)!
      this._gathered.delete(contact.id)
      if (this.foreground) return
      if (msg.alert !== undefined) this._alert(contact, msg.alert)
      else this._show(contact, msg.from, msg.text, false)
    }, this.gather)
    this._gathered.set(contact.id, { msg, timer })
  }

  _show(contact: Contact, from: string | null, text: string, proven: boolean): void {
    const id = this.id(contact)
    const count = (this._counts.get(contact.id) ?? 0) + 1
    this._counts.set(contact.id, count)

    const name = displayName(contact)
    // A topic's have nobody's name.
    const who = contact.channel && from !== null ? from + ' in ' + name : name
    const title = who + (count > 1 ? ' · ' + count : '')
    const person = proven
      ? { person: { key: contact.id, name, picture: this.picture(contact) } }
      : {}
    this.sink.show(id, { title, body: this._brief(text), ...person })
  }

  _request(msg: Message, contact: Contact): void {
    this._requests++
    const people = this.messenger.requests().length
    const title = people === 1 ? 'message request' : 'message requests · ' + people + ' people'
    this.sink.show(REQUESTS, {
      title,
      body: displayName(contact) + ': ' + this._brief(msg.text),
      quiet: true
    })
  }

  // Seen: the requests were opened.
  clearRequests(): void {
    if (this._requests === 0) return
    this._requests = 0
    this.sink.cancel(REQUESTS)
  }

  _brief(text: string): string {
    // A report first: its name is only known in the brackets it came in.
    return brief(withoutReport(text), (node) => this.messenger.who(node).name ?? null)
  }

  // Whether a channel's line names us, where that notifies.
  _naming(contact: Contact, text: string): boolean {
    return this.messenger.notifies(contact) !== 'none' && names(text, this.names())
  }
}

// Someone offering a file, as the listener says it too while ekho is closed
// (Told.java). A photo's name says nothing.
function offering({ name, voice }: SentFile): string {
  if (voice !== undefined) return '🎤 sent you a voice note'
  return isPhoto(name) ? '📎 wants to send you a photo' : '📎 wants to send you ' + name
}

function urgency(msg: Message): number {
  return msg.alert?.priority ?? 3
}

// Whether a wake-up tells of a message: a long one's carries its start, cut
// with '…', and in a channel it's the same person's, heard by radio or as a
// bridge writes them on IRC (`name|mt`, spaces as `_`, cut to a nick's length).
function sameLine(wake: { from: string; text: string }, msg: Message): boolean {
  // As a wake-up has it now, and as one from an always-on device not updated.
  const long = wake.text.length > TEXT
  const is = (told: string, text: string) =>
    text === told || (long && told.endsWith('…') && text.startsWith(told.slice(0, -1)))
  // A line of a paste has a wake-up of its own.
  const lines = msg.via === 'irc' ? msg.text.split('\n') : []
  const each = [msg.text, ...lines]
  const forms = [...each.map((line) => brief(line)), briefQuoted(msg.text), withoutKeys(msg.text)]
  forms.push(...each)
  // The radio has a reply's words alone; the bridge's copy says who they're to.
  const bare = msg.reply === undefined ? null : answer(wake.text)
  if (!forms.some((text) => is(wake.text, text) || (bare !== null && is(bare, text)))) return false
  if (msg.from === null || ircLower(msg.from) === ircLower(wake.from)) return true
  const plain = (name: string) => name.replace(/_/g, ' ').toLowerCase()
  return (
    msg.via === 'lora' &&
    /\|mt$/i.test(wake.from) &&
    plain(msg.from).startsWith(plain(wake.from.slice(0, -3)))
  )
}

// FNV-1a, 32 bits, kept above the fixed ids (the requests one): the push
// addon works out the same for a conversation it wasn't told about.
export function notificationId(text: string): number {
  let h = 0x811c9dc5
  for (const byte of b4a.from(text)) {
    h ^= byte
    h = Math.imul(h, 0x01000193)
  }
  return 16 + ((h >>> 1) % 1_000_000_000)
}

function split(conversation: string): [string, string] {
  const colon = conversation.indexOf(':')
  return [conversation.slice(0, colon), conversation.slice(colon + 1)]
}
