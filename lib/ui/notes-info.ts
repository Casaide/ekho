import type Ui from './index.ts'
import { SUGGESTED_RELAYS } from '../relays.ts'
import { device } from './notes.ts'
import style from './style.ts'
import {
  colors,
  view,
  text,
  scroll,
  button,
  primary,
  chip,
  pathRow,
  group,
  section,
  clear,
  back,
  topBar,
  titled,
  heading
} from './kit.ts'

// Where your notes are kept: here, in a backup, and copied to a relay of yours
// if you pick one.
export default class NotesInfo {
  ui: Ui
  root: any

  _body: any
  _shown: string

  constructor(ui: Ui) {
    this.ui = ui
    this._body = scroll({ padding: 18, gap: 12 })
    this._shown = ''
    this.root = view({ flex: 1 }, [
      topBar([back(() => this.ui.goBack()), titled(heading('~/notes/', 'where notes are kept'))]),
      this._body
    ])
  }

  render(): void {
    const { notes, setup, backups } = this.ui
    if (notes === null) return
    // Only those you added: anyone can use the others, and they may not keep
    // what they're given.
    const own = setup.relays.filter((url) => !SUGGESTED_RELAYS.includes(url))
    const shown = JSON.stringify([
      own,
      notes.relay,
      notes.backed,
      notes.guarded,
      setup.nostr,
      backups === null,
      notes.named,
      notes.astray,
      notes.refusal
    ])
    if (shown === this._shown) return
    this._shown = shown

    clear(this._body.content)
    const add = (node: any) => this._body.content.appendChild(node)
    add(
      words(
        'your notes are on this ' +
          device() +
          ', kept until you delete them. anyone who opens ekho on it can read them.'
      )
    )

    add(section('a copy on your relay', 'kept up to date as you write, and locked.'))
    if (notes.astray) {
      add(words('were your notes copied to a relay before? pick the same one to get them back.'))
    }
    const lost = notes.relay !== null && !own.includes(notes.relay)
    if (lost) {
      add(
        words(
          'the relay you picked, ' +
            notes.relay +
            ', was removed. add it to nostr again to go on, or pick another.'
        )
      )
    }
    if (own.length === 0) {
      if (!lost) add(words('add a relay of your own to nostr, then pick it here.'))
      add(button('open nostr', () => this.ui.open('nostr'), chip(colors.accent)))
    } else {
      add(
        group(
          own.map((url) => {
            const on = url === notes.relay
            return pathRow(
              url.replace(/^wss?:\/\//, ''),
              on
                ? notes.backed
                  ? 'tap to stop copying. what is there stays, locked.'
                  : backups === null
                    ? "not copied: ekho can't make a backup here, and only one opens the copy"
                    : 'copying starts once you have made a backup'
                : 'tap to copy your notes here',
              on ? (notes.backed ? 'on' : 'picked') : 'off',
              colors.text,
              () => {
                this.ui.actions.copyNotes(on ? null : url)
                this.ui.render()
              },
              null,
              []
            )
          })
        )
      )
      if (notes.refusal !== null) add(words('it said: ' + notes.refusal.slice(0, 200)))
      if (!setup.nostr) add(words('nostr is off, so nothing is copied for now.'))
      add(
        words(
          'the relay sees your internet address, how many notes there are, their size and when they change, and can tell they are yours if your messages use it too. it never sees what they say.'
        )
      )
      add(
        words(
          'if others can reach the relay too, they can fetch the locked copy, but not open it. pick one only you can reach to keep even that to yourself.' +
            (notes.guarded ? ' your secrets go there with your notes, locked once more.' : '')
        )
      )
    }

    add(section('backup', 'the only way to open your notes on another ' + device() + '.'))
    if (backups === null) add(words("ekho can't make one here."))
    else if (notes.backed) {
      const unnamed = notes.relay !== null && notes.relay !== notes.named
      add(
        words(
          unnamed
            ? 'you have made one, from before you picked this relay. make a new one, so it knows where your notes are.'
            : 'you have made one. the notes on your relay open with it, however old it is. keep it somewhere other than this ' +
                device() +
                '.'
        )
      )
      add(
        button(
          'make a new one',
          () => this.ui.open('backup'),
          unnamed ? primary() : chip(colors.accent)
        )
      )
    } else {
      add(
        words(
          notes.relay === null
            ? 'the key to your notes is only on this ' + device() + ' until you make one.'
            : 'the copy is locked, and the key is only on this ' +
                device() +
                '. one backup takes the key and which relay you picked, and copying starts.'
        )
      )
      add(button('make a backup', () => this.ui.open('backup'), primary()))
    }
  }
}

function words(value: string): any {
  return text(style.say(value), { color: colors.soft, fontSize: 13, lineHeight: 19 })
}
