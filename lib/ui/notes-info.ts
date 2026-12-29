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
  crumbs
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
      topBar([back(() => this.ui.goBack()), titled(crumbs('~/notes/', 'where notes are kept'))]),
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
    add(words('saved on this ' + device() + '. anyone who opens ekho here can read them.'))

    add(section('kept up to date, and locked.', 'kept up to date as you write, and locked.'))
    if (notes.astray) {
      add(words('copied your notes to a relay before? pick the same one to get them back.'))
    }
    const lost = notes.relay !== null && !own.includes(notes.relay)
    if (lost) {
      add(
        words(
          'the relay you picked, ' +
            notes.relay +
            ', was removed. add it to nostr again, or pick another.'
        )
      )
    }
    if (own.length === 0) {
      if (!lost) add(words('add your own relay to nostr first.'))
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
                  ? 'tap to stop copying. the locked copy stays.'
                  : backups === null
                    ? "not copied: ekho can't make a backup here"
                    : 'make a backup to start copying'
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
      if (!setup.nostr) add(words('nostr is off, so copying is paused.'))
      add(
        words(
          "the relay can't read your notes. it sees your internet address, how many notes there are, their size and when they change. it can tell they're yours if your messages use it too."
        )
      )
      add(
        words(
          'anyone who can reach the relay can fetch the locked copy, but not open it.' +
            (notes.guarded ? ' your secrets are copied too, locked once more.' : '')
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
            ? 'your backup is from before you picked this relay. make a new one.'
            : 'you have a backup. keep it somewhere other than this ' + device() + '.'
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
            : 'make a backup to start copying. without one, your notes open only on this ' +
                device() +
                '.'
        )
      )
      add(button('make a backup', () => this.ui.open('backup'), primary()))
    }
  }
}

function words(value: string): any {
  return text(style.say(value), { color: colors.soft, fontSize: 13, lineHeight: 19 })
}
