import c from 'compact-encoding'
import Protomux from 'protomux'
import { FRAME, decode, encode } from './profiles.ts'
import type Profiles from './profiles.ts'

export interface ProfileLinksOptions {
  // Whether the identity proved on a link is a saved contact's: only they
  // get our profile, and only theirs is taken.
  allowed?: (key: string) => boolean
}

interface Link {
  key: string
  // The version of ours they said they hold.
  theirs: number
  have: { send(v: number): boolean }
  profile: { send(data: Uint8Array): boolean }
}

// Profiles over P2P links whose identity is already proved (Bluetooth now,
// any other later): an `ekho/profile/1` channel on each, where both sides say
// which version of the other's they hold, and the newer profile is sent.
// Nothing is kept on the link, so whoever was offline or restarted catches
// up at the next link with nothing to remember.
export default class ProfileLinks {
  profiles: Profiles

  _allowed: (key: string) => boolean
  _links: Set<Link>

  constructor(profiles: Profiles, opts: ProfileLinksOptions = {}) {
    this.profiles = profiles
    this._allowed = opts.allowed ?? (() => false)
    this._links = new Set()

    profiles.on('mine', () => {
      for (const link of this._links) this._offer(link)
    })
  }

  // A link proved to belong to `key` (hex).
  add(conn: any, key: string): void {
    const mux = Protomux.from(conn)
    const link = { key, theirs: Infinity } as Link
    const channel = mux.createChannel({
      protocol: 'ekho/profile/1',
      onopen: () => {
        this._links.add(link)
        this._say(link)
      },
      onclose: () => this._links.delete(link)
    })
    link.have = channel.addMessage({
      encoding: c.uint,
      // Kept even before they're saved, as when they saved you first: once
      // you save them, `announce` sends what they're missing. One that was
      // on its way while ours went sends it once more; they take it as
      // nothing new and don't answer.
      onmessage: (v: number) => {
        link.theirs = v
        if (!this._allowed(link.key)) return
        this.profiles.held(link.key, v)
        this._offer(link)
      }
    })
    link.profile = channel.addMessage({
      encoding: c.raw,
      onmessage: (data: Uint8Array) => this._onprofile(link, data)
    })
    channel.open()
  }

  // Say again what we hold, and send ours where they said they're behind,
  // on every link: after someone was just saved, as on meeting, so
  // profiles go both ways whoever saved whom first.
  announce(): void {
    for (const link of this._links) {
      this._say(link)
      this._offer(link)
    }
  }

  _say(link: Link): void {
    if (this._allowed(link.key)) link.have.send(this.profiles.version(link.key))
  }

  _offer(link: Link): void {
    const mine = this.profiles.mine
    if (mine === null || mine.v <= link.theirs || !this._allowed(link.key)) return
    link.theirs = mine.v
    link.profile.send(encode(mine))
  }

  _onprofile(link: Link, data: Uint8Array): void {
    if (data.byteLength > FRAME || !this._allowed(link.key)) return
    const profile = decode(data)
    // Say what we hold now, so they know it arrived and needn't send it
    // another way.
    if (profile !== null && this.profiles.accept(link.key, profile)) this._say(link)
  }
}
