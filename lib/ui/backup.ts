import type Ui from './index.ts'
import type Backups from '../backups.ts'
import { SHORTEST, normal } from '../backup.ts'
import {
  colors,
  view,
  text,
  scroll,
  label,
  back,
  button,
  chip,
  primary,
  link,
  input,
  lines,
  redraw
} from './kit.ts'
import type { Content } from './kit.ts'
import style from './style.ts'
import FolderForm from './backup-folder.ts'
import { titleBar } from './radio.ts'

// Why it didn't work, in words. The rest is the disk's or Android's.
const WHY: Record<string, string> = {
  NOT_A_BACKUP: "that file isn't an ekho backup.",
  NEWER: 'a newer ekho made this backup. update ekho, then try again.',
  WRONG_PASSPHRASE: "that passphrase doesn't open it, or the file is damaged. nothing was changed.",
  NO_KEY: 'this backup has no key to your secrets. try another.',
  SECRETS_LOCKED: 'your secrets go in it too, so it needs your fingerprint or screen lock.',
  NOT_HERE: 'pick a folder on this phone.',
  NO_FOLDER: "the folder isn't there any more, or ekho may not write to it. pick it again.",
  NOT_WHOLE: "it wasn't whole once saved. the ones before are still there.",
  NOT_SAVED: "ekho couldn't save its settings, so it isn't on. try again.",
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
  folder: FolderForm

  _back: any
  _body: any
  // Built once, so typing survives a redraw.
  _words: any
  // The words we put there, to change while nobody has.
  _given: string
  _short: boolean
  // The words are shown: only once asked for, as whoever sees them can open it.
  _seen: boolean
  // They're on the clipboard for a minute, as a secret is.
  _copied: boolean
  // The one last shown as made, and the one that's done with: the page is for
  // making another then.
  _saw: string | null
  _past: string | null
  // What's on it, as `Backups.shown` says.
  _shown: string | null

  constructor(ui: Ui) {
    this.ui = ui
    this.form = new RestoreForm(ui)
    this.folder = new FolderForm(ui)
    this._back = back(() => this.ui.back())
    this._body = scroll({ padding: 18, gap: 10 })
    this._words = phrase('a passphrase')
    this._given = ''
    this._short = false
    this._seen = false
    this._copied = false
    this._saw = null
    this._past = null
    this._shown = null
    this.root = view({ flex: 1 }, [titleBar(this._back, 'backup'), this._body])
  }

  render(): void {
    const backups = this.ui.backups!
    this._back.style = { ...this._back.style, display: this.ui.compact ? 'flex' : 'none' }
    if (this._words.value === this._given) this._words.value = this._given = backups.suggestion()
    const older = this.ui.secrets?.older === true
    const now = [this._seen, this._short, this._copied, this._past, keyless(this.ui), older]
    const folder = this.ui.backupFolder === null ? null : this.folder
    const shown = [backups.shown, ...now, least(this.ui), folder?.shown].join()
    if (shown === this._shown) return
    this._shown = shown
    redraw(this._body.content, [this._words, this.form.root, this.folder.root], (content) =>
      this._draw(content, backups, folder)
    )
  }

  _draw(content: Content, backups: Backups, folder: FolderForm | null): void {
    // One that's ready is all there is to do.
    if (backups.restoring !== 'ready') {
      if (folder !== null) {
        folder.render()
        content.appendChild(folder.root)
        if (folder.asking) return
        content.appendChild(label('back up now'))
      }
      this._make(content, backups)
    }
    if (!backups.picks) return
    content.appendChild(label('restore a backup'))
    this.form.render(backups)
    content.appendChild(this.form.root)
  }

  _make(content: Content, backups: Backups): void {
    const add = (node: any) => content.appendChild(node)
    if (backups.made !== this._past) return this._made(add, backups)
    add(
      note(
        'your contacts, chats, notes, settings and keys in one locked file, for another phone or after removing ekho.'
      )
    )
    if (this._seen) {
      add(label('the words that open it'))
      add(this._words)
      add(
        this._beside([
          link('other words', () => {
            backups.another()
            this._words.value = this._given = backups.suggested
          })
        ])
      )
      if (this._copied) add(note(this.ui.secrets === null ? 'copied.' : COPIED))
      add(
        note(
          'write them down, or type your own. without them nobody can open the backup, and nobody can reset them.'
        )
      )
    } else {
      add(note('some words open it. ' + SEEN))
    }
    this._lacking(add)
    if (backups.making) add(note('backing up…', colors.muted))
    else if (this._seen) add(button('back up', () => this.make(), primary()))
    else add(button('show the words', () => this._show(true), primary()))
    if (this._short) add(note('use at least ' + least(this.ui) + ' characters.', colors.failed))
    else if (backups.failed !== null) {
      add(note("couldn't back up: " + why(backups.failed), colors.failed))
    }
    if (backups.made !== null && !backups.making) {
      add(link('the last one you made', () => this._turn(null)))
    }
  }

  // One made: where it is, and its words for whoever hasn't written them down.
  _made(add: (node: any) => void, backups: Backups): void {
    const made = (this._saw = backups.made!)
    add(note('saved in your downloads: ' + made, colors.accent, [made]))
    add(note('move it somewhere other than this phone, such as your computer.'))
    this._lacking(add)
    if (backups.lacking && !keyless(this.ui)) add(note(NOT_NOW))
    if (this._seen) {
      add(label('the words that open it'))
      add(text(backups.opens!, { ...style.group.box(), padding: 14, color: colors.text }))
      add(this._beside([]))
      if (this._copied) add(note(this.ui.secrets === null ? 'copied.' : COPIED))
    } else {
      add(note("the words you saw open it. if you haven't written them down, do it now. " + SEEN))
      add(button('show the words', () => this._show(true), chip(colors.accent)))
    }
    add(link('make another', () => this._turn(made)))
  }

  // What can be done with the words, under them.
  _beside(more: any[]): any {
    const { made, opens } = this.ui.backups!
    const last = made !== this._past
    return view({ flexDirection: 'row', gap: 18 }, [
      link('copy', () => this._copy(last ? opens! : this._words.value)),
      ...more,
      link('hide', () => this._show(false))
    ])
  }

  // What this one can't open.
  _lacking(add: (node: any) => void): void {
    if (keyless(this.ui)) add(note(LACKS))
    else if (this.ui.secrets?.older === true) add(note(OLDER))
  }

  _show(on: boolean): void {
    this._seen = on
    this._copied = false
    this.render()
  }

  _turn(past: string | null): void {
    this._past = past
    this._show(false)
  }

  // Off the screen, or done with: the words are hidden again.
  hide(): void {
    this._seen = false
    this._copied = false
    this.folder.hide()
  }

  // Off the page: whoever comes back is here to make one, as after setting up
  // secrets or picking a relay.
  left(): void {
    this.hide()
    this.folder.left()
    if (this._saw !== null) this._past = this._saw
    this._saw = null
  }

  // Which one is done with, to build it again in another look.
  kept(): string | null {
    return this.ui.page === 'backup' ? this._past : (this._saw ?? this._past)
  }

  restore(past: string | null): void {
    this._past = past
  }

  _copy(said: string): void {
    this.ui.copyWords(said)
    this._copied = true
    setTimeout(() => {
      this._copied = false
      if (this.ui.page === 'backup') this.render()
    }, 60_000)
    this.render()
  }

  make(): void {
    this._short = normal(this._words.value).length < least(this.ui)
    if (!this._short) {
      this.hide()
      void this.ui.backups!.make(this._words.value)
    }
    this.ui.render()
  }
}

// The fewest characters of a passphrase over secrets.
const LONGER = 24

// Of a passphrase of their own: one that guards secrets is to be longer.
export function least(ui: Ui): number {
  return ui.notes?.guarded === true ? LONGER : SHORTEST
}

// The key to the secrets isn't there to put in one.
export function keyless(ui: Ui): boolean {
  // No lock on this phone to have it from, or it's lost.
  if (ui.secrets === null) return ui.notes?.vault?.open === null
  return ui.secrets.standing === 'gone'
}

export const SEEN =
  'anyone who sees them can open it too, so check that nobody can see your screen first.'

export const COPIED = 'copied. ekho clears it in a minute.'

const LACKS =
  "your secrets can't be opened with this backup: their key isn't on this phone. keep the backup you made before."

const OLDER =
  'some of your secrets are locked with a key from before, which this backup won\'t have. keep the older backup too, or get that key back from it: after this backup, open secrets and tap "get an older key from a backup".'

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
    redraw(this.root, [this._words], (content) => this._draw(content, backups))
  }

  _draw(content: Content, backups: Backups): void {
    const add = (node: any) => content.appendChild(node)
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

export function note(value: string, color = colors.soft, names: string[] = []): any {
  return text(style.say(value, names), { color, fontSize: 12, lineHeight: 18 })
}
