import native from 'bare-native'
import type Ui from './index.ts'
import type Backups from '../backups.ts'
import { SHORTEST, normal } from '../backup.ts'
import {
  colors,
  view,
  text,
  scroll,
  clear,
  detach,
  label,
  back,
  button,
  chip,
  primary,
  link,
  input,
  lines
} from './kit.ts'
import style from './style.ts'
import { titleBar } from './radio.ts'

const { Clipboard } = native

// Why it didn't work, in words. The rest is the disk's or Android's.
const WHY: Record<string, string> = {
  NOT_A_BACKUP: "that file isn't an ekho backup.",
  NEWER: 'a newer ekho made this backup. update ekho, then try again.',
  WRONG_PASSPHRASE: "that passphrase doesn't open it, or the file is damaged. nothing was changed.",
  NO_KEY: 'this backup has no key to your secrets. try another.',
  SECRETS_LOCKED: 'your secrets go in it too, so it needs your fingerprint or screen lock.',
  DAMAGED: "this backup is damaged and can't be restored. nothing was changed."
}

export function why(code: string): string {
  return WHY[code] ?? (/ENOSPC/.test(code) ? 'not enough space on this device.' : code)
}

// `~/settings/backup`: everything ekho saved, in one locked file, and one
// brought back.
export default class BackupScreen {
  ui: Ui
  root: any
  form: RestoreForm

  _back: any
  _body: any
  // Built once, so typing survives a redraw.
  _words: any
  // The words we put there, to change while nobody has.
  _given: string
  _short: boolean
  // They're on the clipboard for a minute, as a secret is.
  _copied: boolean
  // What's on it, as `Backups.shown` says.
  _shown: string | null

  constructor(ui: Ui) {
    this.ui = ui
    this.form = new RestoreForm(ui)
    this._back = back(() => this.ui.back())
    this._body = scroll({ padding: 18, gap: 10 })
    this._words = phrase('a passphrase')
    this._given = ''
    this._short = false
    this._copied = false
    this._shown = null
    this.root = view({ flex: 1 }, [titleBar(this._back, 'backup'), this._body])
  }

  render(): void {
    const content = this._body.content
    const backups = this.ui.backups!
    this._back.style = { ...this._back.style, display: this.ui.compact ? 'flex' : 'none' }
    if (this._words.value === this._given) this._words.value = this._given = backups.suggestion()
    const older = this.ui.secrets?.older === true
    const now = [this._short, this._copied, this._lost(), older, this._least()]
    const shown = [backups.shown, ...now].join()
    if (shown === this._shown) return
    this._shown = shown
    detach(this._words)
    detach(this.form.root)
    clear(content)

    // One that's ready is all there is to do.
    if (backups.restoring !== 'ready') this._make(content, backups)
    if (!backups.picks) return
    content.appendChild(label('restore a backup'))
    this.form.render(backups)
    content.appendChild(this.form.root)
  }

  _make(content: any, backups: Backups): void {
    content.appendChild(
      note(
        'your contacts, chats, settings and keys in one locked file. keep a copy somewhere other than this phone.'
      )
    )
    content.appendChild(label('passphrase'))
    content.appendChild(this._words)
    content.appendChild(
      view({ flexDirection: 'row', gap: 18 }, [
        link('copy', () => this._copy(this._words.value)),
        link('other words', () => {
          backups.another()
          this._words.value = this._given = backups.suggested
        })
      ])
    )
    if (this._copied) content.appendChild(note('copied. ekho clears it in a minute.'))
    content.appendChild(
      note('write these words down, or use your own. without them nobody can open the backup.')
    )
    if (this._lost()) content.appendChild(note(LACKS))
    else if (this.ui.secrets?.older === true) content.appendChild(note(OLDER))
    if (backups.making) content.appendChild(note('backing up…', colors.muted))
    else content.appendChild(button('back up', () => this.make(), primary()))
    if (this._short) {
      content.appendChild(note('use at least ' + this._least() + ' characters.', colors.failed))
    } else if (backups.failed !== null) {
      content.appendChild(note("couldn't back up: " + why(backups.failed), colors.failed))
    } else if (backups.made !== null) {
      content.appendChild(
        note('saved in your downloads: ' + backups.made, colors.accent, [backups.made])
      )
      content.appendChild(note('it opens with: ' + backups.opens, colors.text, [backups.opens!]))
      if (backups.lacking && !this._lost()) content.appendChild(note(NOT_NOW))
    }
  }

  // The key to the secrets isn't there to put in one.
  _lost(): boolean {
    return this.ui.secrets?.standing === 'gone'
  }

  // Of a passphrase of their own: one that guards secrets is to be longer.
  _least(): number {
    return this.ui.notes?.guarded === true ? LONGER : SHORTEST
  }

  // As a secret is where there's a way to, as it opens them all.
  _copy(said: string): void {
    if (this.ui.secrets === null) return Clipboard.setString(said)
    this.ui.secrets.copy(said)
    this._copied = true
    setTimeout(() => {
      this._copied = false
      if (this.ui.page === 'backup') this.render()
    }, 60_000)
    this.render()
  }

  make(): void {
    this._copied = false
    this._short = normal(this._words.value).length < this._least()
    if (!this._short) void this.ui.backups!.make(this._words.value)
    this.ui.render()
  }
}

// The fewest characters of a passphrase over secrets.
const LONGER = 24

const LACKS =
  "your secrets can't be opened with this backup: their key isn't on this phone. keep the backup you made before."

const OLDER =
  'some of your secrets are locked with a key from before, which this backup won\'t have. keep the older backup too, or get that key back from it: open secrets and tap "get an older key from a backup".'

const NOT_NOW =
  "your secrets can't be opened with this one: their key couldn't be had just now. back up again to try once more."

// Picking a backup, its passphrase, and what happens next: in settings, and
// on the first run (`first`), where there's nothing yet to replace.
export class RestoreForm {
  ui: Ui
  root: any
  first: boolean

  _words: any

  constructor(ui: Ui, opts: { first?: boolean } = {}) {
    this.ui = ui
    this.first = opts.first ?? false
    this._words = phrase('the words you wrote down')
    this.root = view({ gap: 10 })
  }

  // The passphrase as typed, to build it again in another look.
  kept(): string {
    return this._words.value
  }

  fill(words: string): void {
    this._words.value = words
  }

  render(backups: Backups): void {
    detach(this._words)
    clear(this.root)
    const add = (node: any) => this.root.appendChild(node)
    const row = (items: any[]) => add(view({ flexDirection: 'row', gap: 8 }, items))

    if (backups.restoring === 'ready') {
      this._words.value = ''
      add(note('all here. close ekho and open it again to finish.', colors.accent))
      row([
        button('close ekho', () => this.ui.actions.quit(), primary()),
        button("don't restore", () => backups.cancel(), chip(colors.muted))
      ])
      return
    }
    if (backups.restoring === 'none' || backups.restoring === 'copying') {
      add(note('from your last phone, or from before ekho was removed.'))
      add(
        backups.restoring === 'copying'
          ? note('getting the file…', colors.muted)
          : button('choose the file', () => void backups.choose(), this._choose())
      )
    } else {
      add(note(backups.picked!, colors.text, [backups.picked!]))
      add(label('its passphrase'))
      add(this._words)
      if (!this.first) {
        add(note('this replaces the contacts, chats, settings and notes ekho has now.', colors.irc))
      }
      add(note('use a backup on one phone only: remove ekho from the old one first.'))
      if (backups.restoring === 'opening') add(note('opening it…', colors.muted))
      else {
        row([
          button(this.first ? 'restore' : 'replace and restore', () => this.restore(), primary()),
          button('cancel', () => backups.cancel(), chip(colors.muted))
        ])
      }
    }
    if (backups.wrong !== null) add(note(why(backups.wrong), colors.failed))
  }

  restore(): void {
    void this.ui.backups!.restore(this._words.value)
  }

  // The one thing to do on the first run; in settings, backing up is.
  _choose(): { color: string } & object {
    return this.first ? primary() : chip(colors.accent)
  }
}

// Room for every word to show: one out of sight wouldn't be written down.
export function phrase(placeholder: string): any {
  const field = input(placeholder, { multiline: true })
  field.style = lines(3)
  return field
}

function note(value: string, color = colors.soft, names: string[] = []): any {
  return text(style.say(value, names), { color, fontSize: 12, lineHeight: 18 })
}
