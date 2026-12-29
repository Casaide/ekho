import type Ui from './index.ts'
import type Storage from '../storage.ts'
import type { ChatSizes, Sizes } from '../storage.ts'
import { size } from '../sizes.ts'
import { displayName } from '../contacts.ts'
import { languageName } from '../languages.ts'
import { calledLeft, goes, inPlace } from './left.ts'
import {
  colors,
  view,
  text,
  scroll,
  clear,
  back,
  button,
  chip,
  group,
  link,
  press,
  section,
  titled,
  topBar
} from './kit.ts'
import style from './style.ts'

// The most chats listed, the biggest first.
const CHATS = 5
// One smaller isn't worth listing.
const LEAST = 100_000

// `~/settings/storage`: what ekho takes on the disk, kind by kind and chat by
// chat, and what can go. A chat tapped takes the page's place, and back is back
// to the list.
export default class StorageScreen {
  ui: Ui
  root: any
  // The chat looked at, by its id.
  chat: string | null

  _title: any
  _back: any
  _body: any
  // The chats listed, in order, for as long as the screen is open.
  _listed: string[]
  // What's asked once more before it goes: a chat's id.
  _sure: string | null
  // What's being cleared.
  _busy: boolean
  _failed: boolean
  _shown: string

  constructor(ui: Ui) {
    this.ui = ui
    this.chat = null
    this._title = text('', { color: colors.text, fontSize: 19, fontWeight: '600' }, 1)
    this._back = back(() => this.ui.goBack())
    this._body = scroll({ padding: 18, gap: 10 })
    this._listed = []
    this._sure = null
    this._busy = false
    this._failed = false
    this._shown = ''
    this.root = view({ flex: 1 }, [topBar([this._back, titled(this._title)]), this._body])
  }

  // Opened, or left.
  opened(): void {
    this.chat = null
    this._listed = []
    this._sure = null
    this._failed = false
    this._count()
  }

  // Counted again behind what's shown.
  _count(): void {
    this.ui.storage!.count().catch(() => {
      this._failed = true
      this.ui.schedule()
    })
  }

  look(id: string | null): void {
    this.chat = id
    this._sure = null
    this._body.contentOffset = { y: 0 }
    this.ui.render()
  }

  render(): void {
    const { sizes } = this.ui.storage!
    const showsBack = this.ui.compact || this.chat !== null
    this._back.style = { ...this._back.style, display: showsBack ? 'flex' : 'none' }
    const shown = JSON.stringify([
      sizes,
      this.chat,
      this._sure,
      this._busy,
      this._failed,
      this._gone()
    ])
    if (shown === this._shown) return
    this._shown = shown
    const chat = this.chat === null ? null : this._name(this.chat)
    this._title.text = chat ?? style.say('storage')

    const { content } = this._body
    clear(content)
    if (sizes === null) {
      content.appendChild(note(this._failed ? "couldn't count it" : 'counting…'))
    } else if (this.chat !== null) {
      this._chat(content, this.chat, sizes)
    } else {
      this._all(content, sizes)
    }
    if (sizes !== null && this._failed) content.appendChild(note("that didn't work. try again"))
  }

  _all(content: any, sizes: Sizes): void {
    const spoken = Object.values(sizes.languages).reduce((all, n) => all + n, 0)
    const { voices = 0, streets = 0 } = sizes
    const left =
      sizes.total - sizes.photos - voices - streets - sizes.previews - spoken - sizes.files
    const said = Object.values(sizes.chats).reduce((all, chat) => all + chat.messages, 0)
    // Counted by what's in them, not by their files: never more than there is.
    const messages = Math.min(said, left)
    const linked = Math.min(sizes.linked ?? 0, left - messages)
    const rest = left - messages - linked
    const kinds: [number, string][] = [
      [sizes.photos, colors.accent],
      [voices, colors.lora],
      [sizes.previews, colors.nostr],
      [streets, colors.ble],
      [spoken, colors.geo],
      [sizes.files, colors.ntfy],
      [messages, colors.irc],
      [linked, colors.ble],
      [rest, colors.muted]
    ]
    content.appendChild(
      view({ gap: 6, paddingBottom: 6 }, [
        ...big(sizes.total, size(sizes.free) + ' free on this device'),
        view(
          { flexDirection: 'row', height: 8, gap: 2, marginTop: 6 },
          kinds
            .filter(([bytes]) => bytes > 0)
            .map(([bytes, color]) => view({ flex: bytes, backgroundColor: color, borderRadius: 2 }))
        )
      ])
    )

    const { storage } = this.ui
    const waiting = this._waiting()
    const names = waiting === null ? [] : [waiting.who]
    content.appendChild(
      group([
        row('photos in chats', counted(sizes.pictured, 'photo'), sizes.photos, colors.accent),
        ...(voices === 0
          ? []
          : [row('voice notes', 'they go with their messages', voices, colors.lora)]),
        row(
          'link previews',
          'tap one to load it again',
          sizes.previews,
          colors.nostr,
          sizes.previews === 0 ? null : this._act('clear', () => storage!.clearPreviews())
        ),
        ...(streets === 0
          ? []
          : [
              row(
                'map',
                "streets where you've looked",
                streets,
                colors.ble,
                this._act('clear', () => storage!.clearStreets())
              )
            ]),
        ...Object.entries(sizes.languages).map(([pair, bytes]) =>
          row(
            'translation',
            spokenAs(pair),
            bytes,
            colors.geo,
            this._act('remove', () => storage!.removeLanguage(pair))
          )
        ),
        ...(waiting === null
          ? []
          : [row('files being sent', waiting.words, sizes.files, colors.ntfy, null, names)]),
        row('messages', 'the words in your chats', messages, colors.irc),
        ...(linked === 0
          ? []
          : [row('for linked devices', 'what this device shares with them', linked, colors.ble)]),
        row("ekho's own files", 'what it needs to run', rest, colors.muted)
      ])
    )

    const big5 = Object.keys(sizes.chats)
      .filter((id) => this.ui.messenger.contacts.get(id) !== null)
      .filter((id) => whole(sizes.chats[id]) >= LEAST)
      .sort((a, b) => whole(sizes.chats[b]) - whole(sizes.chats[a]))
      .slice(0, CHATS)
    this._listed = inPlace(this._listed, big5)
    if (this._listed.length > 0) {
      content.appendChild(section('biggest chats'))
      content.appendChild(
        group(
          this._listed.map((id) => {
            const more = [amount(whole(sizes.chats[id])), chevron()]
            return press(line(name(this._name(id)), more), () => this.look(id))
          })
        )
      )
    }
    this._leftOnes(content, sizes)
  }

  // Chats you left, until their messages go.
  _leftOnes(content: any, sizes: Sizes): void {
    const { messenger } = this.ui
    const gone = this._gone()
    if (gone.length === 0) return
    content.appendChild(section('chats you left', 'join one again to get its messages back'))
    content.appendChild(
      group(
        gone.map(({ id, called, when }) => {
          const bytes = sizes.chats[id]
          const words = [name(called), text(style.say(when), { color: colors.soft, fontSize: 14 })]
          return line(view({ gap: 3 }, words), [
            ...(bytes === undefined ? [] : [amount(whole(bytes))]),
            ...(messenger.drops
              ? [
                  this._sure === id
                    ? this._act('yes, delete', () => this.ui.storage!.dropChat(id))
                    : act('delete now', () => this._ask(id))
                ]
              : [])
          ])
        })
      )
    )
  }

  _gone(): { id: string; called: string; when: string }[] {
    const { messenger } = this.ui
    const now = messenger.now()
    return [
      ...messenger.parted().map((left) => ({
        id: left.id,
        called: calledLeft(left),
        when: 'left. goes ' + goes(left, now)
      })),
      ...messenger.strays().map(({ id, name }) => ({ id, called: name, when: 'left a while ago' }))
    ]
  }

  _chat(content: any, id: string, sizes: Sizes): void {
    const of = sizes.chats[id] ?? { photos: 0, previews: 0, messages: 0 }
    content.appendChild(view({ gap: 6, paddingBottom: 6 }, big(whole(of), 'in this chat')))
    content.appendChild(
      group([
        row('photos', '', of.photos, colors.accent),
        ...(of.voices ? [row('voice notes', '', of.voices, colors.lora)] : []),
        row('link previews', '', of.previews, colors.nostr),
        row('messages', '', of.messages, colors.muted)
      ])
    )
    if (of.photos + of.previews === 0) return
    const sure = this._sure === id
    content.appendChild(
      button(
        this._busy ? 'clearing…' : sure ? 'yes, clear them' : 'clear photos and previews',
        () => {
          if (sure) this._run(() => this.ui.storage!.clearChat(id))
          else this._ask(id)
        },
        { ...chip(colors.accent), marginTop: 8 }
      )
    )
    content.appendChild(
      note('messages stay, and so do photos in your downloads. photos you sent show as file names.')
    )
  }

  _ask(id: string): void {
    this._sure = id
    this.ui.render()
  }

  _act(words: string, run: () => Promise<void>): any {
    return act(words, () => this._run(run))
  }

  // One at a time.
  async _run(run: () => Promise<void>): Promise<void> {
    if (this._busy) return
    this._busy = true
    this._sure = null
    this._failed = false
    this.ui.render()
    try {
      await run()
    } catch {
      this._failed = true
    }
    this._busy = false
    this.ui.schedule()
  }

  _name(id: string): string {
    const contact = this.ui.messenger.contacts.get(id)
    return contact === null ? id : displayName(contact)
  }

  // Files on their way, and to whom; null for none.
  _waiting(): { words: string; who: string } | null {
    const records = this.ui.attachments?.files.records ?? []
    const going = records.filter((r) => ['packing', 'offered', 'wanted'].includes(r.state))
    if (going.length === 0) return null
    const all = new Set(going.map((r) => this._name(r.contact)))
    const who = all.size === 1 ? [...all][0] : ''
    return { words: counted(going.length, 'file') + (who === '' ? '' : ' with ' + who), who }
  }
}

function whole(of: ChatSizes): number {
  return of.photos + of.previews + of.messages + (of.voices ?? 0)
}

function counted(n: number, one: string): string {
  return n + ' ' + one + (n === 1 ? '' : 's')
}

// `bg-en`: from one language to another.
function spokenAs(pair: string): string {
  const at = pair.indexOf('-')
  const called = (code: string) => (code === 'en' ? 'English' : languageName(code))
  return called(pair.slice(0, at)) + ' to ' + called(pair.slice(at + 1))
}

function big(bytes: number, under: string): any[] {
  return [
    text(size(bytes), { color: colors.accent, fontSize: 28, fontWeight: '600' }),
    text(style.say(under), { color: colors.soft, fontSize: 15 })
  ]
}

function row(
  title: string,
  detail: string,
  bytes: number,
  color: string,
  action: any = null,
  names: string[] = []
): any {
  const said = [name(style.say(title))]
  if (detail !== '') said.push(text(style.say(detail, names), { color: colors.soft, fontSize: 14 }))
  const dot = view({ width: 8, height: 8, borderRadius: 4, backgroundColor: color })
  return line(
    view({ flexDirection: 'row', alignItems: 'center', gap: 12 }, [
      dot,
      view({ gap: 3, flex: 1 }, said)
    ]),
    [amount(bytes), ...(action === null ? [] : [action])]
  )
}

function line(said: any, more: any[]): any {
  return view({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 }, [
    view({ flex: 1 }, [said]),
    ...more
  ])
}

function name(words: string): any {
  return text(words, { color: colors.text, fontSize: 17, fontWeight: '600' }, 1)
}

function amount(bytes: number): any {
  return text(size(bytes), { color: colors.soft, fontSize: 15 })
}

function chevron(): any {
  return text('›', { color: colors.muted, fontSize: 19 })
}

function act(words: string, run: () => void): any {
  return link(words, run, { color: colors.accent, fontWeight: '600' })
}

function note(words: string): any {
  return text(style.say(words), { color: colors.muted, fontSize: 14, lineHeight: 20 })
}
