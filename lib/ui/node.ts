import type Ui from './index.ts'
import type { Contact } from '../types.ts'
import type { NodeUser } from '../radio-link.ts'
import { displayName, hasPrivateWay, knownFrom } from '../contacts.ts'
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
import style from './style.ts'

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
        titled(text(style.say('a radio'), { color: colors.text, fontSize: 18, fontWeight: 'bold' }))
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
    content.appendChild(
      fact('its key', user.key === null ? style.say('not in the link') : short(user.key))
    )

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

  // To whoever sent the link, or as someone new. Never to them when it's
  // someone else you know: they'd take that person's checks and keys with it.
  _adding(user: NodeUser): void {
    const { content } = this._body
    const holder = this.ui.messenger.contacts.byNode(user.id)
    const from = this._from()
    if (holder !== null && this.ui.messenger.isBridge(holder)) {
      content.appendChild(says(BRIDGES, colors.irc))
      return
    }
    if (holder !== null) {
      const known = whose(holder)
      content.appendChild(
        known === null
          ? says('this is how ekho reaches ' + displayName(holder) + '.', undefined, [
              displayName(holder)
            ])
          : says(known + ' already has this radio.', colors.text, [displayName(holder)])
      )
      content.appendChild(
        button('open ' + displayName(holder), () => this.ui.showInfo(holder), {
          ...chip(colors.accent),
          names: [displayName(holder)]
        })
      )
      if (from === holder || (from !== null && known !== null)) {
        if (from !== holder) {
          content.appendChild(says(joinElsewhere(holder), undefined, [displayName(holder)]))
        }
        return
      }
    }
    if (from !== null) this._addTo(from, holder)
    if (holder === null) {
      content.appendChild(
        button(
          'add as someone new',
          () => this._add(null),
          from === null || !this.ui.link!.proven ? primary() : chip(colors.accent)
        )
      )
    }
    if (holder === null || from !== null) {
      content.appendChild(
        says(
          'anyone can make a link like this with any name, so add it only if you know whose it is.'
        )
      )
    }
  }

  // The main button only when it came with a key of theirs.
  _addTo(from: Contact, holder: Contact | null): void {
    const { content } = this._body
    const { proven } = this.ui.link!
    const name = displayName(from)
    if (!proven) {
      content.appendChild(
        says(
          'sent under the name of ' + name + ', which anyone can use: ask them first.',
          colors.irc,
          [name]
        )
      )
    }
    content.appendChild(
      button('add to ' + name, () => this._add(from), {
        ...(proven ? primary() : chip(colors.accent)),
        names: [name]
      })
    )
    if (hasPrivateWay(from)) content.appendChild(says(radioFirst(from), colors.irc, [name]))
    if (holder !== null) {
      content.appendChild(
        says(
          'this joins ' + name + ' and ' + displayName(holder) + ' into one person, with one chat.',
          colors.irc,
          [name, displayName(holder)]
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
    } else messenger.addRadio(to, user.id)
    this.render()
  }
}

// What a radio is called, or its ID when its link has no name.
export function named(user: NodeUser): string {
  return user.longName ?? user.shortName ?? user.id
}

// Said instead of offering a bridge's radio.
export const BRIDGES =
  "this is the radio of a gateway to irc. it speaks for everyone there, so it can't be added to one person."

// Someone you know, and how, met in person first; null for a stranger.
export function whose(contact: Contact): string | null {
  const known = contact.verified === null ? knownFrom(contact) : 'who you met in person'
  return known === null ? null : displayName(contact) + ', ' + known + ','
}

// What adding a radio changes for someone you can write to privately.
export function radioFirst(contact: Contact): string {
  return (
    'messages to ' +
    displayName(contact) +
    ' then go by radio whenever yours hears others nearby, unless your phones are connected directly.'
  )
}

// Two people you know are joined only by hand.
export function joinElsewhere(holder: Contact): string {
  return (
    "if they're the same person, open " +
    displayName(holder) +
    ', tap edit and join them under "same person as".'
  )
}

function short(key: string): string {
  return key.slice(0, 4) + '…' + key.slice(-4)
}

function says(words: string, color: string = colors.muted, names: string[] = []): any {
  return text(style.say(words, names), { color, fontSize: 12, lineHeight: 18 })
}
