import type Ui from './index.ts'
import { normal, suggest } from '../backup.ts'
import type BackupFolder from '../backup-folder.ts'
import {
  colors,
  view,
  text,
  label,
  button,
  chip,
  primary,
  press,
  link,
  ago,
  redraw
} from './kit.ts'
import type { Content } from './kit.ts'
import { COPIED, SEEN, keyless, least, note, phrase, why } from './backup.ts'
import style from './style.ts'

type Step = 'words' | 'check' | 'on' | 'test'

// Backups saved by themselves, on the backup page: a folder is picked, its
// words are written down and typed back, as ekho can't show them again; from
// then on, how the newest one is.
export default class FolderForm {
  ui: Ui
  root: any

  step: Step
  // A passphrase to use, or as they changed it.
  _words: any
  // The same typed again from paper.
  _typed: any
  _seen: boolean
  _copied: boolean
  // What to say of the words typed.
  _said: string | null

  constructor(ui: Ui) {
    this.ui = ui
    this.root = view({ gap: 10 })
    this.step = 'on'
    this._words = phrase('a passphrase')
    this._typed = phrase('the words you wrote down')
    this._seen = false
    this._copied = false
    this._said = null
  }

  // In the middle of turning it on: nothing else is on the page.
  get asking(): boolean {
    return this.step === 'words' || this.step === 'check'
  }

  // All of it a render shows.
  get shown(): string {
    const { step, _seen, _copied, _said } = this
    const age = this._age()
    return JSON.stringify([this.ui.backupFolder!.shown, step, _seen, _copied, _said, age])
  }

  render(): void {
    const folder = this.ui.backupFolder!
    redraw(this.root, [this._words, this._typed], (content) => this._draw(content, folder))
  }

  _draw(content: Content, folder: BackupFolder): void {
    const add = (node: any) => content.appendChild(node)
    add(note(this._age(), colors.text))
    if (!folder.picks) return
    add(label('back up by itself'))
    if (this.step === 'words') this._write(add, folder)
    else if (this.step === 'check') this._check(add, folder)
    else if (folder.folder === null) {
      add(
        note('once a day, to a folder you pick. each one is locked with words that only you have.')
      )
      add(button('pick a folder', () => void this._pick(), chip(colors.accent)))
      this._failed(add, folder)
    } else this._on(add, folder)
  }

  // How old the newest one is, made either way.
  _age(): string {
    const { newest } = this.ui.backupFolder!
    return newest === null ? 'no backup yet.' : 'last backup: ' + ago(this._since(newest)) + '.'
  }

  _since(at: number): number {
    return Math.max(0, Date.now() - at)
  }

  // The words, once asked for.
  _write(add: (node: any) => void, folder: BackupFolder): void {
    this._where(add, folder.picked ?? folder.folder!)
    if (this._seen) {
      add(label('the words that open them'))
      add(this._words)
      add(
        view({ flexDirection: 'row', gap: 18 }, [
          link('copy', () => this._copy()),
          link('other words', () => {
            this._words.value = this._new()
          }),
          link('hide', () => this._show(false))
        ])
      )
      if (this._copied) add(note(this.ui.secrets === null ? 'copied.' : COPIED))
      add(
        note(
          "write them down, or type your own. ekho doesn't keep them, so it can't show them again, and nobody can reset them."
        )
      )
      add(button('i have them on paper', () => this._written(), primary()))
    } else {
      add(note('some words open your backups. ' + SEEN))
      add(button('show the words', () => this._show(true), primary()))
    }
    this._say(add)
    add(link('cancel', () => this.cancel()))
  }

  // Typed back from the paper.
  _check(add: (node: any) => void, folder: BackupFolder): void {
    this._where(add, folder.picked ?? folder.folder!)
    add(label('type them from your paper'))
    add(this._typed)
    if (folder.busy) add(note('saving the first one…', colors.muted))
    else {
      add(button('turn on', () => void this._turnOn(), primary()))
      this._say(add)
      this._failed(add, folder)
      add(
        view({ flexDirection: 'row', gap: 18 }, [
          link('see the words again', () => this._to('words')),
          link('cancel', () => this.cancel())
        ])
      )
    }
  }

  _on(add: (node: any) => void, folder: BackupFolder): void {
    this._where(add, folder.folder!)
    add(note('once a day while ekho runs. the newest seven stay there.'))
    this._failed(add, folder)
    if (folder.lacking) add(note(keyless(this.ui) ? KEYLESS : LACKING))
    if (folder.busy) {
      add(note('backing up…', colors.muted))
      return
    }
    if (this.step === 'test') {
      add(label('the words you wrote down'))
      add(this._typed)
      add(button('check them', () => void this._test(), chip(colors.accent)))
    }
    this._say(add)
    add(
      view({ flexDirection: 'row', flexWrap: 'wrap', columnGap: 18 }, [
        link('save one now', () => void folder.saveNow()),
        ...(this.step === 'test' ? [] : [link('check my words', () => this._to('test'))]),
        link('new words', () => this._to('words')),
        link('another folder', () => void this._pick()),
        link('turn off', () => folder.turnOff())
      ])
    )
  }

  _where(add: (node: any) => void, { name, here }: { name: string; here: boolean }): void {
    add(note('in ' + name, colors.accent, [name]))
    if (here) {
      add(
        note(
          'this folder is on this phone. have it copied to your computer too, as a lost phone takes it along.'
        )
      )
    }
  }

  _say(add: (node: any) => void): void {
    if (this._said !== null) add(note(this._said))
  }

  _failed(add: (node: any) => void, { state }: BackupFolder): void {
    if (state.failed === null) return
    add(note("couldn't back up: " + why(state.failed.why), colors.failed))
  }

  async _pick(): Promise<void> {
    const folder = this.ui.backupFolder!
    await folder.pick()
    if (folder.picked !== null) this._to('words')
  }

  _to(step: Step): void {
    // New ones each time it's begun, never those it was on with.
    if (step === 'words' && !this.asking) this._words.value = this._new()
    this.step = step
    this._typed.value = ''
    this.hide()
    this.ui.render()
  }

  _new(): string {
    return suggest(this.ui.notes?.guarded === true ? 12 : 8)
  }

  _written(): void {
    const few = least(this.ui)
    if (normal(this._words.value).length >= few) return this._to('check')
    this._said = 'use at least ' + few + ' characters.'
    this.ui.render()
  }

  async _turnOn(): Promise<void> {
    if (normal(this._typed.value) !== normal(this._words.value)) {
      this._said = "those aren't the same words."
      return this.ui.render()
    }
    this._said = null
    if (!(await this.ui.backupFolder!.turnOn(this._words.value))) return
    this._words.value = ''
    this._to('on')
  }

  async _test(): Promise<void> {
    let right = false
    try {
      right = await this.ui.backupFolder!.opensWith(this._typed.value)
    } catch (err) {
      this._said = "couldn't check them: " + (err as Error).message
      return this.ui.render()
    }
    if (this.step !== 'test') return
    this._to(right ? 'on' : 'test')
    this._said = right
      ? 'those words open them.'
      : "those words don't open them. if you've lost them, tap new words."
    this.ui.render()
  }

  _show(on: boolean): void {
    this.hide()
    this._seen = on
    this.ui.render()
  }

  _copy(): void {
    this.ui.copyWords(this._words.value)
    this._copied = true
    setTimeout(() => {
      this._copied = false
      if (this.ui.page === 'backup') this.ui.render()
    }, 60_000)
    this.ui.render()
  }

  // Off the screen: the words are hidden again.
  hide(): void {
    this._seen = false
    this._copied = false
    this._said = null
  }

  cancel(): void {
    this.ui.backupFolder!.drop()
    this._words.value = ''
    this._to('on')
  }

  // Off the page: turning it on starts over.
  left(): void {
    this.hide()
    if (this.step === 'on' || this.ui.backupFolder?.busy) return
    this.step = 'on'
    this._words.value = this._typed.value = ''
    this.ui.backupFolder?.drop()
  }
}

const LACKING = "your secrets can't be opened with these yet. tap new words, and they can."

const KEYLESS =
  "your secrets can't be opened with these: their key isn't on this phone. those made before stay in the folder. open secrets to get the key back from one."

// One line over your chats, once none could be saved for a week.
export function staleLine(ui: Ui, days: number): any {
  const words = 'no backup for ' + days + ' days ›'
  return press(
    view({ ...style.panel(), paddingVertical: 10, cursor: 'pointer' }, [
      text(style.say(words), { color: colors.text, fontSize: 13 }, 1)
    ]),
    () => ui.open('backup')
  )
}
