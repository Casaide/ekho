// Loads the web globals nostr-tools needs on Bare, before it's evaluated.
import 'anypath/nostr'
import EventEmitter from 'bare-events'
import b4a from 'b4a'
import * as pure from 'nostr-tools/pure'
import type { Event } from 'nostr-tools/pure'
import type { Socket } from 'anypath/nostr'
import { KIND, NAME, newer, read, versionOf } from './release.ts'
import type { Release } from './release.ts'

const SUB = 'ekho-release'
const MAX_FRAME = 65536
const DAY = 24 * 60 * 60 * 1000
const RELEASES = 'https://github.com/Casaide/ekho/releases'

// Where this copy came from, so where its updates do: Play itself, another
// app that gets them from Play (App Lounge, Aurora), or GitHub. Null until
// it's known, and then nothing is said to be out.
export type Source = 'play' | 'store' | 'github'

const PLAY = 'com.android.vending'
const STORES = ['foundation.e.apps', 'com.aurora.store']

// By the app that installed it, null when Android names none.
export function sourceOf(installer: string | null): Source {
  if (installer === PLAY) return 'play'
  return installer !== null && STORES.includes(installer) ? 'store' : 'github'
}

// How an update from Play stands (packages/bare-play-update-android).
export interface PlayState {
  state: 'none' | 'available' | 'downloading' | 'ready'
  code: number
  percent: number
}

// What to say: a newer ekho is out, on its way, or here and waiting for a
// restart; or this one is new.
export interface Notice extends Release {
  kind: 'out' | 'downloading' | 'ready' | 'updated'
  percent: number
}

export interface UpdatesJSON {
  // The newest release told of.
  event: Event | null
  // The version last run.
  ran: string
  // When this version first ran, until that's been read or put away.
  updated: number | null
  // The release put away, and when.
  dismissed: { version: string; at: number } | null
}

// Whether there's a newer ekho, and what's new in this one. Told over the
// relays our messages use, by an event only a release can sign, so nobody else
// learns who runs ekho; a copy from Play goes by Play's own word instead, as
// Google looks at each release first.
//
// It only ever offers: nothing is fetched or installed without a tap, and
// what's put away stays away, with nothing more said for a day.
//
// The app opens each relay's WebSocket, attaches it, and closes it itself.
//
// Events: change, when there's something else to say, or to save.
export default class Updates extends EventEmitter {
  // This build: no version when it isn't a release, and no key when that
  // release had none to sign with.
  build: Release & { key: string }
  source: Source | null
  platform: string
  now: () => number
  event: Event | null

  _out: (Release & { on: string[] }) | null
  _play: PlayState
  _updated: number | null
  _dismissed: { version: string; at: number } | null
  _relays: Map<string, () => void>

  constructor(
    build: Release & { key: string },
    opts: {
      saved?: UpdatesJSON | null
      // Never set up before: nothing was updated.
      fresh?: boolean
      source?: Source | null
      platform?: string
      now?: () => number
    } = {}
  ) {
    super()

    this.build = build
    this.source = opts.source ?? null
    this.platform = opts.platform ?? Bare.platform
    this.now = opts.now ?? Date.now
    this.event = null

    this._out = null
    this._play = { state: 'none', code: 0, percent: 0 }
    this._updated = opts.saved?.updated ?? null
    this._dismissed = opts.saved?.dismissed ?? null
    this._relays = new Map()

    const ran = opts.saved?.ran ?? (opts.fresh ? build.version : '0.0.0')
    if (build.version !== ran) {
      this._updated = build.version !== '' && newer(build.version, ran) ? this.now() : null
    }
    if (opts.saved?.event) this.take(opts.saved.event)
  }

  toJSON(): UpdatesJSON {
    return {
      event: this.event,
      ran: this.build.version || '0.0.0',
      updated: this._updated,
      dismissed: this._dismissed
    }
  }

  // The newer ekho there is, whether or not it was put away.
  get out(): Notice | null {
    if (this.build.version === '' || this.source === null) return null
    if (this.source === 'play') {
      const { state, code, percent } = this._play
      if (state === 'none') return null
      const version = versionOf(code)
      const notes = this._out?.version === version ? this._out.notes : ''
      return { kind: state === 'available' ? 'out' : state, version, notes, percent }
    }
    if (this._out === null || !newer(this._out.version, this.build.version)) return null
    if (!this._out.on.includes(this.platform)) return null
    // Google looks at each release before those stores have it, and there's no
    // asking whether it's done.
    if (this.source === 'store' && this.now() - this.event!.created_at * 1000 < DAY) return null
    return { kind: 'out', version: this._out.version, notes: this._out.notes, percent: 0 }
  }

  // The one thing to say now, null for nothing.
  get notice(): Notice | null {
    const out = this.out
    if (out !== null && !this._away(out)) return out
    const { version, notes } = this.build
    if (this._updated === null || notes === '' || this.now() - this._updated > DAY) return null
    return { kind: 'updated', version, notes, percent: 0 }
  }

  // Where to get the newer one, for a copy Play doesn't update itself.
  get url(): string | null {
    const { out } = this
    if (out === null || this.source === 'play') return null
    if (this.source === 'store') return 'market://details?id=casa.cassidy.ekho'
    const file = this.platform === 'darwin' ? '-macos.zip' : '.apk'
    const v = 'v' + out.version
    return RELEASES + '/download/' + v + '/ekho-' + v + file
  }

  dismiss(): void {
    const { notice } = this
    if (notice === null) return
    if (notice.kind === 'updated') this._updated = null
    else this._dismissed = { version: notice.version, at: this.now() }
    this.emit('change')
  }

  // What's new in this one was read.
  seen(): void {
    if (this._updated === null) return
    this._updated = null
    this.emit('change')
  }

  // How Play says an update stands.
  play(state: PlayState): void {
    const { _play: before } = this
    // Said yes to: how it goes is worth saying again.
    if (state.state === 'downloading' && before.state !== 'downloading') this._dismissed = null
    this._play = state
    this.emit('change')
  }

  attach(url: string, socket: Socket): void {
    this.detach(url)
    if (this.build.key === '') return
    const ondata = (data: any) => this._ondata(data)
    const onclose = () => this.detach(url)
    socket.on('data', ondata)
    socket.on('close', onclose)
    this._relays.set(url, () => {
      socket.off('data', ondata)
      socket.off('close', onclose)
    })
    // Left open: a release while ekho runs is told too.
    const filter = { kinds: [KIND], authors: [this.build.key], '#d': [NAME], limit: 1 }
    socket.write(JSON.stringify(['REQ', SUB, filter]))
  }

  // Stop using a relay's socket. Closing it is the app's.
  detach(url: string): void {
    this._relays.get(url)?.()
    this._relays.delete(url)
  }

  // A release's event, from a relay, the phone this is linked to, or the last
  // run: only the key this build came with can have signed it.
  take(event: any): void {
    if (event === null || typeof event !== 'object') return
    if (event.kind !== KIND || event.pubkey !== this.build.key) return
    if (!Number.isSafeInteger(event.created_at) || typeof event.content !== 'string') return
    if (this.event !== null && event.created_at <= this.event.created_at) return
    if (!Array.isArray(event.tags) || !event.tags.some(isName) || !verified(event)) return
    const said = read(event.content)
    if (said === null || (this._out !== null && newer(this._out.version, said.version))) return
    const { id, pubkey, created_at, kind, tags, content, sig } = event
    this.event = { id, pubkey, created_at, kind, tags, content, sig }
    this._out = said
    this.emit('change')
  }

  // Put away, or something else was a little while ago. One on its way or
  // waiting is said however recently, as it was asked for.
  _away(out: Notice): boolean {
    if (this._dismissed === null) return false
    if (this._dismissed.version === out.version) return true
    return out.kind === 'out' && this.now() - this._dismissed.at < DAY
  }

  _ondata(data: any): void {
    if (data.length > MAX_FRAME) return
    const frame = typeof data === 'string' ? data : b4a.toString(data)
    // The socket is shared with your messages: most of it isn't for us.
    if (!frame.includes(SUB)) return
    let msg: any
    try {
      msg = JSON.parse(frame)
    } catch {
      return
    }
    if (Array.isArray(msg) && msg[0] === 'EVENT' && msg[1] === SUB) this.take(msg[2])
  }
}

function isName(tag: unknown): boolean {
  return Array.isArray(tag) && tag[0] === 'd' && tag[1] === NAME
}

// One of the wrong shape throws rather than being false.
function verified(event: Event): boolean {
  try {
    return pure.verifyEvent(event)
  } catch {
    return false
  }
}
