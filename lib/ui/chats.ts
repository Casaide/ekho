import type Ui from './index.ts'
import type { Contact } from '../types.ts'
import { brief } from '../brief.ts'
import { mix } from '../theme.ts'
import type { Drawn } from '../cards/icons.ts'
import { isReaction, loneReaction } from '../reactions.ts'
import { withoutReport } from '../signal-report.ts'
import { onlyInPlaces } from '../contacts.ts'
import { isWaiting } from '../messenger.ts'
import { codeOf, kindOf } from './room.ts'
import { allPrivate } from './privacy.ts'
import Find from './find.ts'
import {
  breathes,
  restyle,
  colors,
  lock,
  view,
  text,
  input,
  scroll,
  link,
  press,
  clear,
  detach,
  when,
  drawn,
  lettered,
  topBar,
  back
} from './kit.ts'
import Banner, { skyOf, FAINT } from './banner.ts'
import Start from './start.ts'
import { MESH } from '../radio-rooms.ts'
import { glyph, icon, networkMark, coming } from './icons.ts'
import { low, said } from '../battery.ts'
import Swipe from './swipe.ts'
import type { Swipes, Others } from './swipe.ts'
import { calledLeft, leftWords } from './left.ts'
import style from './style.ts'
import drawConnections, { connections } from './connections.ts'
import { newsLine } from './whats-new.ts'
import { staleLine } from './backup-folder.ts'
import { keptLine } from './kept.ts'

// The ways shown as up, by the carriers that are each.
const WAYS: { icon: Drawn; names: string[] }[] = [
  { icon: 'radio', names: ['lora'] },
  { icon: 'bluetooth', names: ['log', 'bitchat'] },
  { icon: 'internet', names: ['nostr'] },
  { icon: 'irc', names: ['irc'] }
]

// How long a chat swiped off can be put back, in ms.
const UNDO = 8000

// The home screen: every conversation, the most recent first, each with who,
// when and the last words. Over them your own landscape, with the ways that are
// up; a tap on those opens how each stands. The map and notes are beside them, and
// finding people is the field under that.
export default class Chats {
  ui: Ui
  root: any

  _notes: any
  _banner: Banner
  // The ways that are up, as icons, and which are drawn.
  _ways: any
  _waysKey: string
  // How each way stands, while it's open, and what's drawn there.
  connected: boolean
  _connections: any
  _connectionsKey: string
  _tap: any
  _search: any
  // A newer ekho, or what's new in this one; and what it shows.
  _news: any
  _newsKey: string
  // The field on its line, shown while searching.
  _searching: any
  _cancel: any
  _list: any
  // Search results, and what shows with no chats yet: made when first asked for,
  // as ekho opens on neither.
  _found: Find | null
  _begins: Start | null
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
  // Whether there are no chats yet, and the start page shows instead.
  starting: boolean
  _field: any
  // Showing message requests instead of chats.
  requests: boolean
  // The row leading to requests, or back from them, and what it shows.
  _requestsRow: any
  _requestsKey: string
  _typing: ReturnType<typeof setTimeout> | null

  constructor(ui: Ui) {
    this.ui = ui

    this._ways = view({ flexDirection: 'row', gap: 12 })
    this._waysKey = ''
    this.connected = false
    this._connections = view({ display: 'none' })
    this._connectionsKey = ''
    this._news = view({ display: 'none' })
    this._newsKey = ''
    this._search = input('name, place or link')
    // Typed into on the same line the tap showed, not in a box.
    this._search.style = { ...style.search().field, flex: 1 }
    this._search.focusRing = false
    this.searching = false
    this._found = null
    this._begins = null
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
    // In the box while there's something in it: empties it.
    this._cancel = icon('clear', () => {
      this._search.value = ''
      this._find.reset()
      this.render()
      this._search.focus()
    })
    this._searching = view(
      {
        flex: 1,
        height: 48,
        flexDirection: 'row',
        alignItems: 'center',
        paddingLeft: 12,
        borderRadius: 24,
        backgroundColor: colors.tint
      },
      [this._search, this._cancel]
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
    this._empty = text('', { color: colors.muted, fontSize: 14, padding: 18 })
    this.starting = false
    this._list = scroll({})
    this._top = 0
    // Said again as rows come and go, too, with nothing scrolled.
    this._list.on('scroll', ({ y }: { y: number }) => {
      if (Math.abs(y - this._top) > 1) this.swiped.open?.shut()
      this._top = y
    })

    this._notes = icon('note', () => this.ui.showNotes(), colors.soft, 40)
    this._banner = new Banner([
      press(
        view(
          {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            paddingRight: 24,
            cursor: 'pointer'
          },
          [view({ gap: 5 }, [this._title(), this._ways])]
        ),
        () => this.connect(!this.connected)
      ),
      press(view({ flex: 1, height: 64, cursor: 'pointer' }), () => this.ui.open('profile')),
      icon('map', () => this.ui.open('map'), colors.soft, 40),
      this._notes,
      icon('settings', () => this.ui.open('settings'), colors.soft, 40)
    ])
    this._tap = press(
      view(
        {
          height: 40,
          marginHorizontal: 14,
          marginTop: 10,
          marginBottom: 6,
          borderRadius: 20,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 9,
          paddingLeft: 14,
          backgroundColor: colors.tint,
          cursor: 'pointer'
        },
        [
          drawn('find', 16, colors.muted, mix(colors.text, colors.ground, 0.06)),
          text(style.say('find'), { color: colors.muted, fontSize: 15 }, 1)
        ]
      ),
      () => this.search(true)
    )
    // A page of its own, back from it as from any other.
    this._field = topBar([back(() => this.search(false)), this._searching])

    this.root = view({ flex: 1 }, [
      this._banner.root,
      this._field,
      this._connections,
      this._tap,
      this._news,
      this._list,
      this._removed
    ])
  }

  get _find(): Find {
    if (this._found === null) {
      this._found = new Find(this.ui)
      restyle(this._found.root, { display: this.searching ? 'flex' : 'none' })
      this.root.appendChild(this._found.root)
    }
    return this._found
  }

  get _start(): Start {
    this._begins ??= new Start(this.ui)
    return this._begins
  }

  // What a tap here shows next, made before it.
  warm(): void {
    void this._find
  }

  _title(): any {
    const sky = skyOf(this.ui.ownSeed(), FAINT, true)
    return lettered('ekho', 25, sky)
  }

  // Which ways are up: a small icon each, the radio's breathing while it's being
  // connected. Why one isn't is on its own page. The
  // internet alone is how every app is, so it says nothing by itself.
  _drawWays(): void {
    const { state } = this.ui.radio
    const comes = state === 'connecting' || state === 'waiting'
    // Linked, all of them are the phone's.
    const alone = this.ui.phoneAway
    // Worth charging before it's gone.
    const flat = low(this.ui.battery) ? said(this.ui.battery!) : ''
    const up = WAYS.filter(
      ({ icon, names }) => (icon === 'radio' && comes) || names.some((name) => this.ui.wayUp(name))
    )
    const ways = up.some(({ icon }) => icon !== 'internet') ? up : []
    const key = [...ways.map(({ icon }) => icon), comes, alone, flat].join()
    if (key === this._waysKey) return
    this._waysKey = key
    clear(this._ways)
    const sky = skyOf(this.ui.ownSeed(), FAINT, true)
    for (const { icon } of ways) {
      const mark = drawn(icon, 15, colors.muted, sky)
      this._ways.appendChild(icon === 'radio' && comes ? breathes(mark) : mark)
      if (icon === 'radio' && flat !== '') {
        this._ways.appendChild(text(flat, { color: colors.text, fontSize: 14 }))
      }
    }
    if (alone) {
      this._ways.appendChild(text(style.say('phone offline'), { color: colors.text, fontSize: 14 }))
    }
  }

  // How each way stands, opened or shut under the icons.
  connect(on: boolean): void {
    this.connected = on
    this.render()
  }

  // To another page: shut, for next time.
  away(): void {
    this.connected = false
  }

  _drawConnections(): void {
    const all = this.connected && !this.searching ? connections(this.ui) : []
    const key = JSON.stringify(all)
    if (key === this._connectionsKey) return
    this._connectionsKey = key
    clear(this._connections)
    restyle(this._connections, { display: all.length === 0 ? 'none' : 'flex' })
    if (all.length === 0) return
    this._connections.appendChild(drawConnections(this.ui, all, () => this.connect(false)))
  }

  render(): void {
    this._notes.style = { ...this._notes.style, display: this.ui.keepsNotes ? 'flex' : 'none' }
    this._banner.wear(this.ui.ownSeed(), this.ui.compact ? this.ui.width : 320, false, FAINT, true)
    this._drawWays()
    this._drawConnections()
    this._renderNews()
    this._banner.root.style = {
      ...this._banner.root.style,
      display: this.searching ? 'none' : 'flex'
    }
    this._cancel.style = {
      ...this._cancel.style,
      display: this._search.value === '' ? 'none' : 'flex'
    }
    this._field.style = { ...this._field.style, display: this.searching ? 'flex' : 'none' }
    this._tap.style = { ...this._tap.style, display: this.searching ? 'none' : 'flex' }
    this._list.style = { ...this._list.style, display: this.searching ? 'none' : 'flex' }
    if (this.searching || this._found !== null) {
      restyle(this._find.root, { display: this.searching ? 'flex' : 'none' })
    }
    if (this.searching) this._find.render(this._search.value)
    else this._renderList()
  }

  // Into search, showing who's close by; or out of it, cleared, back to
  // the conversations.
  search(on: boolean): void {
    this.searching = on
    this.connected = false
    this._found?.reset()
    if (!on) {
      this._search.value = ''
      this._search.blur()
    }
    this.render()
    // The phone's own bar over it takes the page's colour.
    this.ui.schedule()
    if (on) this._search.focus()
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
    this._news.style = none ? { display: 'none' } : { paddingHorizontal: 18, paddingVertical: 12 }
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

    const pinned = (c: Contact) => this.ui.isPinned(c)
    const hasRadio =
      messenger.radio !== null || (this.ui.setup.lora && this.ui.choice.chosen !== null)
    // Requests wait apart, behind one row; chats are everyone else.
    const asked = messenger.requests()
    const contacts = messenger.contacts
      .all()
      .filter((c) => messenger.isRequest(c) === this.requests)
      .filter((c) => !this.ui.isAway(c))
      // The radio's own channel is there once a radio was, connected or not.
      .filter((c) => c.id !== MESH || hasRadio || messenger.thread(c).length > 0)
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
    }
    this.starting = contacts.length === 0 && !this.requests
    // Only a first day asks for what's near.
    if (!this.starting && this.ui.page === 'chats') this.ui.watching?.stop()
    if (this.starting) {
      wanted.push(this._start.root)
      this._start.render()
    }
    this._rows = rows

    const content = this._list.content
    const keep = new Set(wanted)
    for (const child of [...content.children]) {
      if (keep.has(child)) continue
      if (child === this._empty || child === this._begins?.root || child === this._requestsRow) {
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
                text(style.say('‹ chats'), { color: colors.text, fontSize: 15 }),
                text(style.say('· message requests · ') + count, {
                  color: colors.muted,
                  fontSize: 15
                })
              ]
            : [
                text(style.say('message requests · ') + count, {
                  color: colors.text,
                  fontSize: 15,
                  flex: 1
                }),
                text('›', { color: colors.muted, fontSize: 15 })
              ]
        ),
        () => this.ui.showRequests(!this.requests)
      )
    )
  }

  // Everything a row shows.
  _rowKey(contact: Contact): string {
    const { messenger } = this.ui
    const msg = messenger.thread(contact).at(-1)
    return [
      contact.id,
      this.requests,
      Object.values(this.ui.called(contact)).join(),
      msg === undefined ? kindOf(messenger, contact) : '',
      msg?.from && contact.channel ? Object.values(this.ui.calledIn(contact, msg)).join() : '',
      this.ui.picture(contact),
      msg
        ? msg.id + msg.state + msg.via + msg.text.length + ',' + when(msg.time, messenger.now())
        : '',
      messenger.unread(contact),
      !this.ui.compact && this.ui.selected?.id === contact.id,
      this.ui.isPinned(contact),
      allPrivate(messenger, contact),
      this.ui.waitsFor(contact)
    ].join('\u0000')
  }

  _row(contact: Contact): any {
    const { messenger } = this.ui
    const msg = messenger.thread(contact).at(-1) ?? null
    const unread = messenger.unread(contact)
    // Beside the list, on a desktop; on a phone nothing is open while it's shown.
    const selected = !this.ui.compact && this.ui.selected?.id === contact.id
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
    // A place's code says it's Bitchat's, and leaves room for its name.
    const code = codeOf(contact)
    const failed = msg !== null && msg.state === 'failed'
    const kind = msg === null ? kindOf(messenger, contact) : ''

    const waits = this.ui.waitsFor(contact)
    const look = style.row(unread > 0)
    const count = () => view(look.badge, [text(String(unread), look.count)])

    const row = view({ backgroundColor: selected ? colors.well : undefined, cursor: 'pointer' }, [
      view(look.box, [
        this.ui.face(contact, 40),
        view({ flex: 1, gap: 1 }, [
          view({ flexDirection: 'row', alignItems: 'center', gap: 8 }, [
            text(name, { ...look.name, flexShrink: 1 }, 1),
            ...(network === null ? [] : [networkMark(network)]),
            ...(code === '' ? [] : [text(code, { color: colors.muted, fontSize: 14 })]),
            ...(allPrivate(messenger, contact)
              ? [view({ alignSelf: 'center' }, [lock(true, 12, colors.edge)])]
              : []),
            ...(waits === null ? [] : [coming(waits)]),
            view({ flex: 1 }),
            this.ui.isPinned(contact)
              ? view({ alignSelf: 'center' }, [glyph('pin', colors.edge)])
              : view({}),
            text(msg ? style.say(when(msg.time, messenger.now())) : '', look.time)
          ]),
          // Nothing said yet: what it is, or a person's name alone.
          ...(msg === null
            ? kind === ''
              ? []
              : [text(style.say(kind), look.preview, 1)]
            : [
                view({ flexDirection: 'row', alignItems: 'center', gap: 8 }, [
                  view({ flex: 1, flexDirection: 'row', alignItems: 'center' }, [
                    failed || isWaiting(msg)
                      ? text(
                          style.say(
                            !failed
                              ? 'waiting: '
                              : msg.reason === 'CANCELLED'
                                ? 'not sent: '
                                : 'failed: '
                          ),
                          { ...look.preview, color: failed ? colors.failed : colors.muted }
                        )
                      : view({}),
                    text(preview, { ...look.preview, flex: 1 }, 1)
                  ]),
                  unread > 0 ? count() : view({})
                ])
              ])
        ])
      ])
    ])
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
      backgroundColor: colors.tint
    }
    const words = text(style.say(said, [name]), { color: colors.soft, fontSize: 15, flex: 1 }, 2)
    const tap = link(
      'undo',
      () => {
        this._removed.style = { display: 'none' }
        undo()
      },
      { color: colors.accent, fontWeight: '600', fontSize: 16 }
    )
    for (const node of [words, tap]) this._removed.appendChild(node)
    if (this._forget !== null) clearTimeout(this._forget)
    this._forget = setTimeout(() => {
      this._forget = null
      if (!this._removed.destroyed) this._removed.style = { display: 'none' }
    }, UNDO)
  }
}
