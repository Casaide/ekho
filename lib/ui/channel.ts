import native from 'bare-native'
import type Ui from './index.ts'
import type { Contact } from '../types.ts'
import type { ChannelKey } from '../channel-link.ts'
import { LONGEST, channelLink, invite, isReserved, newChannel, same } from '../channel-link.ts'
import { displayName, hasPrivateWay } from '../contacts.ts'
import { isPrivate } from '../psk.ts'
import { roomId } from '../radio-rooms.ts'
import type { Code } from '../qr-image.ts'
import type { RadioChange } from '../radio-settings.ts'
import { isNothing, news } from '../radio-plan.ts'
import { presetName, regionName } from '../radio-words.ts'
import {
  colors,
  view,
  text,
  input,
  scroll,
  press,
  label,
  link,
  back,
  button,
  chip,
  primary,
  topBar,
  titled,
  bytes,
  redraw
} from './kit.ts'
import type { Content } from './kit.ts'
import { radioFix } from './parts.ts'
import { picture } from './radio.ts'
import style from './style.ts'

const { Clipboard } = native

// What the screen is for: channels from a link, with who sent it, by id, and
// whether that's proven; or handing on the one of a conversation, by its id.
// Null: making one.
export type Channels =
  | {
      channels: ChannelKey[]
      from: string | null
      proven: boolean
      // The radio settings that came with them.
      settings?: RadioChange | null
    }
  | { of: string }
  | null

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
    this._title = text('', { color: colors.text, fontSize: 19, fontWeight: '600' })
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
    redraw(this._body.content, [this._name], (content) => this._draw(content))
  }

  _draw(content: Content): void {
    const what = this.ui.channel
    this._title.text = style.say(
      what === null ? 'new private channel' : 'of' in what ? 'add people' : 'a radio channel'
    )
    if (what === null) this._making(content)
    else if ('of' in what) this._sharing(content, what.of)
    else this._offered(content, what)
  }

  _making(content: Content): void {
    content.appendChild(says('a private group over the radio, with no internet.'))
    if (!this._ready(content)) return
    content.appendChild(this._name)
    const { region, preset } = this.ui.radioInfo
    if (region !== null && preset !== null) {
      content.appendChild(says('everyone needs these radio settings: ' + region + ', ' + preset))
    }
    if (this._busy === null) content.appendChild(button('create', () => this._make(), primary()))
    this._progress(content)
  }

  _make(): void {
    if (this._busy !== null || !this._writable()) return
    const name = this._name.value.trim()
    const taken = this._slots().some((slot) => alike(slot, name))
    if (name === '') this._error = 'give it a name'
    else if (bytes(name) > LONGEST) this._error = 'too long. use a shorter name'
    else if (isReserved(name)) this._error = 'that name is reserved. pick another'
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
  _sharing(content: Content, id: string): void {
    const { messenger } = this.ui
    const contact = messenger.contacts.get(id)
    if (contact === null) return
    const name = displayName(contact)
    const index = messenger.radioChannel(contact)
    const slot = index === null ? undefined : messenger.radio?.channels?.get(index)
    content.appendChild(text(name, { color: colors.text, fontSize: 18, fontWeight: '600' }, 1))
    if (slot === undefined || slot.name === null || slot.psk === null) {
      content.appendChild(says('connect your radio to add people.'))
      content.appendChild(radioFix(this.ui))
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
      content.appendChild(says('no private chats with contacts yet.'))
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
        says('scan it in the meshtastic app. anyone with this code can read the channel.')
      )
      content.appendChild(link('copy link', () => Clipboard.setString(url)))
    }
    content.appendChild(button('open chat', () => this.ui.goTo(contact), primary()))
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
        { color: colors.text, fontSize: 16, fontWeight: '600', flex: 1 },
        1
      ),
      text(style.say(said), {
        color:
          said === 'send' ? colors.accent : sent!.state === 'failed' ? colors.failed : colors.muted,
        fontSize: 15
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
  _offered(
    content: Content,
    { channels, from, proven, settings = null }: Exclude<Channels, { of: string } | null>
  ): void {
    const { messenger } = this.ui
    const sender = from === null ? null : messenger.contacts.get(from)
    if (sender !== null) {
      content.appendChild(
        proven
          ? says('from ' + displayName(sender), undefined, [displayName(sender)])
          : says(
              'sent as ' +
                displayName(sender) +
                '. anyone can use that name, so check with them first.',
              colors.irc,
              [displayName(sender)]
            )
      )
    }
    const ready = this._ready(content)
    if (ready && settings !== null) this._differs(content, settings, from, proven)
    for (const channel of channels) {
      content.appendChild(
        text(channel.name, { color: colors.text, fontSize: 18, fontWeight: '600' }, 1)
      )
      content.appendChild(
        isPrivate(channel.psk)
          ? says('private: only people with this link can read it.')
          : says('not private: anyone with a radio nearby can read it.', colors.irc)
      )
      if (!ready) continue
      const held = this._slots().find((slot) => same(slot, channel))
      if (held !== undefined) {
        content.appendChild(says('on your radio', colors.accent))
        const open = () => {
          const contact = this.ui.showChannel(held.index)
          if (contact !== null) this.ui.goTo(contact)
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
          content.appendChild(says('others here on ekho see your name and picture.'))
        }
        content.appendChild(button('add to my radio', () => this._put(channel), primary()))
      }
    }
    this._progress(content)
  }

  // Radios set another way never hear each other, whatever channels they share.
  _differs(content: Content, change: RadioChange, from: string | null, proven: boolean): void {
    const now = this.ui.messenger.radio!.settings
    if (!now || isNothing(news(now, [], change))) return
    const { region, preset } = change
    if (now.region !== region || now.preset !== preset) {
      const theirs = regionName(region!) + ', ' + presetName(preset!)
      const words = 'your radio is set another way, so it hears nobody on ' + theirs + '.'
      content.appendChild(says(words, colors.text, [theirs]))
    }
    const see = () => this.ui.setUpRadio({ change, from, proven })
    content.appendChild(button('radio settings', see, chip(colors.accent)))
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

  _progress(content: Content): void {
    if (this._busy !== null) {
      content.appendChild(
        says('putting ' + this._busy + ' on your radio…', colors.accent, [this._busy])
      )
    } else if (this._error !== null) {
      content.appendChild(says(this._error, colors.failed, [this._name.value.trim()]))
    }
  }

  // Whether the radio can be asked, said when it can't.
  _ready(content: Content): boolean {
    if (this._writable()) return true
    if (this.ui.messenger.relay !== null) {
      content.appendChild(says('do this on your phone.', colors.irc))
      return false
    }
    content.appendChild(says('connect your radio first.', colors.irc))
    content.appendChild(radioFix(this.ui))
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
    return 'your radio is full (8 channels). remove one first.'
  }
  if (err.message === 'REFUSED') {
    return "couldn't change your radio. try again."
  }
  if (err.message === 'NAMED') {
    return 'your radio has another channel with this name. remove it, or ask for a new name.'
  }
  if (err.message === 'LICENSED') {
    return "a radio in licensed (ham) mode can't have private channels."
  }
  if (err.message === 'CHANGED') {
    return 'this channel changed on your radio. reconnect it, then look here.'
  }
  return "your radio didn't answer. keep it close and try again. it may be locked in the meshtastic app."
}

// Whether a channel has the chat one by this name would get.
function alike(slot: { name: string | null; index: number }, name: string): boolean {
  return (slot.name || String(slot.index)).toLowerCase() === name.toLowerCase()
}

function says(words: string, color: string = colors.muted, names: string[] = []): any {
  return text(style.say(words, names), { color, fontSize: 14, lineHeight: 20 })
}
