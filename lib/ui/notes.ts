import native from 'bare-native'
import type Ui from './index.ts'
import type { Note } from '../notes.ts'
import { LONGEST, length } from '../notes.ts'
import { links, parts, site } from '../links.ts'
import { shared } from '../shared.ts'
import Composer from './composer.ts'
import { icon, labelled } from './icons.ts'
import { wrapped } from './thread.ts'
import { halves } from './secrets.ts'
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
  detach,
  back,
  topBar,
  titled,
  Reads,
  crumbs,
  clock,
  when,
  dayIndex,
  font
} from './kit.ts'

const { Clipboard, TextFragment } = native

// What's typed and not saved, through a change of look.
export interface Writing {
  text: string
  editing: string | null
  // A new note put aside while another is changed.
  aside: string
}

// `~/notes`: what you write to yourself, like a chat with nobody else in it,
// the newest at the end. A tap on a note is the way to copy, change or delete
// it, or to share it with a chat, where SEND still decides.
export default class NotesScreen {
  ui: Ui
  root: any
  searching: boolean

  _halves: any
  _where: any
  _find: any
  _finding: any
  _list: any
  _more: any
  _said: any
  _composer: Composer
  _input: any
  _above: any
  _full: any
  // The note being changed, and the one tapped, by id.
  _editing: string | null
  _aside: string
  _open: string | null
  _page: number
  // Each note's view by what it shows, reused so one saved draws its own only.
  _rows: Map<string, any>
  _perLine: number
  _viewHeight: number
  _tries: number
  _timer: ReturnType<typeof setTimeout> | null
  // Since when the relay has lacked some, and which one had them all before.
  _late: number | null
  _copied: string | null
  _undo: ReturnType<typeof setTimeout> | null

  constructor(ui: Ui) {
    this.ui = ui
    this.searching = false
    this._where = text('', { color: colors.muted, fontSize: 11 }, 1)
    this._find = input('search your notes')
    this._find.on('change', () => {
      this._page = PAGE
      this.render()
      this.toEnd()
    })
    this._finding = view({ display: 'none' }, [this._find])
    this._list = scroll({ padding: PADDING, gap: 10 })
    this._more = link('show earlier', () => this._earlier(), {
      color: colors.accent,
      textAlign: 'center'
    })
    this._said = view({ display: 'none' })
    this._editing = null
    this._aside = ''
    this._open = null
    this._page = PAGE
    this._rows = new Map()
    this._perLine = 0
    this._viewHeight = 0
    this._tries = 0
    this._timer = null
    this._late = null
    this._copied = null
    this._undo = null

    this._input = input('write a note', { multiline: true })
    this._input.autoCorrect = true
    this._input.autoCapitalize = 'sentences'
    // The composer's top line lights instead.
    this._input.focusRing = false
    this._input.on('change', () => this._typed())
    this._input.on('layout', ({ width }: { width: number }) => {
      this._perLine = Math.max(1, Math.floor((width - LEFT - RIGHT) / (SIZE * CHAR)))
      this._grow()
    })
    this._composer = new Composer(
      this._input,
      () => this.save(),
      () => this._done(),
      () => {},
      'save'
    )
    this._full = text('', { color: colors.failed, fontSize: 12 })
    this._above = view({ display: 'none' }, [
      text(style.say('changing a note'), { color: colors.soft, fontSize: 13, flex: 1 }),
      link('cancel', () => this._done(), { color: colors.accent })
    ])
    this._composer.above.appendChild(this._above)
    this._composer.above.appendChild(this._full)
    const reads = new Reads(() => this.ui.open('notes-info'))
    reads.show(true, 'only you')

    this._list.on('layout', ({ height }: { height: number }) => (this._viewHeight = height))
    // Secrets are only where a screen lock keeps them.
    this._halves = view({ display: ui.secrets === null ? 'none' : 'flex' }, [halves(ui, 'notes')])
    this.root = view({ flex: 1 }, [
      topBar([
        back(() => this.ui.goBack()),
        press(titled(crumbs('~/', 'notes'), this._where), () => this.ui.open('notes-info')),
        reads.root,
        icon('search', () => this.search(!this.searching)),
        icon('info', () => this.ui.open('notes-info'))
      ]),
      this._halves,
      this._finding,
      this._list,
      this._said,
      this._composer.root
    ])
    this._typed()
  }

  // Opened anew: at the newest, with what was being written still there.
  opened(): void {
    this._open = null
    this._page = PAGE
    this._searchable(false)
    this.toEnd()
  }

  // Its views are about to go.
  close(): void {
    if (this._timer !== null) clearTimeout(this._timer)
    if (this._undo !== null) clearTimeout(this._undo)
  }

  kept(): Writing {
    return { text: this._input.value, editing: this._editing, aside: this._aside }
  }

  restore(writing: Writing): void {
    this._aside = writing.aside
    this._fill(writing.text, writing.editing)
  }

  // Words from another app, after the new note being written, never in one
  // that's being changed.
  addWords(words: string): void {
    const typed = (this._editing === null ? this._input.value : this._aside).trimEnd()
    const all = typed === '' ? words : typed + '\n' + words
    if (this._editing === null) return this._fill(all, null)
    this._aside = all
    this._say('kept for after this change')
  }

  // Out of whatever is open on it: whether anything was.
  dismiss(): boolean {
    if (this._open !== null) this._open = null
    else if (this._editing !== null) this._done()
    else if (this.searching) this._searchable(false)
    else return false
    this.render()
    return true
  }

  search(on: boolean): void {
    this._searchable(on)
    this._open = null
    this.render()
    this.toEnd()
    if (on) this._find.focus()
  }

  _searchable(on: boolean): void {
    this.searching = on
    if (!on) this._find.value = ''
    this._finding.style = {
      display: on ? 'flex' : 'none',
      paddingHorizontal: PADDING,
      paddingTop: 12
    }
  }

  save(): void {
    const notes = this.ui.notes!
    const words = this._input.value.trim()
    if (words === '' || length(words) > LONGEST) return
    const editing = this._editing === null ? null : notes.get(this._editing)
    if (editing === null && notes.full) {
      this._full.text = style.say('no more notes fit. delete some to write more.')
      return
    }
    if (editing === null) notes.add(words)
    else if (editing.text !== words) notes.edit(editing.id, words)
    this._done()
    this._open = null
    if (editing === null) this._searchable(false)
    this.render()
    if (editing === null) this.toEnd()
  }

  render(): void {
    const { notes } = this.ui
    if (notes === null) return
    this._halves.style = { display: this.ui.secrets === null ? 'none' : 'flex' }
    this._renderWhere()
    const words = this._find.value.trim()
    const found = this.searching && words !== '' ? notes.find(words) : notes.list()
    const now = notes.now()

    const rows = new Map<string, any>()
    const row = (key: string, make: () => any) => rows.set(key, this._rows.get(key) ?? make())
    if (found.length === 0) {
      row('none' + (words !== ''), () => empty(words === '' ? NONE : 'nothing found'))
    }
    for (const note of found.slice(-this._page)) {
      const open = note.id === this._open
      const time = said(note, now)
      row([note.id, note.text, time, open].join('\u0000'), () => this._note(note, time, open))
    }
    // At the end, where the page opens.
    if (notes.astray && !this.searching) row('astray', () => this._astray())
    this._rows = rows
    const more = found.length > this._page
    this._place([...(more ? [this._more] : []), ...rows.values()])
  }

  // Where they are, in a few words. One just written doesn't change them: it
  // takes a moment to be copied.
  _renderWhere(): void {
    const { notes } = this.ui
    const waiting = notes!.waiting
    if (waiting === 0) {
      this._late = null
      this._copied = notes!.backed ? notes!.relay : null
    }
    if (waiting > 0 && this._late === null) {
      this._late = Date.now()
      setTimeout(() => this.ui.schedule(), PATIENCE)
    }
    const late = this._late !== null && Date.now() - this._late >= PATIENCE
    if (late) this._copied = null
    let where = this._copied === notes!.relay ? 'copied to your relay' : 'copying to your relay'
    if (late) where = waiting + ' waiting for your relay'
    if (waiting > 0 && notes!.refusal !== null) where = "your relay won't take them"
    if (notes!.relay === null || !notes!.backed) where = 'only on this ' + device()
    else if (!this.ui.setup.relays.includes(notes!.relay)) {
      where = 'not copied now: the relay was removed'
    }
    this._where.text = style.say(where)
  }

  // Come from a backup made before a relay was picked: they may be there.
  _astray(): any {
    return view({ gap: 8 }, [
      empty('were your notes copied to a relay before? pick the same one to get them back.'),
      view({ flexDirection: 'row', gap: 18, alignItems: 'center' }, [
        button('pick the relay', () => this.ui.open('notes-info'), primary()),
        link('they were not', () => this.ui.notes!.settle(), { color: colors.accent, fontSize: 14 })
      ])
    ])
  }

  _note(note: Note, time: string, open: boolean): any {
    const look = style.message
    const urls = links(note.text)
    const words = open ? note.text : start(note.text)
    const body = text('', { color: colors.text, fontSize: look.size, lineHeight: look.line })
    for (const { text: part, url } of parts(words)) {
      const fragment = new TextFragment(part)
      if (url !== null) fragment.style = { color: colors.accent, textDecorationLine: 'underline' }
      body.appendChild(fragment)
    }
    const small = { color: colors.muted, fontSize: 11 }
    const bubble = press(
      view({ ...look.box(true, open, false), alignSelf: 'flex-end', cursor: 'pointer' }, [
        body,
        ...(words === note.text
          ? []
          : [text(style.say('show all'), { color: colors.accent, fontSize: 13 })])
      ]),
      () => {
        this._open = open ? null : note.id
        this.render()
      }
    )
    const beside = { width: 56 }
    return view({ alignItems: 'flex-end', gap: 4, paddingLeft: 40 }, [
      ...(note.from === undefined ? [] : [text(style.say('from', []) + ' ' + note.from, small, 1)]),
      bubble,
      text(style.say(time), small),
      ...(open
        ? [
            view({ flexDirection: 'row', alignItems: 'center', gap: 4 }, [
              labelled('delete', 'delete', () => this._remove(note), beside),
              labelled('edit', 'edit', () => this._edit(note), beside),
              labelled('share', 'share', () => this._share(note), beside),
              button('copy', () => this._copy(note), primary())
            ]),
            ...[...new Set(urls)].slice(0, 3).map((url) =>
              button('open ' + site(url), () => this.ui.actions.openUrl(url), {
                ...chip(colors.soft),
                alignSelf: 'flex-end',
                names: [site(url)]
              })
            )
          ]
        : [])
    ])
  }

  _copy(note: Note): void {
    Clipboard.setString(note.text)
    this._open = null
    this.render()
    this._say('copied')
  }

  // To pick a chat for it: it goes in that chat's message box, and SEND decides.
  _share(note: Note): void {
    this._open = null
    this.ui.receive({ ...shared({ text: note.text, files: [], left: 0 }, never), note: true })
  }

  _edit(note: Note): void {
    this._open = null
    if (this._editing === null) this._aside = this._input.value
    this._fill(note.text, note.id)
    this.render()
    this._input.focus()
  }

  _remove(note: Note): void {
    const notes = this.ui.notes!
    this._open = null
    if (this._editing === note.id) this._done()
    const gone = notes.remove(note.id)
    this.render()
    this._say('note deleted', () => notes.putBack(gone))
  }

  // A line over the box for a while, with a way to undo it if there is one.
  _say(words: string, undo: (() => void) | null = null): void {
    if (this._undo !== null) clearTimeout(this._undo)
    clear(this._said)
    this._said.style = {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: PADDING,
      paddingVertical: 8,
      backgroundColor: colors.panel
    }
    this._said.appendChild(text(style.say(words), { color: colors.soft, fontSize: 13, flex: 1 }))
    const done = () => {
      this._undo = null
      this._said.style = { display: 'none' }
    }
    if (undo !== null) {
      this._said.appendChild(
        link(
          'undo',
          () => {
            if (this._undo !== null) clearTimeout(this._undo)
            done()
            undo()
            this.render()
          },
          { color: colors.accent, fontWeight: 'bold', fontSize: 14 }
        )
      )
    }
    this._undo = setTimeout(done, undo === null ? 2000 : UNDO)
  }

  // Out of what was written or changed, back to the new note put aside.
  _done(): void {
    const aside = this._aside
    this._aside = ''
    this._fill(aside, null)
  }

  _fill(words: string, editing: string | null): void {
    this._editing = editing
    this._input.value = words
    this._above.style = {
      display: editing === null ? 'none' : 'flex',
      flexDirection: 'row',
      alignItems: 'center',
      paddingTop: 4
    }
    this._typed()
  }

  _typed(): void {
    const value = this._input.value
    const used = length(value.trim())
    const over = used > LONGEST
    this._full.text = over ? style.say('too long for one note: split it in two.') : ''
    this._composer.setClear(value !== '')
    this._composer.setMeter(used, LONGEST, over ? colors.failed : colors.accent)
    this._composer.setSend(used > 0 && !over, colors.accent)
    this._grow()
  }

  // As tall as what's in it, up to a few lines.
  _grow(): void {
    const lines = this._perLine === 0 ? 1 : wrapped(this._input.value, this._perLine)
    this._input.style = {
      fontFamily: font(),
      color: colors.text,
      fontSize: SIZE,
      paddingLeft: LEFT,
      paddingRight: RIGHT,
      paddingVertical: PAD,
      height: Math.min(MOST_LINES, lines) * LINE + 2 * PAD
    }
    this._composer.setRoom(this._input.value !== '' && lines > 1)
  }

  _earlier(): void {
    this._page += PAGE
    this.render()
  }

  // The list's children made `wanted`, touching only what differs.
  _place(wanted: any[]): void {
    const { content } = this._list
    const keep = new Set(wanted)
    for (const child of [...content.children]) {
      if (keep.has(child)) continue
      if (child === this._more) detach(child)
      else child.destroy()
    }
    wanted.forEach((node, i) => {
      if (content.children[i] !== node) content.insertChild(node, i)
    })
  }

  // To the newest: tried again for a moment, until it's laid out.
  toEnd(): void {
    if (this._timer !== null) clearTimeout(this._timer)
    this._tries = 20
    this._chase()
  }

  _chase(): void {
    this._timer = null
    this._list.contentOffset = { y: Number.MAX_SAFE_INTEGER }
    const reach = this._list.content.measure().height - this._viewHeight
    if (this._viewHeight > 0 && reach - this._list.contentOffset.y < 1) return
    if (this._tries-- === 0) return
    this._timer = setTimeout(() => this._chase(), this._tries > 15 ? 5 : 50)
  }
}

function never(): never {
  throw new Error('a note has no files')
}

export function device(): string {
  return Bare.platform === 'android' || Bare.platform === 'ios' ? 'phone' : 'device'
}

function empty(words: string): any {
  return text(style.say(words), { color: colors.muted, fontSize: 14, lineHeight: 20 })
}

// The start of a long one, until it's tapped.
function start(words: string): string {
  const some = words.split('\n').slice(0, 12).join('\n').slice(0, 600)
  return some === words ? words : some.trimEnd() + '…'
}

function said({ at, edited }: Note, now: number): string {
  const day = dayIndex(at) === dayIndex(now) ? '' : when(at, now) + ' '
  return day + clock(at) + (edited === null ? '' : ' · edited')
}

const NONE =
  "write anything you want to keep. nobody else sees it, and it's kept until you delete it."
const PADDING = 18
const PAGE = 50
const UNDO = 8000
// How long a note may take to reach the relay before it's said to wait, in ms.
const PATIENCE = 10_000

const SIZE = 15
const LINE = 20
const PAD = 10
const LEFT = 8
const RIGHT = 4
const CHAR = 0.62
const MOST_LINES = 8
