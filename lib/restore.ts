import fs from 'bare-fs'
import path from 'bare-path'
import b4a from 'b4a'
import sodium from 'sodium-universal'
import { isVault } from './notes.ts'
import { restored } from './only-relay.ts'
import type { Part } from './backup.ts'

// What a backup holds of ekho's folder, and what of it is left out: the
// linking store with the logs in it, and files on their way, are each
// written on from where they are, so an old copy could never be used again
// without clashing with what others already have. Pictures are in the
// profiles and rooms, and shown from a copy made of them; previews,
// translations and the map are made or fetched again.
const FILES = ['state.json', 'profiles.json', 'rooms.json', 'notes.json']
const LEFT = ['p2p', 'files']
// The key to the secrets, in a backup ekho saved by itself
// (lib/backup-folder.ts), before the notes it belongs in.
export const SECRETS = 'secrets.key'

// Where a restore waits for the next start, and what it replaced.
const WAITING = 'restoring'
const REPLACED = 'replaced'
// Written last, with the names of what's there: a restore cut short before
// it is thrown away.
const READY = 'ready'

// What `state` is in a backup: all of it but what's this phone's alone.
// Linked devices are linked to the phone, not to a copy of it; the push
// app's addresses and keys are this install's, so each machine is told a new
// one; and Android asks again on a new
// one. Of the logs, how far others' were read stays, so what they wrote
// since comes in, and nothing about your own: a restored phone writes new
// ones, and tells the others (lib/logbook.ts).
//
// The key contacts connect to directly is the next one: they may have been
// given another, or told no, since this was saved, and a new key is told to
// each of them again. So are your keys, by a number above any since. Someone
// may keep to one relay with you, or have ended it, since this was saved:
// each hears where you stand, and every relay is used until they confirm it
// (lib/only-relay.ts).
export function portable(saved: any, now = Date.now()): any {
  const state = JSON.parse(JSON.stringify(saved))
  state.link = null
  state.storage = null
  // Where it saves backups by itself is this install's to write to.
  state.backups = null
  // Restored long after, a chat left just before would go at once: its messages
  // stay instead, until deleted by hand.
  delete state.messenger.parted
  // Asked again: what was restored may all be older than a month.
  if (state.trimmer?.kept === 'month') state.trimmer = null
  for (const contact of state.messenger.contacts) if (contact.kept === 'month') contact.kept = null
  state.wakeups = null
  state.shown = []
  state.phone = null
  state.seen = null
  state.machines = null
  state.askedNotifications = false
  state.askedUnrestricted = false
  state.direct = (state.direct ?? 0) + 1
  // Turned off since, perhaps, and heard to be: said anew, as of when
  // it's restored.
  if (state.reads?.on) state.reads.at = 0
  for (const { reads } of state.messenger.contacts) {
    if (reads?.mine) reads.mine.at = 0
    if (reads && (reads.mine?.on ?? state.reads?.on)) reads.said = 0
  }
  // They may have added you since: told again, and they say.
  for (const { added } of state.messenger.contacts) for (const a of added ?? []) a.sent = 0
  const { mine } = state.messenger
  if (mine?.seq > 0) mine.seq = Math.max(mine.seq, now)
  if (state.logs) state.logs = { ...state.logs, written: {}, answered: {}, sent: {} }
  for (const contact of state.messenger.contacts) {
    if (contact.onlyRelay || (contact.saved && contact.nostr?.length > 0)) {
      contact.onlyRelay = restored(contact.onlyRelay ?? null)
    }
  }
  for (const thread of Object.values<any[]>(state.messenger.threads)) {
    for (const msg of thread) {
      // Waiting in a log that isn't coming along, or for a way that may have
      // taken it since: sent again with a tap.
      if (msg.state !== 'sending' && !(msg.via === 'log' && msg.state === 'relayed')) continue
      msg.state = 'failed'
      msg.reason = 'INTERRUPTED'
    }
  }
  return state
}

// Everything to back up, as each file would be written now.
export function* partsOf(saved: Record<string, unknown>): Generator<Part> {
  for (const name of FILES) {
    if (saved[name]) yield { name, bytes: b4a.from(JSON.stringify(saved[name])) }
  }
}

// A backup's parts with the key to the secrets where the notes have it when one
// is made by hand: only if it's the key to these.
export async function* whole(parts: AsyncIterable<Part>): AsyncGenerator<Part> {
  let key: Uint8Array | null = null
  for await (const part of parts) {
    if (part.name === SECRETS) key = part.bytes
    else if (part.name === 'notes.json' && key !== null) yield withKey(part, key)
    else yield part
  }
}

// Write a backup's parts beside what's there, to take its place at the next
// start. Nothing that's there changes, and if this fails nothing will.
// `here` goes over what the state says: what this install has yet to do.
export async function stage(
  dir: string,
  parts: AsyncIterable<Part>,
  here: Record<string, unknown> = {}
): Promise<void> {
  const to = path.join(dir, WAITING)
  drop(to)
  // What a restore before this one replaced: this one's goes there.
  drop(path.join(dir, REPLACED))
  fs.mkdirSync(to, { recursive: true })
  try {
    const names: string[] = []
    for await (const { name, bytes } of whole(parts)) {
      // One a newer ekho put in, or a name that leads elsewhere.
      if (!FILES.includes(name)) continue
      if (!isObject(bytes)) throw new Error('DAMAGED')
      const state = name === 'state.json'
      write(path.join(to, name), state ? withThis(bytes, here) : bytes)
      names.push(name)
    }
    if (!names.includes('state.json')) throw new Error('DAMAGED')
    // Renamed into place, so it's there whole or not at all.
    write(path.join(to, READY + '.tmp'), b4a.from(JSON.stringify(names)))
    fs.renameSync(path.join(to, READY + '.tmp'), path.join(to, READY))
    sync(to)
  } catch (err) {
    drop(to)
    throw err
  }
}

// A restore that waits is called off.
export function unstage(dir: string): void {
  drop(path.join(dir, WAITING))
}

// Before anything is loaded: a restore that's waiting takes its place. Each
// step is a rename, so a start cut short goes on from there at the next.
// What it replaced is kept until the start after this one. Whether there
// was one.
export function takeOver(dir: string): boolean {
  const from = path.join(dir, WAITING)
  const old = path.join(dir, REPLACED)
  const names = waiting(path.join(from, READY))
  if (names === null) {
    drop(from)
    drop(old)
    return false
  }
  fs.mkdirSync(old, { recursive: true })
  for (const name of [...LEFT, ...FILES]) {
    const next = path.join(from, name)
    // In place already, by a start that was cut short.
    if (names.includes(name) && !fs.existsSync(next)) continue
    // A backup from before there were notes: these stay, as their key may be
    // nowhere else.
    if (name === 'notes.json' && !names.includes(name)) continue
    const now = path.join(dir, name)
    const aside = path.join(old, name)
    if (fs.existsSync(now) && !fs.existsSync(aside)) fs.renameSync(now, aside)
    if (names.includes(name)) fs.renameSync(next, now)
  }
  drop(from)
  return true
}

// The names of what waits, or null when nothing does.
function waiting(ready: string): string[] | null {
  if (!fs.existsSync(ready)) return null
  try {
    const names = JSON.parse(b4a.toString(fs.readFileSync(ready) as Uint8Array))
    return Array.isArray(names) ? names : null
  } catch {
    return null
  }
}

function withKey(notes: Part, key: Uint8Array): Part {
  if (!isObject(notes.bytes) || key.byteLength !== sodium.crypto_box_SECRETKEYBYTES) return notes
  const saved = JSON.parse(b4a.toString(notes.bytes))
  const mine = b4a.alloc(sodium.crypto_box_PUBLICKEYBYTES)
  sodium.crypto_scalarmult_base(mine, key)
  if (!isVault(saved.vault) || saved.vault.public !== b4a.toString(mine, 'hex')) return notes
  const vault = { ...saved.vault, open: b4a.toString(key, 'hex'), backed: true }
  return { ...notes, bytes: b4a.from(JSON.stringify({ ...saved, vault })) }
}

function withThis(bytes: Uint8Array, here: Record<string, unknown>): Uint8Array {
  return b4a.from(JSON.stringify({ ...JSON.parse(b4a.toString(bytes)), ...here }))
}

function isObject(bytes: Uint8Array): boolean {
  try {
    const value = JSON.parse(b4a.toString(bytes))
    return typeof value === 'object' && value !== null && !Array.isArray(value)
  } catch {
    return false
  }
}

function write(file: string, bytes: Uint8Array): void {
  fs.writeFileSync(file, bytes)
  sync(file)
}

function sync(file: string): void {
  const fd = fs.openSync(file, 'r')
  try {
    fs.fsyncSync(fd)
  } finally {
    fs.closeSync(fd)
  }
}

// A file or folder of ekho's own, gone, if it was there.
export function drop(file: string): void {
  if (fs.existsSync(file)) fs.rmSync(file, { recursive: true, force: true })
}
