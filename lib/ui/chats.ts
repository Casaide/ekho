import type Ui from './index.ts'
import type { Contact } from '../types.ts'
import { brief } from '../brief.ts'
import { isReaction, loneReaction } from '../reactions.ts'
import { withoutReport } from '../signal-report.ts'
import { onlyInPlaces } from '../contacts.ts'
import { codeOf, roomOf } from './room.ts'
import { allPrivate } from './privacy.ts'
import Find from './find.ts'
import {
  colors,
  lock,
  view,
  text,
  input,
  scroll,
  button,
  link,
  chip,
  press,
  clear,
  detach,
  heading,
  when,
  topBar,
  drop,
  primary,
  phones
} from './kit.ts'
import { Echo } from './echo.ts'
import { icon, glyph, networkMark } from './icons.ts'
import Swipe from './swipe.ts'
import type { Swipes, Others } from './swipe.ts'
import { calledLeft, leftWords } from './left.ts'
import style from './style.ts'
import { statusEcho, paintStatus, toneColor } from './status.ts'
import { newsLine } from './whats-new.ts'
import { staleLine } from './backup-folder.ts'
import { keptLine } from './kept.ts'

// How long a chat swiped off can be put back, in ms.
const UNDO = 8000

// `~/chats`, the home screen: how messages go out, one search over every
// path, and every conversation, the most recent first, each with who, when
// and the last line. Settings opens from the header.
export default class Chats {
  ui: Ui
  root: any

  _notes: any
  _radio: any
  // The status in the top bar, and whether its why shows below it.
  _status: any
  _mark: Echo
  _line: any
  _why: boolean
  _search: any
  // A newer ekho, or what's new in this one; and what it shows.
  _news: any
  _newsKey: string
  // The field on its line, shown while searching.
  _searching: any
  // Until search is tapped, a button that looks like the field: a real
  // field would take the window's first focus and open search by itself.
  _tap: any
  _cancel: any
  _list: any
  _find: Find
  // Showing search results instead of conversations: the search field was
  // tapped, until cancelled.
  searching: boolean
  // Each row by what it shows, to reuse; and what shows when there are none.
  _rows: Map<string, any>
  // The row swiped open, if one is: another touched, or the list scrolled,
  // shuts it.
  swiped: Others
  // How far down the list is.
  _top: number
  // What was just swiped off or left, to put it back; said for a while.
  _removed: any
  _forget: ReturnType<typeof setTimeout> | null
  _empty: any
  _start: any
  // Showing message requests instead of chats.
  requests: boolean
  // The row leading to requests, or back from them, and what it shows.
  _requestsRow: any
  _requestsKey: string
  _typing: ReturnType<typeof setTimeout> | null

  constructor(ui: Ui) {
    this.ui = ui

    this._notes = icon('note', () => this.ui.showNotes())
    this._radio = view({})
    this._mark = new Echo(30)
    this._line = text('', { fontSize: 11 }, 1)
    this._why = false
    this._news = view({ display: 'none' })
    this._newsKey = ''
    // The logo, lit by what can send, beside the title; under it the path
    // in use. A tap says why, and what to do.
    this._status = press(
      view({ flexDirection: 'row', alignItems: 'center', gap: 10, cursor: 'pointer' }, [
        this._mark,
        view({ flexShrink: 1, gap: 1 }, [heading('~/', 'chats'), this._line])
      ]),
      () => {
        this._why = !this._why
        this._renderRadio()
        if (this._why) drop(this._radio)
      }
    )
    this._search = input('search people and rooms')
    // Typed into on the same line the tap showed, not in a box.
    this._search.style = style.search().field
    this._search.focusRing = false
    this.searching = false
    this._find = new Find(ui)
    // Tapping the field shows who's close by; typing searches once it pauses.
    this._typing = null
    this._search.on('change', () => {
      if (this._typing !== null) clearTimeout(this._typing)
      this._typing = setTimeout(() => {
        this._typing = null
        this._find.reset()
        this.searching = true
        this.render()
      }, 250)
    })
    this._cancel = button('cancel', () => this.search(false), style.search().cancel)
    const look = style.search()
    this._searching = view({}, [
      view(look.box, [text('/', look.slash), view({ flex: 1 }, [this._search])]),
      view(look.line)
    ])
    this._tap = press(
      view({ cursor: 'pointer' }, [
        view(look.box, [
          text('/', look.slash),
          text(style.say('search people and rooms'), look.hint)
        ]),
        view(look.line)
      ]),
      () => this.search(true)
    )
    this._rows = new Map()
    this.swiped = {
      open: null,
      moved: (aside) => this._list.hush(aside || this.swiped.open !== null)
    }
    this._removed = view({ display: 'none' })
    this._forget = null
    this.requests = false
    this._requestsRow = view({})
    this._requestsKey = ''
    this._empty = text('', { color: colors.muted, fontSize: 12, padding: 18 })
    // No chats at all: adding someone in person, big, since it's the first
    // thing anyone does.
    this._start = view({ alignItems: 'center', gap: 18, paddingTop: 48, paddingHorizontal: 18 }, [
      phones(),
      text(style.say('no chats yet'), { color: colors.text, fontSize: 18, fontWeight: 'bold' }),
      button('add someone in person', () => this.ui.lookNearby(), {
        ...primary(),
        alignSelf: 'center',
        fontSize: 15,
        paddingVertical: 14,
        paddingHorizontal: 24
      }),
      press(
        text(style.say('or search for someone'), { color: colors.muted, fontSize: 13, padding: 6 }),
        () => this.search(true)
      )
    ])
    this._list = scroll({ paddingTop: 6 })
    this._top = 0
    // Said again as rows come and go, too, with nothing scrolled.
    this._list.on('scroll', ({ y }: { y: number }) => {
      if (Math.abs(y - this._top) > 1) this.swiped.open?.shut()
      this._top = y
    })

    this.root = view({ flex: 1 }, [
      topBar([
        view({ flex: 1 }, [this._status]),
        // Close together, for the line beside them on a small phone.
        view({ flexDirection: 'row', gap: 2 }, [
          this._notes,
          icon('map', () => this.ui.open('map')),
          icon('settings', () => this.ui.open('settings'))
        ])
      ]),
      view({ paddingHorizontal: 18, gap: 14 }, [
        this._radio,
        this._news,
        view({ flexDirection: 'row', alignItems: 'center', gap: 8 }, [
          view({ flex: 1 }, [this._tap, this._searching]),
          this._cancel
        ])
      ]),
      this._list,
      this._removed,
      this._find.root
    ])
  }

  render(): void {
    this._notes.style = { ...this._notes.style, display: this.ui.keepsNotes ? 'flex' : 'none' }
    this._renderRadio()
    this._renderNews()
    this._cancel.style = { ...this._cancel.style, display: this.searching ? 'flex' : 'none' }
    this._searching.style = { ...this._searching.style, display: this.searching ? 'flex' : 'none' }
    this._tap.style = { ...this._tap.style, display: this.searching ? 'none' : 'flex' }
    this._list.style = { ...this._list.style, display: this.searching ? 'none' : 'flex' }
    this._find.root.style = {
      ...this._find.root.style,
      display: this.searching ? 'flex' : 'none'
    }
    if (this.searching) this._find.render(this._search.value)
    else this._renderList()
  }

  // Into search, showing who's close by; or out of it, cleared, back to
  // the conversations.
  search(on: boolean): void {
    this.searching = on
    this._find.reset()
    if (!on) {
      this._search.value = ''
      this._search.blur()
    }
    this.render()
    if (on) this._search.focus()
  }

  // How messages go out, once for the whole app. The logo's dot is lit
  // while something can send, an arc more for each other path up; red and
  // unlit when nothing can. The line under the title names it; a tap opens a
  // panel saying why, with the one thing to do about it.
  _renderRadio(): void {
    const line = this.ui.overview()
    const up = this.ui.pathsUp()
    const color = toneColor(line)
    // Repainted in place, so the title doesn't move.
    paintStatus(this._mark, line, up)
    // A low battery is said instead of why, which a tap still shows.
    const more = line.warning ?? (line.tone === 'lora' ? line.why : null)
    this._line.text = style.say(line.head) + (more === null ? '' : ' · ' + more)
    this._line.style = { ...this._line.style, color }
    clear(this._radio)
    if (!this._why) {
      this._radio.style = { display: 'none' }
      return
    }
    this._radio.style = { paddingTop: 12 }
    const children = [
      statusEcho(line, up, 44),
      view({ flex: 1, gap: 4 }, [
        text(style.say(line.head), { color, fontSize: 16, fontWeight: 'bold' }),
        text(style.say(line.loading ?? line.why), { color: colors.soft, fontSize: 12 }, 3),
        ...(line.warning === undefined
          ? []
          : [text(style.say(line.warning), { color: colors.failed, fontSize: 12 })])
      ])
    ]
    if (line.action !== null) {
      children.push(
        button(
          line.action === 'setup' ? 'set up irc ›' : 'connect ›',
          () => this.ui.open(line.action === 'setup' ? 'setup' : 'radio'),
          chip(colors.accent)
        )
      )
    }
    this._radio.appendChild(
      view({ ...style.panel(), flexDirection: 'row', alignItems: 'center', gap: 16 }, children)
    )
  }

  // Only rebuilt when it says something else, as everything here.
  _renderNews(): void {
    const notice = this.searching ? null : (this.ui.updates?.notice ?? null)
    // One at a time: a backup that's old can wait for the other.
    const stale = this.searching || notice !== null ? null : (this.ui.backupFolder?.stale ?? null)
    const asks = !this.searching && notice === null && stale === null && this._asksKept()
    const key = [...Object.values(notice ?? {}), stale, asks].join()
    if (key === this._newsKey) return
    this._newsKey = key
    clear(this._news)
    const none = notice === null && stale === null && !asks
    this._news.style = none ? { display: 'none' } : { paddingTop: 12 }
    if (notice !== null) this._news.appendChild(newsLine(this.ui, notice))
    else if (stale !== null) this._news.appendChild(staleLine(this.ui, stale))
    else if (asks) this._news.appendChild(keptLine(this.ui))
  }

  _asksKept(): boolean {
    return this.ui.trims && this.ui.trimmer!.asks
  }

  _renderList(): void {
    const { messenger } = this.ui
    const last = (c: Contact) => messenger.thread(c).at(-1)?.time ?? 0

    // Swiped away: gone until a newer message comes in.
    const pinned = (c: Contact) => this.ui.isPinned(c)
    const cleared = (c: Contact) => (this.ui.cleared[c.id] ?? -1) >= last(c)
    // Requests wait apart, behind one row; chats are everyone else.
    const asked = messenger.requests()
    const contacts = messenger.contacts
      .all()
      .filter((c) => messenger.isRequest(c) === this.requests)
      .filter((c) => !cleared(c))
      // No conversation with someone known only from a place.
      .filter((c) => !onlyInPlaces(c))
      // Pinned first, then by their last message.
      .sort((a, b) => Number(pinned(b)) - Number(pinned(a)) || last(b) - last(a))

    // Each row is rebuilt only when it would look different, so a busy
    // channel redraws its own row and not every other under a finger.
    const rows = new Map<string, any>()
    const wanted = contacts.map((c) => {
      const key = this._rowKey(c)
      const row = this._rows.get(key) ?? this._row(c)
      rows.set(key, row)
      return row
    })
    if (this.requests || asked.length > 0) {
      this._renderRequestsRow(asked.length)
      wanted.unshift(this._requestsRow)
    }
    if (contacts.length === 0 && this.requests) {
      this._empty.text = style.say('no message requests')
      wanted.push(this._empty)
    } else if (contacts.length === 0) wanted.push(this._start)
    this._rows = rows

    const content = this._list.content
    const keep = new Set(wanted)
    for (const child of [...content.children]) {
      if (keep.has(child)) continue
      if (child === this._empty || child === this._start || child === this._requestsRow) {
        detach(child)
      } else child.destroy()
    }
    wanted.forEach((node, i) => {
      if (content.children[i] !== node) content.insertChild(node, i)
    })
    // The one open went, taken off or gone.
    if (this.swiped.open?.row.destroyed) this.swiped.open = null
    if (this.swiped.open === null) this._list.hush(false)
  }

  // In chats, `requests · 2 >`; in requests, `< chats` to go back.
  _renderRequestsRow(count: number): void {
    const key = this.requests + ':' + count
    if (key === this._requestsKey) return
    this._requestsKey = key
    clear(this._requestsRow)
    this._requestsRow.appendChild(
      press(
        view(
          {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            paddingHorizontal: 18,
            paddingVertical: 12,
            cursor: 'pointer'
          },
          this.requests
            ? [
                text(style.say('‹ chats'), { color: colors.text, fontSize: 13 }),
                text(style.say('· message requests · ') + count, {
                  color: colors.muted,
                  fontSize: 13
                })
              ]
            : [
                text(style.say('message requests · ') + count, {
                  color: colors.text,
                  fontSize: 13,
                  flex: 1
                }),
                text('›', { color: colors.muted, fontSize: 13 })
              ]
        ),
        () => this.ui.showRequests(!this.requests)
      )
    )
    this._requestsRow.appendChild(view({ height: 1, backgroundColor: colors.faint }))
  }

  // Everything a row shows.
  _rowKey(contact: Contact): string {
    const { messenger } = this.ui
    const msg = messenger.thread(contact).at(-1)
    return [
      contact.id,
      this.requests,
      Object.values(this.ui.called(contact)).join(),
      msg?.from && contact.channel ? Object.values(this.ui.calledIn(contact, msg)).join() : '',
      this.ui.picture(contact),
      msg
        ? msg.id + msg.state + msg.via + msg.text.length + ',' + when(msg.time, messenger.now())
        : '',
      messenger.unread(contact),
      this.ui.selected?.id === contact.id,
      messenger.radioChannel(contact),
      this.ui.isPinned(contact),
      allPrivate(messenger, contact),
      this.ui.isHere(contact)
    ].join('\u0000')
  }

  _row(contact: Contact): any {
    const { messenger } = this.ui
    const msg = messenger.thread(contact).at(-1) ?? null
    const unread = messenger.unread(contact)
    const selected = this.ui.selected !== null && this.ui.selected.id === contact.id
    const { name, network } = this.ui.called(contact)
    const from = msg?.from && contact.channel ? this.ui.calledIn(contact, msg) : null

    // A report first: its name is only known in the brackets it came in.
    const said = msg?.state === 'received' ? withoutReport(msg.text) : (msg?.text ?? '')
    // `Ana reacted 👍 to “see you…”`, and in a chat of two, only yours says who.
    const reacted = isReaction(said) || loneReaction(said) !== null
    const theirs = from !== null ? from.name + (reacted ? ' ' : ': ') : ''
    const preview =
      msg === null
        ? ''
        : (reacted && msg.state !== 'received' ? 'you ' : theirs) +
          brief(said, (node) => this.ui.presence.nodeName(node))
    // Only what differs from the status line is marked: a channel the radio
    // can't reach, and a last message that didn't go.
    const code = codeOf(contact)
    // A place's code says it's Bitchat's, and leaves room for its name.
    const tag = contact.channel && code === '' ? roomOf(messenger, contact).tag : null
    const failed = msg !== null && msg.state === 'failed'

    const look = style.row(unread > 0)
    const count = () => {
      if (look.badge !== null) return view(look.badge, [text(String(unread), look.count)])
      const echo = new Echo(16)
      echo.paint(colors.accent, Math.min(3, unread), { glow: true })
      return view({ flexDirection: 'row', alignItems: 'center', gap: 2 }, [
        echo,
        text(String(unread), look.count)
      ])
    }

    const row = view(
      { backgroundColor: selected ? colors.panel : colors.ground, cursor: 'pointer' },
      [
        view(look.bar),
        view({ ...look.box, paddingVertical: 12 }, [
          // Online, or a live room: a lit dot on the corner of its face.
          view({}, [
            this.ui.face(contact, 42),
            this.ui.isHere(contact) ? view(look.here) : view({})
          ]),
          view({ flex: 1, gap: 3 }, [
            view({ flexDirection: 'row', alignItems: 'baseline', gap: 8 }, [
              text(name, { ...look.name, flexShrink: 1 }, 1),
              ...(network === null ? [] : [networkMark(network)]),
              ...(code === '' ? [] : [text(code, { color: colors.geo, fontSize: 11 })]),
              ...(allPrivate(messenger, contact)
                ? [view({ alignSelf: 'center' }, [lock(true, 11)])]
                : []),
              tag === null
                ? view({})
                : view({ flexDirection: 'row', gap: 4 }, [
                    text('·', { color: tag.color, fontSize: 11 }),
                    text(style.say(tag.name), { color: tag.color, fontSize: 11 })
                  ]),
              view({ flex: 1 }),
              this.ui.isPinned(contact)
                ? view({ alignSelf: 'center' }, [glyph('pin', colors.soft)])
                : view({}),
              text(msg ? style.say(when(msg.time, messenger.now())) : '', look.time)
            ]),
            // Nothing said yet: the name alone, level with the face.
            ...(msg === null
              ? []
              : [
                  view({ flexDirection: 'row', alignItems: 'center', gap: 8 }, [
                    view({ flex: 1, flexDirection: 'row', alignItems: 'center' }, [
                      failed
                        ? text(style.say('failed · '), { ...look.preview, color: colors.failed })
                        : view({}),
                      ...(from === null || from.network === null
                        ? []
                        : [view({ marginRight: 6 }, [networkMark(from.network, colors.muted)])]),
                      text(preview, { ...look.preview, flex: 1 }, 1)
                    ]),
                    unread > 0 ? count() : view({})
                  ])
                ])
          ])
        ]),
        view(look.divider)
      ]
    )
    return new Swipe(
      contact.id,
      row,
      () => this.ui.pick(contact),
      this._swipes(contact, unread),
      this.swiped
    ).root
  }
  // What swiping a chat does: right, read or unread; left, a pin and taking
  // it off the list, which a long swipe does too. Not for a pinned one, which
  // stays until it's unpinned. Among requests, right goes back to chats.
  _swipes(contact: Contact, unread: number): Swipes {
    const { messenger } = this.ui
    const pinned = this.ui.isPinned(contact)
    // Gone while its row slid, there's nothing to do it to.
    const still = (fn: (contact: Contact) => void) => () => {
      const now = messenger.contacts.get(contact.id)
      if (now !== null) fn(now)
    }
    const pin = {
      name: pinned ? 'unpin' : 'pin',
      icon: 'pin' as const,
      run: still((contact) => this.ui.pin(contact, !pinned))
    }
    const remove = {
      name: 'remove',
      icon: 'clear' as const,
      run: still((contact) => this._remove(contact))
    }
    const read =
      unread > 0
        ? {
            name: 'read',
            icon: 'read' as const,
            run: still((contact) => messenger.markRead(contact))
          }
        : {
            name: 'unread',
            icon: 'unread' as const,
            run: still((contact) => messenger.markUnread(contact))
          }
    return {
      right: this.requests || (unread === 0 && !messenger.canUnread(contact)) ? null : read,
      left: this.requests ? [] : [pin],
      away: pinned ? null : remove,
      back: this.requests ? () => this.ui.swipeBack() : null
    }
  }

  // Off the list, and back at a tap: a swipe goes further than meant.
  _remove(contact: Contact): void {
    const { name } = this.ui.called(contact)
    const was = this.ui.cleared[contact.id]
    // Open beside the list, on a desktop: it closes, and undoing opens it unless
    // another was meanwhile.
    const open = !this.ui.compact && this.ui.selected?.id === contact.id
    this.ui.clear(contact)
    this._tell('removed ' + name + '. nothing in it is deleted.', name, () => {
      this.ui.putBack(contact, was)
      if (open && this.ui.selected === null) this.ui.goTo(contact)
    })
  }

  // A channel, place or topic left just now.
  left(id: string): void {
    const left = this.ui.messenger.parted().find((one) => one.id === id)!
    const said = leftWords(left, this.ui.messenger.now())
    this._tell(said, calledLeft(left), () => this.ui.rejoin(id))
  }

  // Under the list for a while, with a way back.
  _tell(said: string, name: string, undo: () => void): void {
    clear(this._removed)
    this._removed.style = {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: 18,
      paddingVertical: 8,
      backgroundColor: colors.panel
    }
    const words = text(style.say(said, [name]), { color: colors.soft, fontSize: 13, flex: 1 }, 2)
    const tap = link(
      'undo',
      () => {
        this._removed.style = { display: 'none' }
        undo()
      },
      { color: colors.accent, fontWeight: 'bold', fontSize: 14 }
    )
    for (const node of [words, tap]) this._removed.appendChild(node)
    if (this._forget !== null) clearTimeout(this._forget)
    this._forget = setTimeout(() => {
      this._forget = null
      if (!this._removed.destroyed) this._removed.style = { display: 'none' }
    }, UNDO)
  }
}
