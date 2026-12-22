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
const MAGIC = b4a.from('ekho backup\n')
const VERSION = 1
const SALT = sodium.crypto_pwhash_SALTBYTES
const HEADER = sodium.crypto_secretstream_xchacha20poly1305_HEADERBYTES
const EXTRA = sodium.crypto_secretstream_xchacha20poly1305_ABYTES
const INTRO = MAGIC.byteLength + 1 + SALT + 8 + HEADER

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

export async function* seal(
  parts: Iterable<Part> | AsyncIterable<Part>,
  passphrase: string,
  cost: { ops?: number; memory?: number } = {}
): AsyncGenerator<Uint8Array> {
  const { ops = OPS, memory = MEMORY } = cost
  const salt = b4a.alloc(SALT)
  sodium.randombytes_buf(salt)
  const key = await keyFrom(passphrase, salt, ops, memory)
  const state = b4a.alloc(sodium.crypto_secretstream_xchacha20poly1305_STATEBYTES)
  const header = b4a.alloc(HEADER)
  sodium.crypto_secretstream_xchacha20poly1305_init_push(state, header, key)
  yield b4a.concat([MAGIC, b4a.from([VERSION]), salt, uint32(ops), uint32(memory), header])

  const piece = (bytes: Uint8Array, last = false) => {
    const box = b4a.alloc(bytes.byteLength + EXTRA)
    const tag = last
      ? sodium.crypto_secretstream_xchacha20poly1305_TAG_FINAL
      : sodium.crypto_secretstream_xchacha20poly1305_TAG_MESSAGE
    sodium.crypto_secretstream_xchacha20poly1305_push(state, box, bytes, null, tag)
    return b4a.concat([uint32(box.byteLength), box])
  }
  for await (const { name, bytes } of parts) {
    yield piece(b4a.from(JSON.stringify({ name, size: bytes.byteLength })))
    for (let at = 0; at < bytes.byteLength; at += PIECE) yield piece(bytes.subarray(at, at + PIECE))
  }
  yield piece(b4a.alloc(0), true)
}

// The parts of a backup, each whole. Rejects with a `Wrong` as its message;
// what came before that isn't to be used, so wait for the end.
export async function* open(
  chunks: AsyncIterable<Uint8Array>,
  passphrase: string
): AsyncGenerator<Part> {
  const file = new Reader(chunks)
  const intro = await file.take(INTRO)
  if (intro === null || !isBackup(intro)) throw new Error('NOT_A_BACKUP')
  let at = MAGIC.byteLength
  if (intro[at++] !== VERSION) throw new Error('NEWER')
  const salt = intro.subarray(at, (at += SALT))
  const ops = b4a.readUInt32LE(intro, at)
  const memory = b4a.readUInt32LE(intro, at + 4)
  const header = intro.subarray(at + 8)
  if (ops < 1 || ops > MAX_OPS || memory < 8192 || memory > MAX_MEMORY) throw new Error('DAMAGED')

  const key = await keyFrom(passphrase, salt, ops, memory)
  const state = b4a.alloc(sodium.crypto_secretstream_xchacha20poly1305_STATEBYTES)
  sodium.crypto_secretstream_xchacha20poly1305_init_pull(state, header, key)
  // The first piece that won't open is the passphrase; after one that did,
  // it's the file.
  let opened = false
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
    const { name, size } = JSON.parse(b4a.toString(about))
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
    yield { name, bytes }
  }
  if ((await file.take(1)) !== null) throw new Error('DAMAGED')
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
