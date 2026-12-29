import { over, room } from '../files.ts'
import type { Photo } from '../photos.ts'
import type { FileRecord } from '../files.ts'
import type { Message, State } from '../types.ts'
import { size } from '../sizes.ts'
import { image } from './image.ts'
import { glyph } from './icons.ts'
import { view, text, button, press, chip, colors } from './kit.ts'
import { voiceCard } from './voice.ts'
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
      // All gone from here: they still have to save it and say so.
      if (now.moving && r.way === 'out' && r.have >= r.size) return 'finishing'
      if (now.moving && r.have > 0) return share
      if (now.moving) return 'starting'
      if (now.connects) return r.way === 'in' ? ADDRESS : 'it goes straight to their phone, ' + EACH
      if (now.asked) return 'waiting for ' + name + ' to allow connecting directly'
      if (now.failing) return "can't connect right now. it keeps trying"
      return (r.have > 0 ? share + ' · ' : '') + 'continues when you both have ekho open'
    case 'done':
      if (r.unsure) return 'sent'
      return r.way === 'in' ? 'in your downloads' : name + ' has it'
    case 'refused':
      return r.way === 'in' ? 'you said no thanks' : name + ' said no thanks'
    case 'stopped':
      return 'stopped'
    case 'expired':
      return 'not finished within a week, so it was cancelled'
    default:
      if (r.problem === 'space') return 'not enough space here'
      if (r.problem === 'full') return 'too many files came at once, so this one is gone'
      if (r.problem === 'away') return "it didn't get there. try again when they're close by"
      if (r.problem === 'old') {
        return name + "'s Bitchat can't take photos or files. it needs updating"
      }
      return r.way === 'in' ? "it wasn't the file that was offered" : "couldn't read the file"
  }
}

// How one of ours stands, by its time, where a message's own word is. `state`
// is what its message says, all there is on a linked device and once the file
// is long over. Short, and with no name in it, so the line it's on never breaks.
export function word(r: FileRecord | null, state: State, now: Now): string {
  switch (r?.state) {
    case undefined:
      return state === 'delivered' ? state : ''
    case 'packing':
      return 'getting ready'
    case 'offered':
      return r!.voice === undefined ? 'not downloaded yet' : 'waiting'
    case 'wanted':
      return now.moving ? 'sending' : 'waiting'
    case 'done':
      return r!.unsure ? 'sent' : 'delivered'
    case 'refused':
      return 'declined'
    case 'stopped':
      return 'stopped'
    case 'expired':
      return 'not delivered'
    default:
      return 'failed'
  }
}

export function wordColor(r: FileRecord | null, state: State): string {
  if (r?.state === 'failed') return colors.failed
  if (r?.unsure) return colors.muted
  return r?.state === 'done' || (r === null && state === 'delivered') ? colors.accent : colors.muted
}

// The same as this look writes it.
export function says(r: FileRecord, now: Now): string {
  return style.say(standing(r, now), [now.name])
}

// Whether it needs drawing anew. How far it got is only written over
// (`progress`), so a tap on its buttons while it moves isn't lost.
export function attachmentKey(
  r: FileRecord | null,
  now: Now,
  photo: Photo | null,
  note = false
): string {
  if (note) {
    const speaks = r !== null && voiceSpeaks(r, now)
    return speaks ? ['voice', r.state, r.problem, connects(r, now)].join() : 'voice'
  }
  const shown = photo?.file ?? ''
  // One of ours changes in place, so it doesn't blink once it has arrived.
  if (r?.way === 'out' && photo !== null) {
    return ['ours', r.state === 'failed', connects(r, now), shown].join()
  }
  return r === null
    ? 'none' + shown
    : [r.state, r.problem, now.saving, connects(r, now), shown].join()
}

// How far it got, on one already drawn.
export function progress(node: any, r: FileRecord, now: Now): void {
  const words = says(r, now)
  if (node.words.text !== words) node.words.text = words
  if (node.word) {
    const stands = style.say(word(r, 'sent', now))
    if (node.word.text !== stands) {
      node.word.text = stands
      node.word.style = { ...node.word.style, color: wordColor(r, 'sent') }
    }
  }
  if (node.over) {
    show(node.over.bar, moves(r))
    show(node.over.stop, stops(r, now))
  }
  if (node.across === null || node.have === r.have) return
  node.have = r.have
  node.across.style = { ...node.across.style, flex: r.have }
  node.left.style = { flex: Math.max(0, r.size - r.have) }
}

// A file in a chat: its name, how big it is, how far it got, and what can be
// done with it. `r` is null on a linked device, and for one long over. A photo
// that can be shown is, in place of its name, and one of ours has how it goes
// on it. How ours stands is by its time (`word`), so nothing says it twice. A
// tap anywhere but on its buttons is on the message: a photo opens, and a long
// press has the rest.
export function attachment(
  msg: Message,
  r: FileRecord | null,
  now: Now,
  linked: boolean,
  doing: Doing,
  photo: Photo | null = null,
  note: ((root: any) => any) | null = null
): any {
  if (photo !== null) return shownPhoto(msg, r, now, doing, photo)
  if (note !== null) return voiceLine(msg, r, now, doing, note)
  const { name, size: bytes } = msg.file!
  const lines = [
    view({ flexDirection: 'row', alignItems: 'center', gap: 10 }, [
      text(name, { color: colors.text, fontSize: 14, fontWeight: 'bold', flex: 1 }),
      ...(bytes > 0 ? [text(size(bytes), { color: colors.soft, fontSize: 12 })] : [])
    ])
  ]
  const words = r === null ? (linked ? style.say('the file is on your phone') : '') : says(r, now)
  const bar = r?.state === 'wanted' ? track(r, 3, colors.line) : null
  if (bar !== null) lines.push(bar.node)
  const said = line(words, r)
  if (words !== '' && !(r !== null && saidByTime(r))) lines.push(said)
  const root = view({ ...panel(), gap: 8, padding: 12 })
  // The buttons beside it, not in it, so a tap on one isn't one on this too.
  const { more, reply } = doing
  root.appendChild(press(view({ gap: 8, cursor: 'pointer' }, lines), more, more, reply, root))
  const actions = r === null ? [] : choices(r, now, doing)
  if (actions.length > 0) root.appendChild(row(actions))
  return Object.assign(root, {
    words: said,
    across: bar?.across ?? null,
    left: bar?.left ?? null,
    have: r?.have ?? 0
  })
}

// A voice note: only itself, whatever the file it is does meanwhile, as long as
// that goes by itself. Else what's wrong is under it, with what helps.
function voiceLine(
  msg: Message,
  r: FileRecord | null,
  now: Now,
  doing: Doing,
  note: (root: any) => any
): any {
  const speaks = r !== null && voiceSpeaks(r, now)
  const said = line(speaks ? says(r, now) : '', r)
  const root = view({ ...panel(), gap: 8, ...voiceCard(msg.state !== 'received') })
  const itself = note(root)
  root.appendChild(itself)
  if (speaks) {
    root.appendChild(said)
    const actions = choices(r, now, doing)
    if (actions.length > 0) root.appendChild(row(actions))
  }
  return Object.assign(root, { words: said, across: null, have: 0, voice: itself })
}

// One of ours: how far it got along its foot, and a way to stop it in its
// corner, both gone once it's over. Under it only what takes a yes. One of
// theirs is only itself: opening it is on its own screen.
function shownPhoto(msg: Message, r: FileRecord | null, now: Now, doing: Doing, photo: Photo): any {
  const ours = r?.way === 'out' ? r : null
  const { look, more, reply } = doing
  const root = view({
    ...panel(),
    gap: 8,
    padding: 4,
    maxWidth: '100%',
    alignSelf: msg.state === 'received' ? 'flex-start' : 'flex-end',
    ...(ours?.state === 'failed' ? { borderColor: colors.failed } : {})
  })
  const body = view({ cursor: 'pointer' }, [picture(photo)])
  const stage = view({ alignSelf: 'flex-start' }, [press(body, look, more, reply, root)])
  root.appendChild(stage)
  if (ours === null) return Object.assign(root, { words: line('', r), across: null, have: 0 })

  const bar = track(ours, 6, colors.ground)
  bar.node.style = {
    ...bar.node.style,
    position: 'absolute',
    left: 8,
    right: 8,
    bottom: 8,
    borderRadius: 3,
    overflow: 'hidden'
  }
  body.appendChild(bar.node)
  const stop = press(
    view({ position: 'absolute', top: 0, right: 0, padding: 6, cursor: 'pointer' }, [
      view(
        {
          width: 30,
          height: 30,
          borderRadius: 15,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: colors.ground
        },
        [glyph('clear', colors.text)]
      )
    ]),
    doing.stop
  )
  stop.icon = 'stop'
  stage.appendChild(stop)
  const words = line(says(ours, now), ours)
  if (connects(ours, now)) {
    root.appendChild(words)
    root.appendChild(row([button('connect', doing.connect, chip(colors.accent))]))
  }
  const over = { bar: bar.node, stop }
  show(over.bar, moves(ours))
  show(over.stop, stops(ours, now))
  return Object.assign(root, {
    words,
    across: bar.across,
    left: bar.left,
    have: ours.have,
    over
  })
}

function panel(): object {
  return {
    borderRadius: style.corner.panel,
    borderWidth: 1,
    borderColor: colors.edge,
    backgroundColor: colors.panel
  }
}

function row(children: any[]): any {
  return view({ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, children)
}

function line(words: string, r: FileRecord | null): any {
  const bad = r !== null && (r.problem !== null || r.state === 'failed')
  return text(words, { color: bad ? colors.failed : colors.muted, fontSize: 12, lineHeight: 17 })
}

// How much is across, and what's left of it.
function track(r: FileRecord, height: number, backgroundColor: string) {
  const across = view({ flex: r.have, backgroundColor: colors.accent })
  const left = view({ flex: Math.max(0, r.size - r.have) })
  const node = view({ flexDirection: 'row', height, backgroundColor }, [across, left])
  return { node, across, left }
}

function show(node: any, shown: boolean): void {
  const display = shown ? 'flex' : 'none'
  if (node.style.display !== display) node.style = { ...node.style, display }
}

function moves(r: FileRecord): boolean {
  return r.state === 'wanted'
}

function stops(r: FileRecord, now: Now): boolean {
  return !now.saving && (r.state === 'packing' || r.state === 'offered' || r.state === 'wanted')
}

// Whether what its card would say is all by its time already.
function saidByTime(r: FileRecord): boolean {
  if (r.way === 'in') return false
  return !['packing', 'wanted', 'expired', 'failed'].includes(r.state)
}

function picture({ file, width, height }: Photo): any {
  const scale = Math.min(WIDE / width, TALL / height, 1)
  const across = Math.max(LEAST, Math.round(width * scale))
  const down = Math.max(LEAST, Math.round(height * scale))
  return view({ alignSelf: 'flex-start' }, [image(file, 0, across, down, 'contain')])
}

// Whether a voice note has something to say besides itself.
function voiceSpeaks(r: FileRecord, now: Now): boolean {
  if (over(r)) return r.state !== 'done'
  return r.problem !== null || connects(r, now)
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
  if (stops(r, now)) {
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
