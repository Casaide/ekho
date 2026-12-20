import b4a from 'b4a'
import crypto from 'hypercore-crypto'
// Loads the web globals @noble/curves needs on Bare (TextEncoder), first.
import 'anypath/nostr'
import { schnorr } from '@noble/curves/secp256k1.js'

// Your keys, told to the people you met over a path that already proves
// it's you: a Nostr key made after you met, a new phone's key, an IRC login
// you set up later, and keys you no longer use. Sent as data for the app
// (anypath's `Outgoing.data`), never as a chat line.
export const TYPE = 'ekho/keys'

// Each body is at most this long: an announcement lists a handful of keys.
const MAX = 4096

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

// Every key you have now, so someone who missed an earlier one catches up,
// and those you no longer use. `seq` rises with each change: an older one,
// replayed, is ignored. `anchor` is a phone key they got from you in person:
// each new key signs it, so nobody can pass off someone else's key as theirs.
export interface Announce {
  seq: number
  anchor: string
  nostr: Signed[]
  ble: Signed[]
  irc: Login[]
  retired: { path: 'nostr' | 'ble'; key: string }[]
}

export function announce(seq: number, own: Own, retired: Announce['retired']): string {
  const anchor = hex(own.ble.publicKey)
  const a: Announce = {
    seq,
    anchor,
    nostr:
      own.nostr === null
        ? []
        : [
            {
              key: own.nostr.publicKey,
              sig: hex(
                schnorr.sign(signed('nostr', own.nostr.publicKey, anchor), own.nostr.secretKey)
              )
            }
          ],
    ble: [{ key: anchor, sig: hex(crypto.sign(signed('ble', anchor, anchor), own.ble.secretKey)) }],
    irc: own.irc === null ? [] : [own.irc],
    retired
  }
  return JSON.stringify(a)
}

// An announcement as received: null unless every field is what it should be
// and every key signed the anchor.
export function read(body: string): Announce | null {
  if (body.length > MAX) return null
  let a: any
  try {
    a = JSON.parse(body)
  } catch {
    return null
  }
  if (!isAnnounce(a)) return null
  for (const path of ['nostr', 'ble'] as const) {
    for (const { key, sig } of a[path]) if (!verify(path, key, sig, a.anchor)) return null
  }
  return a
}

function signed(path: string, key: string, anchor: string): Uint8Array {
  return crypto.hash([
    b4a.from('ekho keys'),
    b4a.from(path),
    b4a.from(key, 'hex'),
    b4a.from(anchor, 'hex')
  ])
}

function verify(path: 'nostr' | 'ble', key: string, sig: string, anchor: string): boolean {
  const message = signed(path, key, anchor)
  try {
    return path === 'nostr'
      ? schnorr.verify(b4a.from(sig, 'hex'), message, b4a.from(key, 'hex'))
      : crypto.verify(message, b4a.from(sig, 'hex'), b4a.from(key, 'hex'))
  } catch {
    return false
  }
}

function isAnnounce(a: any): a is Announce {
  return (
    typeof a === 'object' &&
    a !== null &&
    Number.isSafeInteger(a.seq) &&
    a.seq > 0 &&
    isKey(a.anchor) &&
    isList(a.nostr, isSigned) &&
    isList(a.ble, isSigned) &&
    isList(a.irc, isLogin) &&
    isList(a.retired, (r) => (r.path === 'nostr' || r.path === 'ble') && isKey(r.key))
  )
}

function isList(value: unknown, item: (v: any) => boolean): boolean {
  return (
    Array.isArray(value) &&
    value.length <= 8 &&
    value.every((v) => typeof v === 'object' && v !== null && item(v))
  )
}

function isSigned(s: any): boolean {
  return isKey(s.key) && typeof s.sig === 'string' && /^[0-9a-f]{128}$/.test(s.sig)
}

function isLogin(l: any): boolean {
  return (
    typeof l.server === 'string' &&
    /^[a-z0-9.-]{1,253}$/.test(l.server) &&
    isNick(l.account) &&
    isNick(l.nick)
  )
}

function isNick(value: unknown): boolean {
  return typeof value === 'string' && /^[A-Za-z0-9[\]\\`_^{|}-]{1,30}$/.test(value)
}

function isKey(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)
}

function hex(bytes: Uint8Array): string {
  return b4a.toString(bytes, 'hex')
}
