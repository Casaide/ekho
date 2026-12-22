import type Ui from './index.ts'
import type { Contact } from '../types.ts'
import type { NodeUser } from '../radio-link.ts'
import { displayName } from '../contacts.ts'
import {
  colors,
  view,
  text,
  scroll,
  clear,
  label,
  back,
  button,
  chip,
  primary,
  topBar,
  titled
} from './kit.ts'
import { fact } from './machines.ts'

// Whose radio a Meshtastic contact link is, opened from a chat, pasted or
// searched for: adding it to someone, and giving its key to your own radio.
// Anyone can write such a link, so nothing happens without a tap, and it
// never counts as verified.
export default class NodeScreen {
  ui: Ui
  root: any

  _back: any
  _body: any

  constructor(ui: Ui) {
    this.ui = ui
    this._back = back(() => this.ui.back())
    this._body = scroll({ padding: 18, gap: 12 })
    this.root = view({ flex: 1 }, [
      topBar([
        this._back,
        titled(text('a radio', { color: colors.text, fontSize: 18, fontWeight: 'bold' }))
      ]),
      this._body
    ])
  }

  render(): void {
    this._back.style = { ...this._back.style, display: 'flex' }
    const { content } = this._body
    clear(content)
    if (this.ui.link === null) return
    const { user } = this.ui.link
    content.appendChild(
      text(named(user), { color: colors.text, fontSize: 17, fontWeight: 'bold' }, 2)
    )
    content.appendChild(fact('radio', user.id))
    content.appendChild(fact('its key', user.key === null ? 'not in the link' : short(user.key)))

    if (this.ui.isOwn(user.id)) {
      content.appendChild(says('this is your own radio.'))
      return
    }
    // Even added, nobody would read what's sent to it.
    if (!this.ui.takesMessages(user)) {
      content.appendChild(
        says(
          "this radio doesn't take messages. it's a relay or a gateway, so there's nobody to write to on it.",
          colors.irc
        )
      )
      return
    }
    this._adding(user)
    this._key(user)
  }

  // To whoever sent the link, or as someone new.
  _adding(user: NodeUser): void {
    const { content } = this._body
    const { contacts } = this.ui.messenger
    const holder = contacts.byNode(user.id)
    const from = this._from()
    if (holder !== null) {
      content.appendChild(says('this is how ekho reaches ' + displayName(holder) + '.'))
      content.appendChild(
        button('open ' + displayName(holder), () => this.ui.showInfo(holder), chip(colors.accent))
      )
    }
    if (from !== null && from !== holder) {
      const name = displayName(from)
      content.appendChild(button('add to ' + name, () => this._add(from), primary()))
      if (holder !== null) {
        content.appendChild(
          says(
            'this joins ' +
              name +
              ' and ' +
              displayName(holder) +
              ' into one person, with one chat.',
            colors.irc
          )
        )
      }
    }
    if (holder === null) {
      content.appendChild(
        button(
          'add as someone new',
          () => this._add(null),
          from === null ? primary() : chip(colors.accent)
        )
      )
    }
    if (holder === null || (from !== null && from !== holder)) {
      content.appendChild(
        says(
          'anyone can make a link like this with any name, so add it only if you know whose it is.'
        )
      )
    }
  }

  // Its key, for your own radio: with it, radio messages to them alone are
  // encrypted. A linked device has no radio of its own.
  _key(user: NodeUser): void {
    const { content } = this._body
    const { messenger } = this.ui
    const { radio } = messenger
    if (user.key === null || user.licensed) return
    content.appendChild(label('private messages by radio'))
    if (messenger.relay !== null) {
      content.appendChild(says('open this link on your phone to give your radio its key.'))
      return
    }
    if (radio?.give === undefined) {
      content.appendChild(says('connect your radio to give it this key.'))
      return
    }
    // The last it was given comes before what it said it had.
    const given = radio.given?.get(user.id) ?? null
    const held = given ?? radio.users?.get(user.id)?.key ?? null
    if (held === user.key) {
      content.appendChild(
        says(given === null ? 'your radio has this key.' : 'sent to your radio.', colors.accent)
      )
      return
    }
    const give = () => {
      radio.give!(user)
      this.ui.render()
    }
    if (held === null) {
      content.appendChild(button('give my radio its key', give, chip(colors.lora)))
      content.appendChild(
        says(
          'your radio then encrypts what you send to this radio alone. messages go by radio first whenever yours hears others nearby.'
        )
      )
      return
    }
    content.appendChild(
      says(
        'your radio already has a different key for this radio: ' +
          short(held) +
          '. they may have reset it, or someone may be posing as them. ask them before you replace it.',
        colors.failed
      )
    )
    content.appendChild(button("replace my radio's key", give, chip(colors.failed)))
  }

  // Who the link came from, if they're still there.
  _from(): Contact | null {
    const { from } = this.ui.link!
    return from === null ? null : this.ui.messenger.contacts.get(from)
  }

  _add(to: Contact | null): void {
    const { user } = this.ui.link!
    const { messenger } = this.ui
    if (to === null) {
      const contact = messenger.addContact({ name: named(user), nodes: [user.id] })
      messenger.save(contact, true)
    } else messenger.link(to, { node: user.id })
    this.render()
  }
}

// What a radio is called, or its ID when its link has no name.
export function named(user: NodeUser): string {
  return user.longName ?? user.shortName ?? user.id
}

function short(key: string): string {
  return key.slice(0, 4) + '…' + key.slice(-4)
}

function says(words: string, color: string = colors.muted): any {
  return text(words, { color, fontSize: 12, lineHeight: 18 })
}
