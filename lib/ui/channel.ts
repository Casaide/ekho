import native from 'bare-native'
import type Ui from './index.ts'
import type { Contact } from '../types.ts'
import type { ChannelKey } from '../channel-link.ts'
import { LONGEST, channelLink, invite, isReserved, newChannel, same } from '../channel-link.ts'
import { displayName, hasPrivateWay } from '../contacts.ts'
import { isPrivate } from '../psk.ts'
import { roomId } from '../radio-rooms.ts'
import type { Code } from '../qr-image.ts'
import {
  colors,
  view,
  text,
  input,
  scroll,
  press,
  clear,
  detach,
  label,
  link,
  back,
  button,
  chip,
  primary,
  topBar,
  titled,
  bytes
} from './kit.ts'
import { picture } from './radio.ts'
import style from './style.ts'

const { Clipboard } = native

// What the screen is for: channels from a link, with who sent it, by id, and
// whether that's proven; or handing on the one of a conversation, by its id.
// Null: making one.
export type Channels =
  { channels: ChannelKey[]; from: string | null; proven: boolean } | { of: string } | null

// Private radio channels: making one on your radio, handing it to people, and
// taking one you were handed. A linked device leaves it to the phone, which
// has the radio.
export default class ChannelScreen {
  ui: Ui
  root: any

  _back: any
  _title: any
  _body: any
  _name: any
  // The one being made, kept to try again: another try would be another key.
  _draft: ChannelKey | null
  // The one on its way to the radio, by name.
  _busy: string | null
  _error: string | null
  _code: { url: string; code: Code | null } | null

  constructor(ui: Ui) {
    this.ui = ui
    this._draft = null
    this._busy = null
    this._error = null
    this._code = null
    this._back = back(() => this.ui.back())
    this._title = text('', { color: colors.text, fontSize: 18, fontWeight: 'bold' })
    this._name = input('its name')
    this._name.returnKeyType = 'done'
    this._name.on('submit', () => this._make())
    this._body = scroll({ padding: 18, gap: 12 })
    this.root = view({ flex: 1 }, [topBar([this._back, titled(this._title)]), this._body])
  }

  // Opened for something else than before.
  opened(): void {
    this._error = null
    this._code = null
  }

  render(): void {
    this._back.style = { ...this._back.style, display: 'flex' }
    const { content } = this._body
    // Built once and kept, with what's typed in it.
    detach(this._name)
    clear(content)
    const what = this.ui.channel
    this._title.text = style.say(
      what === null ? 'new private channel' : 'of' in what ? 'add people' : 'a radio channel'
    )
    if (what === null) this._making()
    else if ('of' in what) this._sharing(what.of)
    else this._offered(what)
  }

  _making(): void {
    const { content } = this._body
    content.appendChild(
      says('a group chat over the radio, with no internet. only people it is sent to can read it.')
    )
    if (!this._ready()) return
    content.appendChild(this._name)
    const { region, preset } = this.ui.radioInfo
    if (region !== null && preset !== null) {
      content.appendChild(
        says('everyone needs their radio on the same settings as yours: ' + region + ', ' + preset)
      )
    }
    if (this._busy === null) content.appendChild(button('create', () => this._make(), primary()))
    this._progress()
  }

  _make(): void {
    if (this._busy !== null || !this._writable()) return
    const name = this._name.value.trim()
    const taken = this._slots().some((slot) => alike(slot, name))
    if (name === '') this._error = 'give it a name'
    else if (bytes(name) > LONGEST) this._error = 'too long for a radio: use a shorter name'
    else if (isReserved(name)) this._error = 'radios keep that name for themselves: pick another'
    else if (taken && this._draft?.name !== name) {
      this._error = 'your radio already has a channel called ' + name
    } else {
      if (this._draft?.name !== name) this._draft = newChannel(name)
      this._put(this._draft!, (contact) => {
        this._draft = null
        this._name.value = ''
        this._name.blur()
        // Gone somewhere else meanwhile: it's among the chats.
        if (contact === null || this.ui.page !== 'channel' || this.ui.channel !== null) return
        this.ui.openChannels({ of: contact.id })
      })
      return
    }
    this.render()
  }

  // Who to add: people you have a private way to, as its link is its key;
  // anyone beside you by a code.
  _sharing(id: string): void {
    const { content } = this._body
    const { messenger } = this.ui
    const contact = messenger.contacts.get(id)
    if (contact === null) return
    const name = displayName(contact)
    const index = messenger.radioChannel(contact)
    const slot = index === null ? undefined : messenger.radio?.channels?.get(index)
    content.appendChild(text(name, { color: colors.text, fontSize: 17, fontWeight: 'bold' }, 1))
    if (slot === undefined || slot.name === null || slot.psk === null) {
      content.appendChild(says('connect your radio to add people: it has the channel’s key.'))
      return
    }
    content.appendChild(says('on your radio', colors.accent))
    const channel = { name: slot.name, psk: slot.psk }

    const people = messenger.contacts
      .all()
      .filter((c) => c.saved && !c.channel && c.machine === null && hasPrivateWay(c))
      .sort((a, b) => displayName(a).localeCompare(displayName(b)))
    content.appendChild(label('send it to'))
    if (people.length === 0) {
      content.appendChild(says('nobody in your contacts has a private chat with you yet.'))
    }
    const url = channelLink(channel)
    for (const person of people) content.appendChild(this._person(person, channel, url))

    content.appendChild(label('someone beside you'))
    if (this._code?.url !== url) {
      content.appendChild(link('show a code to scan', () => this._show(url)))
    } else {
      const { code } = this._code
      if (code !== null) content.appendChild(picture(code))
      content.appendChild(
        says(
          'they scan it in the meshtastic app. whoever has it can read the channel, so show it only to people you want in.'
        )
      )
      content.appendChild(link('copy link', () => Clipboard.setString(url)))
    }
    content.appendChild(button('open chat', () => this.ui.select(contact), primary()))
  }

  _show(url: string): void {
    this._code = { url, code: this.ui.code(url) }
    this.render()
  }

  _person(person: Contact, channel: ChannelKey, url: string): any {
    const { messenger } = this.ui
    const sent = messenger
      .thread(person)
      .filter((m) => m.state !== 'received' && m.text.includes(url))
      .at(-1)
    const states: Record<string, string> = { sending: 'waiting', failed: 'failed · again' }
    const said = sent === undefined ? 'send' : (states[sent.state] ?? 'sent')
    const row = view({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 }, [
      this.ui.face(person),
      text(
        displayName(person),
        { color: colors.text, fontSize: 14, fontWeight: 'bold', flex: 1 },
        1
      ),
      text(style.say(said), {
        color:
          said === 'send' ? colors.accent : sent!.state === 'failed' ? colors.failed : colors.muted,
        fontSize: 13
      })
    ])
    if (sent !== undefined && sent.state !== 'failed') return row
    return press(row, () => {
      messenger.sendPrivately(person, invite(channel))
      this.render()
    })
  }

  // From a link: anyone can write one, so nothing goes on the radio without
  // a tap.
  _offered({ channels, from, proven }: Exclude<Channels, { of: string } | null>): void {
    const { content } = this._body
    const { messenger } = this.ui
    const sender = from === null ? null : messenger.contacts.get(from)
    if (sender !== null) {
      content.appendChild(
        proven
          ? says('from ' + displayName(sender), undefined, [displayName(sender)])
          : says(
              'sent under the name of ' +
                displayName(sender) +
                ', which anyone can use: ask them first.',
              colors.irc,
              [displayName(sender)]
            )
      )
    }
    const ready = this._ready()
    for (const channel of channels) {
      content.appendChild(
        text(channel.name, { color: colors.text, fontSize: 17, fontWeight: 'bold' }, 1)
      )
      content.appendChild(
        isPrivate(channel.psk)
          ? says('private: whoever has this link can read it, and nobody else.')
          : says('not private: anyone with a radio nearby can read it.', colors.irc)
      )
      if (!ready) continue
      const held = this._slots().find((slot) => same(slot, channel))
      if (held !== undefined) {
        content.appendChild(says('on your radio', colors.accent))
        const open = () => {
          const contact = this.ui.showChannel(held.index)
          if (contact !== null) this.ui.select(contact)
        }
        content.appendChild(button('open chat', open, chip(colors.accent)))
      } else if (this._slots().some((slot) => alike(slot, channel.name))) {
        content.appendChild(says(why(new Error('NAMED')), colors.irc))
      } else if (this._busy === null) {
        // Left before, maybe with another key.
        const room = { ...channel, index: -1, role: 2, private: isPrivate(channel.psk) }
        const before = messenger.contacts.get(roomId(room, []))
        if (before !== null) {
          const chat = displayName(before)
          content.appendChild(
            says(
              'your earlier chat ' + chat + ' goes on in this channel, with whoever is in it.',
              undefined,
              [chat]
            )
          )
        }
        if (isPrivate(channel.psk)) {
          content.appendChild(says('others in it who use ekho see your name and picture.'))
        }
        content.appendChild(button('add to my radio', () => this._put(channel), primary()))
      }
    }
    this._progress()
  }

  _put(channel: ChannelKey, then: (contact: Contact | null) => void = () => {}): void {
    // The radio can go between the screen and the tap.
    if (!this._writable()) return this.ui.render()
    this._error = null
    this._busy = channel.name
    this.ui.messenger.radio!.addChannel!(channel).then(
      (index) => {
        this._busy = null
        then(this.ui.showChannel(index))
        this.ui.render()
      },
      (err) => {
        this._busy = null
        this._error = why(err)
        this.ui.render()
      }
    )
    this.render()
  }

  _progress(): void {
    const { content } = this._body
    if (this._busy !== null) {
      content.appendChild(
        says('putting ' + this._busy + ' on your radio…', colors.accent, [this._busy])
      )
    } else if (this._error !== null) {
      content.appendChild(says(this._error, colors.failed, [this._name.value.trim()]))
    }
  }

  // Whether the radio can be asked, said when it can't.
  _ready(): boolean {
    if (this._writable()) return true
    const { content } = this._body
    if (this.ui.messenger.relay !== null) {
      content.appendChild(says('do this on your phone, which has the radio.', colors.irc))
      return false
    }
    content.appendChild(says('connect your radio first.', colors.irc))
    content.appendChild(button('radio ›', () => this.ui.open('radio'), chip(colors.lora)))
    return false
  }

  _writable(): boolean {
    const { radio, relay } = this.ui.messenger
    return relay === null && radio?.addChannel !== undefined
  }

  _slots() {
    const slots = this.ui.messenger.radio?.channels?.values() ?? []
    return [...slots].filter((slot) => slot.role !== 0)
  }
}

// Why the radio's channels couldn't be changed, and what to do.
export function why(err: Error): string {
  if (err.message === 'FULL') {
    return 'your radio is full: it holds 8 channels. take one off it first.'
  }
  if (err.message === 'REFUSED') {
    return "your radio didn't keep it. try again."
  }
  if (err.message === 'NAMED') {
    return 'your radio has another channel by this name. ask for one with a new name, or take that one off first.'
  }
  if (err.message === 'LICENSED') {
    return 'your radio is set up for licensed (ham) use, which allows no private channels.'
  }
  if (err.message === 'CHANGED') {
    return 'another app changed this channel on your radio. connect it again, then look here.'
  }
  return "your radio didn't answer. keep it close, then try again. if it's close, it may be locked to changes in the meshtastic app."
}

// Whether a channel has the chat one by this name would get.
function alike(slot: { name: string | null; index: number }, name: string): boolean {
  return (slot.name || String(slot.index)).toLowerCase() === name.toLowerCase()
}

function says(words: string, color: string = colors.muted, names: string[] = []): any {
  return text(style.say(words, names), { color, fontSize: 12, lineHeight: 18 })
}
