import b4a from 'b4a'
import { FRAME, HAVE, TYPE, decode, encode } from './profiles.ts'
import type Profiles from './profiles.ts'

// Sends `data` sealed to a Nostr key; true once a relay took it, false if
// none did, null if no relay was up to try (a relay coming up syncs again).
export type Send = (
  key: string,
  data: { type: string; body: string }
) => Promise<boolean | null> | boolean | null

export interface ProfileNostrOptions {
  // Whether a Nostr key is a saved contact's.
  allowed?: (key: string) => boolean
  now?: () => number
}

// The longest body a profile may come as: base64 of FRAME bytes.
const BODY = Math.ceil(FRAME / 3) * 4
// After a relay didn't take it, wait this long before trying that key
// again, doubling each time up to an hour.
const RETRY = 60_000
const MOST = 60 * 60_000

// Profiles over Nostr, for contacts no P2P link reaches: ours sealed once
// to each saved contact's key, one at a time, done once a relay takes it,
// since relays keep it for them. They answer with the version they now
// hold, at a time by their clock, which also asks for ours again if they
// lost it. Relays replay old messages in any order: an answer older than
// the last from that key changes nothing, and a profile not newer than
// what we hold gets no answer.
export default class ProfileNostr {
  profiles: Profiles
  send: Send
  now: () => number

  _allowed: (key: string) => boolean
  // Keys a profile is on its way to.
  _giving: Set<string>
  // Keys a relay didn't take ours for: when to try again, and how long the
  // wait was.
  _failed: Map<string, { at: number; wait: number }>

  constructor(profiles: Profiles, send: Send, opts: ProfileNostrOptions = {}) {
    this.profiles = profiles
    this.send = send
    this.now = opts.now ?? Date.now
    this._allowed = opts.allowed ?? (() => false)
    this._giving = new Set()
    this._failed = new Map()
  }

  // Send ours to each of these keys that hasn't had it, one after another.
  async sync(keys: string[]): Promise<void> {
    for (const key of keys) {
      const failed = this._failed.get(key)
      if (failed !== undefined && failed.at > this.now()) continue
      if (this.profiles.due(key)) await this._give(key)
    }
  }

  // Ask a key for theirs: we hold none. What they sent before you had them
  // saved was dropped.
  async ask(key: string): Promise<void> {
    await this.send(key, { type: HAVE, body: '0:' + this.profiles.said() })
  }

  // Data from a saved contact's key.
  async ondata(key: string, data: { type: string; body: string }): Promise<void> {
    if (!this._allowed(key)) return
    if (data.type === HAVE) {
      const said = /^(\d+):(\d+)$/.exec(data.body)
      if (said === null) return
      const v = Number(said[1])
      const at = Number(said[2])
      if (!Number.isSafeInteger(v) || !Number.isSafeInteger(at)) return
      if (!this.profiles.held(key, v, at)) return
      // Behind though it was sent: they lost it, or it never arrived.
      if (this.profiles.behind(key)) await this._give(key)
    } else if (data.type === TYPE) {
      if (data.body.length > BODY) return
      const profile = decode(base64(data.body))
      if (profile === null || !this.profiles.accept(key, profile)) return
      const body = profile.v + ':' + this.profiles.said()
      await this.send(key, { type: HAVE, body })
    }
  }

  async _give(key: string): Promise<void> {
    if (this._giving.has(key)) return
    this._giving.add(key)
    const mine = this.profiles.mine!
    const body = b4a.toString(encode(mine), 'base64')
    let ok: boolean | null = false
    try {
      ok = await this.send(key, { type: TYPE, body })
    } finally {
      this._giving.delete(key)
    }
    if (ok) {
      this._failed.delete(key)
      this.profiles.sent(key, mine.v)
      // Changed again while that went: the newer one goes too.
      if (this.profiles.due(key)) await this._give(key)
    } else if (ok === false) {
      const wait = Math.min((this._failed.get(key)?.wait ?? RETRY / 2) * 2, MOST)
      this._failed.set(key, { at: this.now() + wait, wait })
    }
  }
}

function base64(body: string): Uint8Array {
  try {
    return b4a.from(body, 'base64')
  } catch {
    return new Uint8Array(0)
  }
}
