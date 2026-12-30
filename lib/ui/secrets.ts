import native from 'bare-native'
import type Ui from './index.ts'
import type { Secret } from '../secrets.ts'
import { LONGEST, LONGEST_NAME } from '../secrets.ts'
import { length } from '../notes.ts'
import { icon } from './icons.ts'
import { tab } from './gallery.ts'
import { device } from './notes.ts'
import { phrase, why } from './backup.ts'
import style from './style.ts'
import {
  colors,
  view,
  text,
  input,
  scroll,
  button,
  chip,
  primary,
  link,
  press,
  clear,
  back,
  topBar,
  titled,
  heading
} from './kit.ts'

const { Keyboard } = native

const quiet = () => ({ color: colors.accent, fontSize: 16 })

// The two halves of the notes page: one looks like a chat, the other doesn't.
export function halves(ui: Ui, now: 'notes' | 'secrets'): any {
  return view({ flexDirection: 'row' }, [
    tab('notes', now === 'notes', () => ui.swap('notes')),
    tab('secrets', now === 'secrets', () => ui.swap('secrets'))
  ])
}

// `~/notes`, secrets: passwords and codes, by name. A tap on one asks for the
// fingerprint or screen lock, then shows it for half a minute.
export default class SecretsScreen {
  ui: Ui
  root: any

  _find: any
  _name: any
  _words: any
  // The page's parts, each kept as what's in it changes: a field moved while
  // it's typed in would lose the keyboard.
  _top: any
  _finding: any
  _list: any
  _form: any
  _wrong: any
  // The passphrase of a backup picked for the key in it.
  _phrase: any
  _phrased: any
  // The form, and the secret changed on it, or null for a new one.
  _writing: boolean
  _editing: string | null
  // The one shown, and what it says.
  _open: { id: string; words: string } | null
  // Asked for: a second tap waits for the first.
  _asking: boolean
  _said: string | null
  _undo: (() => void) | null
  _hiding: ReturnType<typeof setTimeout> | null
  _saying: ReturnType<typeof setTimeout> | null
  // Goes up as the page is left: what was asked for before isn't shown after.
  _visit: number
  _shown: string

  constructor(ui: Ui) {
    this.ui = ui
    this._find = input('search by name')
    this._find.on('change', () => this.render())
    this._name = input('name, like garage door')
    // As a password, so the keyboard learns nothing from it.
    this._words = input('the secret', { secureTextEntry: true })
    for (const field of [this._name, this._words]) field.on('change', () => this._check())
    this._top = view({ gap: 12 })
    this._finding = view({ display: 'none' }, [this._find])
    this._list = view({ gap: 12 })
    this._wrong = text('', { color: colors.failed, fontSize: 14 })
    this._phrase = phrase('the words you wrote down')
    this._phrased = view({ display: 'none' }, [this._phrase])
    this._form = view({ display: 'none' }, [
      this._name,
      this._words,
      this._wrong,
      words('only the secret is locked, not its name.'),
      view({ flexDirection: 'row', gap: 8 }, [
        button('save', () => this.save(), primary()),
        button(
          'cancel',
          () => {
            this._write(false)
            this.render()
          },
          chip(colors.muted)
        )
      ])
    ])
    const body = scroll({ padding: 18, gap: 12 })
    for (const part of [this._top, this._phrased, this._form, this._finding, this._list]) {
      body.content.appendChild(part)
    }
    this._writing = false
    this._editing = null
    this._open = null
    this._asking = false
    this._said = null
    this._undo = null
    this._hiding = null
    this._saying = null
    this._visit = 0
    this._shown = ''
    this.root = view({ flex: 1 }, [
      topBar([
        back(() => this.ui.goBack()),
        titled(
          heading('notes'),
          text(
            style.say('secrets, behind your screen lock'),
            { color: colors.muted, fontSize: 13 },
            1
          )
        ),
        icon('info', () => this.ui.open('notes-info'))
      ]),
      halves(ui, 'secrets'),
      body
    ])
  }

  // Off the screen: nothing that was open or being written stays.
  left(): void {
    if (this._shown === '') return
    this._visit++
    this._hide()
    this._write(false)
    this._find.value = ''
    this._phrase.value = ''
    this._shown = ''
    // One still being asked for is over, as far as this page goes.
    this._asking = false
    this._saidTimer()
    clear(this._top)
    clear(this._list)
  }

  // ekho is off the screen: shut, but what's being written waits, as it may
  // be copied from elsewhere.
  away(): void {
    if (this._open === null) return
    this._hide()
    this.render()
  }

  // Its views are about to go.
  close(): void {
    this._visit++
    if (this._hiding !== null) clearTimeout(this._hiding)
    this._saidTimer()
  }

  // Out of whatever is open on it: whether anything was.
  dismiss(): boolean {
    if (this._writing) this._write(false)
    else if (this._open !== null) this._hide()
    else return false
    this.render()
    return true
  }

  render(): void {
    const { secrets, backups } = this.ui
    if (secrets === null) return
    if (this._shown === '') secrets.check()
    const { standing } = secrets
    const picking =
      backups !== null && backups.forKey && (backups.restoring !== 'none' || backups.wrong !== null)
    const wanted = this._find.value.trim().toLowerCase()
    const all = secrets.list()
    const found = all.filter(({ name }) => name.toLowerCase().includes(wanted))
    const shown = JSON.stringify([
      standing,
      found,
      all.length,
      this._open?.id,
      this._writing,
      this._editing,
      this._said,
      this._undo !== null,
      secrets.lockable,
      backups === null,
      picking && backups.shown
    ])
    if (shown === this._shown) return
    this._shown = shown

    // Without a backup they work as well: it's asked for once there's one to
    // lose.
    const usable = standing === 'open' || standing === 'unbacked'
    const writing = usable && this._writing && !picking
    clear(this._top)
    const top = (node: any) => this._top.appendChild(node)
    if (this._said !== null) top(this._saidLine())
    this._phrased.style = { display: picking && backups.restoring === 'asking' ? 'flex' : 'none' }
    if (picking) this._picking().forEach(top)
    else if (!usable) this._first(standing).forEach(top)
    else if (!writing) {
      if (standing === 'unbacked') top(this._unbacked(all.length > 0))
      top(button('add a secret', () => this._add(), { ...primary(), alignSelf: 'flex-start' }))
    }
    this._form.style = { display: writing ? 'flex' : 'none', gap: 12 }
    this._finding.style = { display: !writing && all.length > FEW ? 'flex' : 'none' }
    clear(this._list)
    if (writing) return
    const add = (node: any) => this._list.appendChild(node)
    if (all.length > 0 && found.length === 0) add(words('nothing found'))
    for (const secret of found) add(this._row(secret, usable))
    // They're locked to the key in use then, so a backup has that one first.
    if (standing === 'open' && !picking && backups?.picks && secrets.older) {
      add(link('get an older key from a backup', () => this._pick(), quiet()))
    }
  }

  _locks(why: string): any[] {
    const open = this.ui.actions.phoneSettings
    return [
      words(why),
      ...(open ? [button('set a screen lock', () => open('lock'), primary())] : [])
    ]
  }

  // What's left to do before there can be any.
  _first(standing: string): any[] {
    const { secrets, backups } = this.ui
    if (standing === 'lockless') {
      return this._locks('set a screen lock on your ' + device() + ' first.')
    }
    if (standing === 'new') {
      return [
        words('passwords, codes, keys. each opens with your fingerprint or screen lock.'),
        button('lock them with my screen lock', () => void this._setUp(), primary())
      ]
    }
    if (standing === 'restored') {
      return [
        words('these came with your backup. lock them on this ' + device() + ' to use them.'),
        button('lock them with my screen lock', () => void this._setUp(), primary())
      ]
    }
    const some = secrets!.list().length > 0
    const { backed } = this.ui.notes!.vault ?? { backed: false }
    // Some may be locked with a key from before, which a backup may have.
    const maybe = some && (backed || secrets!.older)
    return [
      words(
        "the key to your secrets isn't on this " +
          device() +
          '. taking the screen lock off deletes it.' +
          (!some
            ? ''
            : backed
              ? ' an older backup still has it.'
              : maybe
                ? ' no backup has it, though one may open the older ones.'
                : " no backup has it, so these can't be recovered.")
      ),
      ...(!secrets!.lockable
        ? this._locks('set a screen lock again first.')
        : [
            ...(maybe && backups?.picks
              ? [button('get it from a backup', () => this._pick(), primary())]
              : []),
            link(
              some ? 'start with a new key. these stay shut' : 'start with a new key',
              () => void this._setUp(),
              quiet()
            )
          ])
    ]
  }

  // Locked to this device alone: said once there's something to lose, with the
  // way to keep it.
  _unbacked(some: boolean): any {
    const says =
      'locked to this ' +
      device() +
      '. if you lose it, or take its screen lock off, only a backup opens them.'
    if (!some) return words(says)
    return view({ ...style.group.box(), padding: 14, gap: 10 }, [
      words(says),
      this.ui.backups === null
        ? words("ekho can't make one here.")
        : button('make a backup', () => this.ui.open('backup'), {
            ...chip(colors.accent),
            alignSelf: 'flex-start'
          })
    ])
  }

  // A backup picked for the key in it, and its passphrase.
  _picking(): any[] {
    const backups = this.ui.backups!
    const { restoring, wrong } = backups
    if (restoring === 'copying' || restoring === 'opening') return [words('opening it…')]
    return [
      words('only the key is restored. nothing else changes.'),
      ...(wrong === null ? [] : [words(why(wrong))]),
      view({ flexDirection: 'row', gap: 8 }, [
        restoring === 'asking'
          ? button('get the key', () => void this._recover(), primary())
          : button('choose another', () => this._pick(), primary()),
        button('cancel', () => backups.cancel(), chip(colors.muted))
      ])
    ]
  }

  _pick(): void {
    this._phrase.value = ''
    void this.ui.backups!.choose({ forKey: true })
  }

  async _recover(): Promise<void> {
    await this._waited(async () => {
      const { secrets, backups, notes } = this.ui
      const held = notes!.vault?.public ?? null
      const key = await backups!.key(this._phrase.value)
      if (key === null || !(await secrets!.recover(key))) return
      const older = held !== null && held !== key.public && notes!.vault!.public === held
      backups!.cancel()
      this._phrase.value = ''
      this._say('the key is back.' + (older ? ' make a new backup, so it opens these too.' : ''))
    })
  }

  _row(secret: Secret, usable: boolean): any {
    const open = this._open?.id === secret.id ? this._open : null
    const can = usable && secret.opens
    return view({ ...style.group.box(), padding: 14, gap: 10 }, [
      press(
        view({ gap: 3, cursor: can ? 'pointer' : 'default' }, [
          text(secret.name, { color: colors.text, fontSize: 17, fontWeight: '600' }, 1),
          text(
            open !== null
              ? open.words
              : can
                ? style.say('tap to open')
                : style.say(secret.opens ? 'locked' : 'locked with a key from before'),
            open !== null
              ? { color: colors.text, fontSize: 17, lineHeight: 24 }
              : { color: colors.muted, fontSize: 14 }
          )
        ]),
        () => {
          if (open !== null) this._hide()
          else if (can) void this._ask(secret.id)
          this.render()
        }
      ),
      // One no key here opens can still go.
      ...(open === null
        ? secret.opens
          ? []
          : [link('delete', () => this._remove(secret), { ...quiet(), alignSelf: 'flex-start' })]
        : [
            view({ flexDirection: 'row', alignItems: 'center', gap: 18 }, [
              button('copy', () => this._copy(open.words), primary()),
              link('edit', () => this._edit(secret, open.words), quiet()),
              link('delete', () => this._remove(secret), quiet())
            ])
          ])
    ])
  }

  // What's wrong with what's typed, said as it's typed: whether it can be saved.
  _check(): boolean {
    const name = this._name.value.trim()
    const secret = this._words.value.trim()
    let wrong = ''
    if (length(name) > LONGEST_NAME) wrong = 'that name is too long.'
    if (length(secret) > LONGEST) wrong = 'that is too long for a secret.'
    this._wrong.text = style.say(wrong)
    return name !== '' && secret !== '' && wrong === ''
  }

  save(): void {
    if (!this._check()) return
    const { secrets, notes } = this.ui
    // Locked to a key that's gone, it would open for nobody.
    secrets!.check()
    if (!['open', 'unbacked'].includes(secrets!.standing)) return this.render()
    const name = this._name.value.trim()
    const secret = this._words.value.trim()
    if (this._editing !== null && secrets!.get(this._editing) !== null) {
      secrets!.edit(this._editing, name, secret)
    } else if (notes!.full) {
      return this._say('your notes are full. delete some to add one.')
    } else {
      secrets!.add(name, secret)
    }
    this._write(false)
    Keyboard.dismiss()
    this._say('saved')
  }

  _add(): void {
    this._hide()
    this._write(true)
    this.render()
    this._name.focus()
  }

  _edit(secret: Secret, said: string): void {
    this._hide()
    this._write(true)
    this._editing = secret.id
    this._name.value = secret.name
    this._words.value = said
    this.render()
  }

  // The form opened or closed, empty either way.
  _write(on: boolean): void {
    this._writing = on
    this._editing = null
    this._name.value = ''
    this._words.value = ''
    this._wrong.text = ''
  }

  _remove(secret: Secret): void {
    this._hide()
    const { secrets } = this.ui
    const gone = secrets!.remove(secret.id)
    this._say('secret deleted', () => secrets!.putBack(gone))
  }

  _copy(said: string): void {
    this.ui.secrets!.copy(said)
    this._say('copied. clears in a minute.')
  }

  async _setUp(): Promise<void> {
    await this._waited(async () => {
      await this.ui.secrets!.setUp()
    })
  }

  async _ask(id: string): Promise<void> {
    this._hide()
    const visit = this._visit
    await this._waited(async () => {
      const said = await this.ui.secrets!.read(id)
      if (said === null || visit !== this._visit) return
      this._open = { id, words: said }
      this._hiding = setTimeout(() => {
        this._hide()
        this.render()
      }, SHOWN)
    })
  }

  async _waited(fn: () => Promise<void>): Promise<void> {
    if (this._asking) return
    this._asking = true
    const visit = this._visit
    try {
      await fn()
    } catch (err) {
      const { code = '', message } = err as { code?: string; message: string }
      console.warn('secrets: ' + message)
      if (visit !== this._visit) return
      // GONE shows as where they stand; REFUSED is in Android's own words.
      const said = code === 'REFUSED' ? message : (WHY[code] ?? WHY.FAILED)
      if (code !== 'GONE') this._say(said)
    } finally {
      if (visit === this._visit) this._asking = false
    }
    if (visit === this._visit) this.render()
  }

  _hide(): void {
    if (this._hiding !== null) clearTimeout(this._hiding)
    this._hiding = null
    this._open = null
  }

  // A line at the top for a while, with a way to undo it if there is one.
  _say(said: string, undo: (() => void) | null = null): void {
    this._saidTimer()
    this._said = said
    this._undo = undo
    this._saying = setTimeout(
      () => {
        this._saidTimer()
        this.render()
      },
      undo === null && said.length < 50 ? 4000 : 8000
    )
    this.render()
  }

  _saidTimer(): void {
    if (this._saying !== null) clearTimeout(this._saying)
    this._saying = null
    this._said = null
    this._undo = null
  }

  _saidLine(): any {
    const undo = this._undo
    return view({ flexDirection: 'row', alignItems: 'center', gap: 12 }, [
      text(style.say(this._said!), { color: colors.soft, fontSize: 15, flex: 1 }),
      ...(undo === null
        ? []
        : [
            link(
              'undo',
              () => {
                this._saidTimer()
                undo()
                this.render()
              },
              { color: colors.accent, fontWeight: '600', fontSize: 16 }
            )
          ])
    ])
  }
}

function words(value: string): any {
  return text(style.say(value), { color: colors.soft, fontSize: 16, lineHeight: 23 })
}

// Why it didn't work, in words.
const WHY: Record<string, string> = {
  FAILED: "your phone's lock didn't answer. try again.",
  DAMAGED: "can't open this one. it has changed since it was saved.",
  UNBACKED: 'back up the key you use now first, then get the older one.',
  OTHER_KEY: 'that backup opens none of these. try another.'
}

// How long one shows, in ms.
const SHOWN = 30_000
// More than this many, and there's a search.
const FEW = 6
