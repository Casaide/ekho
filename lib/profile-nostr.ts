import b4a from 'b4a'
import { FRAME, HAVE, TYPE, decode, encode } from './profiles.ts'
import type Profiles from './profiles.ts'

// Sends `data` sealed to a Nostr key; true once a relay took it.
export type Send = (key: string, data: { type: string; body: string }) => Promise<boolean> | boolean

export interface ProfileNostrOptions {
  // Whether a Nostr key is a saved contact's.
  allowed?: (key: string) => boolean
}

// The longest body a profile may come as: base64 of FRAME bytes.
const BODY = Math.ceil(FRAME / 3) * 4

// Profiles over Nostr, for contacts no P2P link reaches: ours sealed once
// to each saved contact's key, done once a relay takes it, since relays
// keep it for them. They answer with the version they now hold, which also
// asks for ours again if they ever lost it.
export default class ProfileNostr {
  profiles: Profiles
  send: Send

  _allowed: (key: string) => boolean
  // Keys a profile is on its way to.
  _giving: Set<string>

  constructor(profiles: Profiles, send: Send, opts: ProfileNostrOptions = {}) {
    this.profiles = profiles
    this.send = send
    this._allowed = opts.allowed ?? (() => false)
    this._giving = new Set()
  }

  // Send ours to each of these keys that hasn't had it.
  async sync(keys: string[]): Promise<void> {
    await Promise.all(keys.filter((key) => this.profiles.due(key)).map((key) => this._give(key)))
  }

  // Data from a saved contact's key.
  async ondata(key: string, data: { type: string; body: string }): Promise<void> {
    if (!this._allowed(key)) return
    if (data.type === HAVE) {
      const v = Number(data.body)
      if (!Number.isSafeInteger(v)) return
      this.profiles.held(key, v)
      // Behind though it was sent: they lost it, or it never arrived.
      if (this.profiles.behind(key)) await this._give(key)
    } else if (data.type === TYPE) {
      if (data.body.length > BODY) return
      const profile = decode(base64(data.body))
      if (profile === null) return
      this.profiles.accept(key, profile)
      await this.send(key, { type: HAVE, body: String(this.profiles.version(key)) })
    }
  }

  async _give(key: string): Promise<void> {
    if (this._giving.has(key)) return
    this._giving.add(key)
    const mine = this.profiles.mine!
    const body = b4a.toString(encode(mine), 'base64')
    try {
      if (await this.send(key, { type: TYPE, body })) this.profiles.sent(key, mine.v)
    } finally {
      this._giving.delete(key)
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
