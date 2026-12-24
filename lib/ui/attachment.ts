import { room } from '../files.ts'
import type { Photo } from '../photos.ts'
import type { FileRecord } from '../files.ts'
import type { Message } from '../types.ts'
import { size } from '../sizes.ts'
import { image } from './image.ts'
import { view, text, button, press, chip, colors } from './kit.ts'
import style from './style.ts'

// What a file's line needs to know about it besides what the file says.
export interface Now {
  // Whose it's going to or coming from, as shown.
  name: string
  // On its way at this moment.
  moving: boolean
  // All here and being saved: too late to stop.
  saving: boolean
  // It takes connecting directly, which we haven't agreed to yet.
  connects: boolean
  // We did, and they haven't.
  asked: boolean
  // Connecting keeps failing.
  failing: boolean
}

export interface Doing {
  get(): void
  stop(): void
  connect(): void
  open(): void
  // At a photo, large.
  look(): void
  // What to do with its message: react, reply, and what's known of it.
  more(): void
  reply(): void
}

// The most room a photo takes in a chat, and the least, for one so long and
// thin it would be hard to tap.
const WIDE = 232
const TALL = 290
const LEAST = 48

const EACH = "so you'll each see the other's internet address."
const ADDRESS = 'it comes straight from their phone, ' + EACH

// How it stands, in words.
export function standing(r: FileRecord, now: Now): string {
  const { name } = now
  const share = size(r.have) + ' of ' + size(r.size)
  switch (r.state) {
    case 'packing':
      return 'getting it ready · ' + size(r.have)
    case 'offered':
      if (r.way === 'in') return now.connects ? ADDRESS : ''
      return 'waiting for ' + name + ' to download it'
    case 'wanted':
      if (r.problem === 'space') return 'not enough space: it needs ' + size(room(r)) + ' free'
      if (r.problem === 'save') return "couldn't save it"
      if (r.problem === 'broken') return 'the download is damaged. try again from the start'
      if (now.saving) return 'saving'
      if (now.moving && r.have > 0) return share
      if (now.moving) return 'starting'
      if (now.connects) return r.way === 'in' ? ADDRESS : 'it goes straight to their phone, ' + EACH
      if (now.asked) return 'waiting for ' + name + ' to allow connecting directly'
      if (now.failing) return "can't connect right now. it keeps trying"
      return (r.have > 0 ? share + ' · ' : '') + 'continues when you both have ekho open'
    case 'done':
      return r.way === 'in' ? 'in your downloads' : name + ' has it'
    case 'refused':
      return r.way === 'in' ? 'you said no thanks' : name + ' said no thanks'
    case 'stopped':
      return 'stopped'
    case 'expired':
      return 'not finished within a week, so it was cancelled'
    default:
      if (r.problem === 'space') return 'not enough space here'
      return r.way === 'in' ? "it wasn't the file that was offered" : "couldn't read the file"
  }
}

// The same as this look writes it.
export function says(r: FileRecord, now: Now): string {
  return style.say(standing(r, now), [now.name])
}

// Whether it needs drawing anew. How far it got is only written over
// (`progress`), so a tap on its buttons while it moves isn't lost.
export function attachmentKey(r: FileRecord | null, now: Now, photo: Photo | null): string {
  const shown = photo?.file ?? ''
  return r === null
    ? 'none' + shown
    : [r.state, r.problem, now.saving, connects(r, now), shown].join()
}

// How far it got, on one already drawn.
export function progress(node: any, r: FileRecord, now: Now): void {
  const words = says(r, now)
  if (node.words.text !== words) node.words.text = words
  if (node.across === null || node.have === r.have) return
  node.have = r.have
  node.across.style = { ...node.across.style, flex: r.have }
  node.left.style = { flex: Math.max(0, r.size - r.have) }
}

// A file in a chat: its name, how big it is, how far it got, and what can be
// done with it. `r` is null on a linked device, and for one long over. A photo
// that can be shown is, in place of its name. A tap anywhere but on its buttons
// is on the message: a photo opens, and a long press has the rest.
export function attachment(
  msg: Message,
  r: FileRecord | null,
  now: Now,
  linked: boolean,
  doing: Doing,
  photo: Photo | null = null
): any {
  const { name, size: bytes } = msg.file!
  const lines =
    photo === null
      ? [
          view({ flexDirection: 'row', alignItems: 'center', gap: 10 }, [
            text(name, { color: colors.text, fontSize: 14, fontWeight: 'bold', flex: 1 }),
            ...(bytes > 0 ? [text(size(bytes), { color: colors.soft, fontSize: 12 })] : [])
          ])
        ]
      : [picture(photo)]
  const words = r === null ? (linked ? style.say('the file is on your phone') : '') : says(r, now)
  let across: any = null
  let left: any = null
  if (r !== null && r.state === 'wanted') {
    across = view({ flex: r.have, backgroundColor: colors.accent })
    left = view({ flex: Math.max(0, r.size - r.have) })
    lines.push(
      view({ flexDirection: 'row', height: 3, backgroundColor: colors.line }, [across, left])
    )
  }
  const bad = r !== null && (r.problem !== null || r.state === 'failed')
  const said = text(words, {
    color: bad ? colors.failed : colors.muted,
    fontSize: 12,
    lineHeight: 17
  })
  // One of theirs shown needs no words: opening it is on its own screen.
  const shows = photo !== null && r?.way !== 'out'
  if (words !== '' && !shows) lines.push(said)
  const actions = r === null || shows ? [] : choices(r, now, doing)
  const root = view({
    gap: 8,
    ...(photo === null ? { padding: 12 } : { padding: 4, maxWidth: '100%', alignSelf: side(msg) }),
    borderRadius: style.corner.panel,
    borderWidth: 1,
    borderColor: colors.edge,
    backgroundColor: colors.panel
  })
  // The buttons beside it, not in it, so a tap on one isn't one on this too.
  const { look, more, reply } = doing
  const body = view({ gap: 8, cursor: 'pointer' }, lines)
  root.appendChild(press(body, photo === null ? more : look, more, reply, root))
  if (actions.length > 0) {
    root.appendChild(view({ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, actions))
  }
  return Object.assign(root, { words: said, across, left, have: r?.have ?? 0 })
}

function side(msg: Message): string {
  return msg.state === 'received' ? 'flex-start' : 'flex-end'
}

function picture({ file, width, height }: Photo): any {
  const scale = Math.min(WIDE / width, TALL / height, 1)
  const across = Math.max(LEAST, Math.round(width * scale))
  const down = Math.max(LEAST, Math.round(height * scale))
  return view({ alignSelf: 'flex-start' }, [image(file, 0, across, down, 'contain')])
}

// Whether agreeing to connect is what it waits for.
function connects(r: FileRecord, now: Now): boolean {
  const waits = r.state === 'wanted' && r.problem === null && !now.moving && !now.saving
  return now.connects && (waits || (r.state === 'offered' && r.way === 'in'))
}

function choices(r: FileRecord, now: Now, { get, stop, connect, open }: Doing): any[] {
  if (r.state === 'offered' && r.way === 'in') {
    return [
      button('download', get, chip(colors.accent)),
      button('no thanks', stop, chip(colors.muted))
    ]
  }
  if (r.state === 'done' && r.way === 'in') return [button('open', open, chip(colors.accent))]
  if (now.saving) return []
  if (r.state === 'packing' || r.state === 'offered' || r.state === 'wanted') {
    return [
      ...(r.problem === null ? [] : [button('try again', get, chip(colors.accent))]),
      ...(r.state === 'wanted' && connects(r, now)
        ? [button('connect', connect, chip(colors.accent))]
        : []),
      button('stop', stop, chip(colors.muted))
    ]
  }
  return []
}
