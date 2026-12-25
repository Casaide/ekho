import b4a from 'b4a'
import sodium from 'sodium-universal'
import { WORDS } from './meet.ts'

// A backup as one file, readable only with its passphrase: a few plain
// bytes saying what it is and how its key is made, then everything ekho
// saved, encrypted piece by piece and in order, so a piece that's changed,
// missing or cut off is noticed.
//
//   'ekho backup\n', version, salt, ops, memory, stream header
//   then pieces: their length, and what's in them, encrypted
//
// Inside, each part is a piece naming it and its size, then its bytes. The
// last piece says there are no more.
//
// One ekho saves by itself, with the passphrase nowhere on the phone, has a
// key of its own, sealed to a `Lock` the passphrase opens:
//
//   'ekho backup\n', 2, salt, ops, memory, sealed key, stream header, check
//   then pieces, the same
//
// The check is a hash of all before it: a damaged start isn't taken for a
// wrong passphrase.
const MAGIC = b4a.from('ekho backup\n')
const VERSION = 1
const LOCKED = 2
const SALT = sodium.crypto_pwhash_SALTBYTES
const HEADER = sodium.crypto_secretstream_xchacha20poly1305_HEADERBYTES
const EXTRA = sodium.crypto_secretstream_xchacha20poly1305_ABYTES
const START = MAGIC.byteLength + 1 + SALT + 8
const KEY = sodium.crypto_secretstream_xchacha20poly1305_KEYBYTES
const SEAL = sodium.crypto_box_SEALBYTES
const CHECK = 32

const PIECE = 64 * 1024
// What making the key costs: about a second on a phone, and as much for
// each guess of anyone who finds the file.
const OPS = 4
const MEMORY = 128 * 1024 * 1024
// The most a file may ask of the phone opening it.
const MAX_OPS = 16
const MAX_MEMORY = 512 * 1024 * 1024
// The most one part may be, once open.
const MAX_PART = 512 * 1024 * 1024

export type Wrong =
  // Another kind of file, or one made by a newer ekho.
  'NOT_A_BACKUP' | 'NEWER' | 'WRONG_PASSPHRASE' | 'DAMAGED'

export interface Part {
  name: string
  bytes: Uint8Array
  // The bytes are locked by the same `Lock` once more, from before the backup
  // was made (`lockUp`): opening it opens them too.
  locked?: boolean
}

// Locks backups without the passphrase that opens them: the public half of a
// key pair made from it. In hex, to save.
export interface Lock {
  salt: string
  ops: number
  memory: number
  public: string
}

// Both halves of one, to open what it locks. `wipe` it once done with.
export interface Pair {
  public: Uint8Array
  secret: Uint8Array
}

export interface Cost {
  ops?: number
  memory?: number
}

// The fewest characters in a passphrase of the user's own.
export const SHORTEST = 12

// Words for a passphrase nobody could guess, that can be written down.
export function suggest(count = 8): string {
  const words: string[] = []
  for (let i = 0; i < count; i++) words.push(WORDS[sodium.randombytes_uniform(WORDS.length)])
  return words.join(' ')
}

// The same passphrase however a keyboard capitalised or spaced it.
export function normal(passphrase: string): string {
  return passphrase.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
}

// Whether a file that starts with `start` is a backup; null when that's too
// little to say.
export function isBackup(start: Uint8Array): boolean | null {
  const size = Math.min(start.byteLength, MAGIC.byteLength)
  if (!b4a.equals(start.subarray(0, size), MAGIC.subarray(0, size))) return false
  return size === MAGIC.byteLength ? true : null
}

// A lock for a passphrase, and what opens it.
export async function lockFor(passphrase: string, cost: Cost = {}): Promise<[Lock, Pair]> {
  const { ops = OPS, memory = MEMORY } = cost
  const salt = b4a.alloc(SALT)
  sodium.randombytes_buf(salt)
  const pair = pairFrom(await keyFrom(passphrase, salt, ops, memory))
  const [saved, mine] = [salt, pair.public].map((bytes) => b4a.toString(bytes, 'hex'))
  return [{ salt: saved, ops, memory, public: mine }, pair]
}

// Whether that's the passphrase it was made for.
export async function fits(lock: Lock, passphrase: string): Promise<boolean> {
  const salt = b4a.from(lock.salt, 'hex')
  const pair = pairFrom(await keyFrom(passphrase, salt, lock.ops, lock.memory))
  wipe(pair)
  return b4a.toString(pair.public, 'hex') === lock.public
}

export function wipe(pair: Pair): void {
  sodium.sodium_memzero(pair.secret)
}

// Something only the lock's passphrase opens again.
export function lockUp(lock: Lock, bytes: Uint8Array): Uint8Array {
  const box = b4a.alloc(bytes.byteLength + SEAL)
  sodium.crypto_box_seal(box, bytes, b4a.from(lock.public, 'hex'))
  return box
}

// `by`: the passphrase, or a lock it was made for.
export async function* seal(
  parts: Iterable<Part> | AsyncIterable<Part>,
  by: string | Lock,
  cost: Cost = {}
): AsyncGenerator<Uint8Array> {
  const state = b4a.alloc(sodium.crypto_secretstream_xchacha20poly1305_STATEBYTES)
  const header = b4a.alloc(HEADER)
  if (typeof by === 'string') {
    const { ops = OPS, memory = MEMORY } = cost
    const salt = b4a.alloc(SALT)
    sodium.randombytes_buf(salt)
    const key = await keyFrom(by, salt, ops, memory)
    sodium.crypto_secretstream_xchacha20poly1305_init_push(state, header, key)
    yield b4a.concat([start(VERSION, salt, ops, memory), header])
  } else {
    const key = b4a.alloc(KEY)
    sodium.crypto_secretstream_xchacha20poly1305_keygen(key)
    sodium.crypto_secretstream_xchacha20poly1305_init_push(state, header, key)
    const from = start(LOCKED, b4a.from(by.salt, 'hex'), by.ops, by.memory)
    const intro = b4a.concat([from, lockUp(by, key), header])
    sodium.sodium_memzero(key)
    yield b4a.concat([intro, hash(intro)])
  }

  const piece = (bytes: Uint8Array, last = false) => {
    const box = b4a.alloc(bytes.byteLength + EXTRA)
    const tag = last
      ? sodium.crypto_secretstream_xchacha20poly1305_TAG_FINAL
      : sodium.crypto_secretstream_xchacha20poly1305_TAG_MESSAGE
    sodium.crypto_secretstream_xchacha20poly1305_push(state, box, bytes, null, tag)
    return b4a.concat([uint32(box.byteLength), box])
  }
  for await (const { name, bytes, locked } of parts) {
    yield piece(b4a.from(JSON.stringify({ name, size: bytes.byteLength, locked })))
    for (let at = 0; at < bytes.byteLength; at += PIECE) yield piece(bytes.subarray(at, at + PIECE))
  }
  yield piece(b4a.alloc(0), true)
}

// The parts of a backup, each whole. Rejects with a `Wrong` as its message;
// what came before that isn't to be used, so wait for the end.
//
// `by`: the passphrase, or for one ekho saved by itself, what opens its lock.
export async function* open(
  chunks: AsyncIterable<Uint8Array>,
  by: string | Pair
): AsyncGenerator<Part> {
  const file = new Reader(chunks)
  const intro = await file.take(START)
  if (intro === null || !isBackup(intro)) throw new Error('NOT_A_BACKUP')
  let at = MAGIC.byteLength
  const version = intro[at++]
  if (version !== VERSION && version !== LOCKED) throw new Error('NEWER')
  const salt = intro.subarray(at, (at += SALT))
  const ops = b4a.readUInt32LE(intro, at)
  const memory = b4a.readUInt32LE(intro, at + 4)
  const rest = await file.take(version === LOCKED ? KEY + SEAL + HEADER + CHECK : HEADER)
  if (rest === null) throw new Error('DAMAGED')
  const header = rest.subarray(version === LOCKED ? KEY + SEAL : 0).subarray(0, HEADER)
  if (version === LOCKED) {
    const said = b4a.concat([intro, rest.subarray(0, -CHECK)])
    if (!b4a.equals(hash(said), rest.subarray(-CHECK))) throw new Error('DAMAGED')
  }
  if (!opens({ ops, memory })) throw new Error('DAMAGED')

  const made = typeof by === 'string' ? await keyFrom(by, salt, ops, memory) : null
  const pair = version === LOCKED ? (typeof by === 'string' ? pairFrom(made!) : by) : null
  const key = pair === null ? made! : unlock(pair, rest.subarray(0, KEY + SEAL))
  if (key === null) throw new Error('WRONG_PASSPHRASE')
  const state = b4a.alloc(sodium.crypto_secretstream_xchacha20poly1305_STATEBYTES)
  sodium.crypto_secretstream_xchacha20poly1305_init_pull(state, header, key)
  // The first piece that won't open is the passphrase, if nothing said it was
  // right before; after one that did, it's the file.
  let opened = pair !== null
  const piece = async (): Promise<Uint8Array | null> => {
    const length = await file.take(4)
    const size = length === null ? 0 : b4a.readUInt32LE(length, 0)
    if (size < EXTRA || size > PIECE + EXTRA) throw new Error('DAMAGED')
    const box = await file.take(size)
    if (box === null) throw new Error('DAMAGED')
    const bytes = b4a.alloc(size - EXTRA)
    const tag = b4a.alloc(1)
    try {
      sodium.crypto_secretstream_xchacha20poly1305_pull(state, bytes, tag, box, null)
    } catch {
      throw new Error(opened ? 'DAMAGED' : 'WRONG_PASSPHRASE')
    }
    opened = true
    return tag[0] === sodium.crypto_secretstream_xchacha20poly1305_TAG_FINAL ? null : bytes
  }

  while (true) {
    const about = await piece()
    if (about === null) break
    const { name, size, locked } = JSON.parse(b4a.toString(about))
    if (size > MAX_PART) throw new Error('DAMAGED')
    const bytes = b4a.alloc(size)
    for (let have = 0; have < size;) {
      const next = await piece()
      if (next === null || next.byteLength === 0 || have + next.byteLength > size) {
        throw new Error('DAMAGED')
      }
      bytes.set(next, have)
      have += next.byteLength
    }
    if (locked !== true) yield { name, bytes }
    else {
      const inside = pair === null ? null : unlock(pair, bytes)
      if (inside === null) throw new Error('DAMAGED')
      yield { name, bytes: inside }
    }
  }
  if ((await file.take(1)) !== null) throw new Error('DAMAGED')
}

// Whether that's work a file may ask for: one asking for more wouldn't open.
export function opens({ ops, memory }: { ops: number; memory: number }): boolean {
  const whole = Number.isInteger(ops) && Number.isInteger(memory)
  return whole && ops >= 1 && ops <= MAX_OPS && memory >= 8192 && memory <= MAX_MEMORY
}

function start(version: number, salt: Uint8Array, ops: number, memory: number): Uint8Array {
  return b4a.concat([MAGIC, b4a.from([version]), salt, uint32(ops), uint32(memory)])
}

function hash(bytes: Uint8Array): Uint8Array {
  const out = b4a.alloc(CHECK)
  sodium.crypto_generichash(out, bytes)
  return out
}

// Apart from the key a passphrase makes for a backup made by hand.
function pairFrom(key: Uint8Array): Pair {
  const seed = b4a.alloc(sodium.crypto_box_SEEDBYTES)
  sodium.crypto_generichash(seed, b4a.from('ekho backup lock'), key)
  const pair = {
    public: b4a.alloc(sodium.crypto_box_PUBLICKEYBYTES),
    secret: b4a.alloc(sodium.crypto_box_SECRETKEYBYTES)
  }
  sodium.crypto_box_seed_keypair(pair.public, pair.secret, seed)
  sodium.sodium_memzero(seed)
  sodium.sodium_memzero(key)
  return pair
}

// What `lockUp` was given, or null if the pair doesn't open it.
function unlock(pair: Pair, box: Uint8Array): Uint8Array | null {
  if (box.byteLength < SEAL) return null
  const bytes = b4a.alloc(box.byteLength - SEAL)
  return sodium.crypto_box_seal_open(bytes, box, pair.public, pair.secret) ? bytes : null
}

function keyFrom(
  passphrase: string,
  salt: Uint8Array,
  ops: number,
  memory: number
): Promise<Uint8Array> {
  const key = b4a.alloc(sodium.crypto_secretstream_xchacha20poly1305_KEYBYTES)
  const said = b4a.from(normal(passphrase))
  const kind = sodium.crypto_pwhash_ALG_ARGON2ID13
  // Off the thread the screen is drawn on.
  return new Promise((resolve, reject) => {
    sodium.crypto_pwhash_async(key, said, salt, ops, memory, kind, (err: Error | null) => {
      if (err) reject(err)
      else resolve(key)
    })
  })
}

function uint32(value: number): Uint8Array {
  const bytes = b4a.alloc(4)
  b4a.writeUInt32LE(bytes, value, 0)
  return bytes
}

// Exactly as many bytes as asked for, however the file came in.
class Reader {
  _chunks: AsyncIterator<Uint8Array>
  _have: Uint8Array

  constructor(chunks: AsyncIterable<Uint8Array>) {
    this._chunks = chunks[Symbol.asyncIterator]()
    this._have = b4a.alloc(0)
  }

  // Null when the file ends first.
  async take(size: number): Promise<Uint8Array | null> {
    while (this._have.byteLength < size) {
      const { done, value } = await this._chunks.next()
      if (done) return null
      this._have = b4a.concat([this._have, value])
    }
    const taken = this._have.subarray(0, size)
    this._have = this._have.subarray(size)
    return taken
  }
}
