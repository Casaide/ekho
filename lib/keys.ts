import b4a from 'b4a'
import crypto from 'hypercore-crypto'
// Loads the web globals @noble/curves needs on Bare (TextEncoder), first.
import 'anypath/nostr'
import { schnorr } from '@noble/curves/secp256k1.js'

// Your keys, told to the people you met: a Nostr key made or changed after
// you met, an IRC login you set up later. Sent as data for the app
// (anypath's `Outgoing.data`), never as a chat line.
export const TYPE = 'ekho/keys'

// Each body is at most this long: an announcement lists a handful of keys.
const MAX = 4096
// How far ahead of the receiver's clock a `seq` may be (it's a time).
const AHEAD = 24 * 60 * 60_000

export interface KeyPair {
  publicKey: Uint8Array
  secretKey: Uint8Array
}

export interface Login {
  server: string
  account: string
  nick: string
}

// What this install has now. Secrets stay here; only signatures go out.
export interface Own {
  nostr: { publicKey: string; secretKey: Uint8Array } | null
  ble: KeyPair
  irc: Login | null
}

export interface Signed {
  key: string
  sig: string
}

// Every key you use now: the receiver stops trusting any Nostr key of
// yours that isn't listed. `seq` rises with each change (a time, so a
// reinstall starts above the last); an older one, replayed, is ignored.
// `anchor` is your phone key, which they got from you in person: its secret
// signs the whole announcement (`sig`), and each Nostr key signs the
// anchor, so neither a leaked Nostr key nor someone else's key can be
// passed off.
export interface Announce {
  // The format: one this build doesn't know is refused.
  v: 1
  seq: number
  anchor: string
  nostr: Signed[]
  irc: Login[]
  sig: string
}

export function announce(seq: number, own: Own): string {
  const anchor = hex(own.ble.publicKey)
  const nostr: Signed[] = []
  if (own.nostr !== null) {
    const sig = schnorr.sign(owned(own.nostr.publicKey, anchor), own.nostr.secretKey)
    nostr.push({ key: own.nostr.publicKey, sig: hex(sig) })
  }
  const irc = own.irc !== null && isLogin(own.irc) ? [own.irc] : []
  const body = { v: 1 as const, seq, anchor, nostr, irc }
  const sig = hex(crypto.sign(whole(body), own.ble.secretKey))
  return JSON.stringify({ ...body, sig })
}

// An announcement as received, at `now`: null unless every field is what it
// should be, the anchor signed it, every Nostr key signed the anchor, and
// its `seq` isn't from the future. A login that doesn't look like one is
// left out rather than refusing the rest.
export function read(body: string, now: number): Announce | null {
  if (body.length > MAX) return null
  let a: any
  try {
    a = JSON.parse(body)
  } catch {
    return null
  }
  if (!isAnnounce(a) || a.seq > now + AHEAD) return null
  const nostr: Signed[] = a.nostr.map((s: Signed) => ({ key: s.key, sig: s.sig }))
  const irc: Login[] = a.irc.map((l: Login) => ({
    server: l.server,
    account: l.account,
    nick: l.nick
  }))
  const signed = { v: 1 as const, seq: a.seq, anchor: a.anchor, nostr, irc }
  if (!verify(whole(signed), a.sig, a.anchor, 'ble')) return null
  for (const { key, sig } of nostr) {
    if (!verify(owned(key, a.anchor), sig, key, 'nostr')) return null
  }
  return { ...signed, irc: irc.filter(isLogin), sig: a.sig }
}

// A login as the meeting card takes it: only what a host and a nick can be.
export function isLogin(l: Login): boolean {
  return /^[a-z0-9.-]{1,253}$/.test(l.server) && isNick(l.account) && isNick(l.nick)
}

// What the anchor signs: the announcement, under ekho's name for it.
function whole(body: Omit<Announce, 'sig'>): Uint8Array {
  return crypto.hash([b4a.from('ekho keys announce'), b4a.from(JSON.stringify(body))])
}

// What each Nostr key signs: that it's the anchor's.
function owned(key: string, anchor: string): Uint8Array {
  return crypto.hash([b4a.from('ekho keys nostr'), b4a.from(key, 'hex'), b4a.from(anchor, 'hex')])
}

function verify(message: Uint8Array, sig: string, key: string, kind: 'nostr' | 'ble'): boolean {
  try {
    return kind === 'nostr'
      ? schnorr.verify(b4a.from(sig, 'hex'), message, b4a.from(key, 'hex'))
      : crypto.verify(message, b4a.from(sig, 'hex'), b4a.from(key, 'hex'))
  } catch {
    return false
  }
}

function isAnnounce(a: any): boolean {
  return (
    typeof a === 'object' &&
    a !== null &&
    Number.isSafeInteger(a.seq) &&
    a.v === 1 &&
    a.seq > 0 &&
    isKey(a.anchor) &&
    isSig(a.sig) &&
    isList(a.nostr, (s) => isKey(s.key) && isSig(s.sig)) &&
    isList(
      a.irc,
      (l) =>
        typeof l.server === 'string' && typeof l.account === 'string' && typeof l.nick === 'string'
    )
  )
}

function isList(value: unknown, item: (v: any) => boolean): boolean {
  return (
    Array.isArray(value) &&
    value.length <= 8 &&
    value.every((v) => typeof v === 'object' && v !== null && item(v))
  )
}

function isNick(value: unknown): boolean {
  return typeof value === 'string' && /^[A-Za-z0-9[\]\\`_^{|}-]{1,30}$/.test(value)
}

function isSig(value: unknown): boolean {
  return typeof value === 'string' && /^[0-9a-f]{128}$/.test(value)
}

function isKey(value: unknown): boolean {
  return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)
}

function hex(bytes: Uint8Array): string {
  return b4a.toString(bytes, 'hex')
}
