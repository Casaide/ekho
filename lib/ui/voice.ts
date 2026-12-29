import type Attachments from '../attachments.ts'
import type Messenger from '../messenger.ts'
import type Player from '../player.ts'
import type { Contact, Message } from '../types.ts'
import { lasts, levelsOf, LEVELS } from '../voice.ts'
import { view, text, press, colors } from './kit.ts'
import { glyph } from './icons.ts'
import style from './style.ts'

// How tall the loudest is, and one with nothing said or nothing known.
const TALL = 26
const LOW = 3
const BAR = 2.5
const APART = 1.5
// How long after a tap one that had to come first is still played: later, it
// would start talking out of nowhere.
const SOON = 20_000
// How long a linked device waits for the phone before it says so.
const PHONE = 5_000
const NOT_THERE = "it isn't on your phone yet"

// Playing voice notes in chats: one at a time, and on to the next. `say` puts
// a note over the message box.
export default class VoiceNotes {
  player: Player
  // Whether the microphone is on: nothing plays into it.
  recording: () => boolean

  _messenger: Messenger
  _attachments: Attachments
  _say: (words: string | null) => void
  // What's playing, and what will once it's here, tapped when.
  _playing: Message | null
  _soon: { msg: Message; at: number } | null

  constructor(
    player: Player,
    attachments: Attachments,
    messenger: Messenger,
    say: (words: string | null) => void
  ) {
    this.player = player
    this.recording = () => false

    this._messenger = messenger
    this._attachments = attachments
    this._say = say
    this._playing = null
    this._soon = null

    player.on('end', () => this._next())
    player.on('failed', () => say("couldn't play that voice note"))
    for (const event of ['voice', 'update']) attachments.on(event, () => this._came())
    // One deleted isn't heard to its end.
    for (const event of ['cleared', 'forgotten', 'left', 'replaced']) {
      messenger.on(event, () => this._gone())
    }
  }

  // Nothing plays, now or once it's here.
  quiet(): void {
    this._soon = null
    this.player.stop()
  }

  // Plays it, or stops it where it is.
  toggle(msg: Message): void {
    if (this.recording()) return this._say('finish recording first')
    this._soon = null
    if (this.player.key === keyOf(msg)) return this.player.stop()
    if (this._attachments.voice(msg) !== null) return this._play(msg)
    if (!this._attachments.fetch(msg)) {
      const { mirrored } = this._messenger
      return this._say(mirrored ? NOT_THERE : "that voice note isn't here any more")
    }
    const soon = { msg, at: Date.now() }
    this._soon = soon
    if (this._messenger.mirrored) {
      setTimeout(() => {
        if (this._soon !== soon) return
        const absent = this._attachments.absent(msg)
        this._say(absent ? NOT_THERE : 'it comes from your phone, once ekho is open there')
      }, PHONE)
      return
    }
    const record = this._attachments.of(msg)
    if (record !== null && !record.near && !this._attachments.files.runs(record)) {
      this._say('it comes once you both have ekho open')
    }
  }

  _play(msg: Message): void {
    this._say(null)
    this._playing = msg
    this._messenger.noteHeard(msg)
    void this.player.play(keyOf(msg), this._attachments.voice(msg)!)
  }

  _came(): void {
    if (this._soon === null) return
    const { msg, at } = this._soon
    if (Date.now() - at > SOON) this._soon = null
    else if (this._attachments.voice(msg) !== null) {
      this._soon = null
      this._play(msg)
    }
  }

  // The next of theirs not heard yet, right after it, with nothing else said in between.
  _next(): void {
    const thread = this._threadOf(this._playing!)
    const next = thread[thread.indexOf(this._playing!) + 1]
    this._playing = null
    const fresh = next !== undefined && next.state === 'received' && next.heard !== true
    if (fresh && this._attachments.voice(next) !== null) this._play(next)
  }

  _gone(): void {
    if (this.player.key === null || this._threadOf(this._playing!).includes(this._playing!)) return
    this.player.stop()
  }

  _threadOf(msg: Message): Message[] {
    const contact = this._messenger.contacts.get(msg.contact)
    return contact === null ? [] : this._messenger.thread(contact as Contact)
  }
}

// As Player knows one.
export function keyOf(msg: Message): string {
  return (msg.state === 'received' ? 'in-' : 'out-') + msg.file!.id
}

export interface Sounds {
  player: Player | null
  // Here to be played.
  here: boolean
  // Ours, on its way and not moving: it can still be stopped.
  stops: boolean
  stop: () => void
}

// A voice note in a chat: play, its shape with how much of it was heard, and how
// long it is; at its end how fast it plays while it does, a cross for ours until
// it's gone, or a dot for theirs until it's played. What changes is written over
// what's drawn (`paint`), so nothing moves.
export function voiceNote(msg: Message, sounds: Sounds, toggle: () => void, more: Taps): any {
  const { ms, shape } = msg.file!.voice!
  const mine = msg.state !== 'received'
  const color = mine ? colors.accent : colors.text
  const levels = levelsOf(shape)
  const bars = Array.from({ length: LEVELS }, (_, n) =>
    view({ width: BAR, height: LOW + (levels[n] ?? 0) * (TALL - LOW), borderRadius: BAR / 2 })
  )
  const play = glyph('play', colors.ground)
  const pause = glyph('pause', colors.ground)
  const round = view({ ...ROUND, backgroundColor: color }, [play, pause])
  const time = text(lasts(ms), { color: colors.soft, fontSize: 11 })
  const speed = text('', { color: colors.text, fontSize: 12, fontWeight: 'bold' })
  const faster = press(view({ ...SLOT, cursor: 'pointer' }, [speed]), () => sounds.player!.faster())
  const cross = press(
    view({ ...SLOT, transform: [{ scale: 0.7 }], cursor: 'pointer' }, [
      glyph('clear', colors.muted)
    ]),
    () => sounds.stop()
  )
  const dot = view(SLOT, [
    view({ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.accent })
  ])
  const root = view({ flexDirection: 'row', alignItems: 'center' })
  const body = view({ flexDirection: 'row', alignItems: 'center', gap: 10, cursor: 'pointer' }, [
    round,
    view({ gap: 3 }, [
      view({ flexDirection: 'row', alignItems: 'center', gap: APART, height: TALL }, bars),
      time
    ])
  ])
  root.appendChild(press(body, toggle, more.hold, more.reply, more.moves))
  root.appendChild(view({ width: SLOT.width, height: SLOT.height }, [faster, cross, dot]))

  let drawn = ''
  let lit = -1
  root.paint = (now: Sounds) => {
    sounds = now
    const { player } = now
    const key = keyOf(msg)
    const playing = player !== null && player.key === key
    const at = player?.at(key) ?? 0
    const heard = at > 0 || playing
    const last = heard ? Math.floor(Math.min(1, at / ms) * LEVELS) : LEVELS
    if (last !== lit) {
      bars.forEach((bar, n) => {
        const was = lit === -1 ? null : n < lit
        if (was === n < last) return
        bar.style = { ...bar.style, backgroundColor: n < last ? color : colors.muted }
      })
      lit = last
    }
    const says = lasts(heard ? at : ms)
    if (time.text !== says) time.text = says
    const end = now.stops
      ? 'cross'
      : heard
        ? 'speed'
        : !mine && msg.heard !== true && player !== null
          ? 'dot'
          : ''
    const look = [playing, end, now.here, player?.speed].join()
    if (look === drawn) return
    drawn = look
    show(play, !playing)
    show(pause, playing)
    // Not here yet: it can be asked for all the same.
    round.style = { ...round.style, opacity: now.here || mine ? 1 : 0.5 }
    show(faster, end === 'speed')
    show(cross, end === 'cross')
    show(dot, end === 'dot')
    if (player !== null) speed.text = player.speed + '×'
  }
  root.paint(sounds)
  return root
}

export interface Taps {
  hold: () => void
  reply: () => void
  // What follows the finger as it's swiped.
  moves: any
}

// What its card stands on: as words said, where those have a bubble.
export function voiceCard(mine: boolean): object {
  const ground = style.message.quiet ? (mine ? colors.mine : colors.theirs) : colors.panel
  return {
    alignSelf: mine ? 'flex-end' : 'flex-start',
    maxWidth: '100%',
    backgroundColor: ground,
    borderColor: style.message.quiet ? ground : colors.edge,
    borderRadius: style.message.quiet ? 18 : style.corner.panel,
    paddingVertical: 8,
    paddingLeft: 10,
    paddingRight: 4
  }
}

const ROUND = {
  width: 40,
  height: 40,
  borderRadius: 20,
  alignItems: 'center',
  justifyContent: 'center'
}

const SLOT = { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }

function show(node: any, shown: boolean): void {
  const display = shown ? 'flex' : 'none'
  if (node.style.display !== display) node.style = { ...node.style, display }
}
