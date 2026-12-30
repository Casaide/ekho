import EventEmitter from 'bare-events'
import b4a from 'b4a'
import path from 'bare-path'
import fs from 'bare-fs'
import crypto from 'hypercore-crypto'
import { BLOCK, blocksOf, discard, open, pack, sweep, unpack, whole } from './file-core.ts'
import type { Core, Stream } from './file-core.ts'
import { SPARE } from './sizes.ts'
import { LARGEST, PIECE, piecesOf } from './file-relay.ts'
import type FileRelay from './file-relay.ts'
import { MOST, readVoice } from './voice.ts'
import type { LinkKind, SentFile, Voice } from './types.ts'

// What the two sides of a file tell each other, as data for the app
// (anypath's `Outgoing.data`), never as a chat line.
export const TYPE = 'ekho/file'

const MAX = 2048
const DAY = 24 * 60 * 60_000
// How long a file nobody moves is kept.
export const KEPT = 7 * DAY
// How long what became of one is remembered, so an old offer heard again
// doesn't bring it back; an offer older than that is refused.
const REMEMBERED = 60 * DAY
const OLD = 30 * DAY
// The most offers waiting from one contact.
const WAITING = 50
// How much of what came over Bitchat is kept until it's wanted, and what it's
// called in its folder.
const HELD = 50 * 1024 * 1024
const WHOLE = 'whole'
// Of those, the most from one person who isn't a contact, and how many that
// lost their place are remembered.
const EACH = 20
// Where a record has no core to open.
const NONE = '0'.repeat(64)
// How many are got at once, and how many are open to be got from us: each
// has a store of its own, and so its own memory.
const GETTING = 2
const GIVING = 8
// Blocks asked for at a time: over the internet, and close by, where a
// chat's messages share a link that's slow.
const WINDOW = { direct: 256, bluetooth: 2 }
// Nothing moved for this long while connected: it's started again.
const STALLED = 60_000
// How long until the same is said again on coming back on screen.
const REPEAT = 60_000
// Pieces sent to a relay at a time, and asked of it.
const PUTTING = 4
const PULLING = 8
// How long until a relay that failed is tried again.
const REST = 10_000
// How often one may lose the same file.
const LOSSES = 3
// How often in a row it may fail to take or give any of a file.
const FAILS = 6
// How often one is said again to someone who seems not to have heard.
const REMINDS = 5
// What came from one, in the file's folder, until it's all here.
const PIECES = 'pieces'

// `packing`: being copied from where it was picked. `offered`: said, and not
// answered. `wanted`: they, or we, said yes. The rest are how it ended.
export type FileState =
  'packing' | 'offered' | 'wanted' | 'done' | 'refused' | 'stopped' | 'expired' | 'failed'

// No room for it; it couldn't be saved; what's here of it can't be read. Over
// Bitchat: it didn't get to them; their app is too old for it.
// `full`: more came than is kept waiting, and it was the oldest.
export type Problem = 'space' | 'save' | 'broken' | 'away' | 'old' | 'full'

// Straight to them, or by a relay: once all of it is there, and before.
export type Stands = 'straight' | 'coming' | 'there'

export interface FileRecord {
  // The sender's name for it, new for each.
  id: string
  contact: string
  way: 'out' | 'in'
  // Over Bitchat's Bluetooth mesh, where one comes whole in a message: nothing
  // is said about it by data, and one of theirs is here already.
  near?: true
  // For one of theirs, by whose key it came, and whether from a contact.
  from?: string
  known?: true
  // For one of ours, that it went, as nothing says it arrived.
  unsure?: true
  name: string
  size: number
  // A voice note, kept to be played in its chat (`FilesOptions.voices`).
  voice?: Voice
  key: string | null
  encryption: string
  // For one of ours, the relay its pieces go to, and how many it took.
  relay?: string
  up?: number
  // They want it, and not that way: their ekho is older, or keeps to no relay.
  plain?: true
  // For one of theirs, that it comes by the relay you two keep to: false until
  // all of it is there.
  held?: boolean
  // How we last said it comes, so a change is said again; and when they last
  // said how it stands, as what they say can come in any order.
  stands?: Stands
  heard?: number
  // The date of what we last said about one of ours: it never goes back, even
  // where the clock does.
  dated?: number
  // The relays it's still to be taken down from.
  down?: string[]
  // Where its core is, while it has one.
  folder: string | null
  state: FileState
  // When it was offered, and when anything last happened to it.
  at: number
  moved: number
  // Bytes across so far.
  have: number
  // Whether a carrier took what we last had to say about it.
  told: boolean
  said: number
  // Being saved, to be cleaned up if that never finished; then where it is.
  saving: string | null
  saved: string | null
  // Why it's not going on, until the user tries again.
  problem: Problem | null
}

// A file being saved where the user finds it.
export interface Saving {
  // Its name for `Place.discard`, and in the end for opening it.
  ref: string
  write(chunk: Uint8Array): Promise<void>
  // Whole and on the disk: shown to the user from now.
  commit(): Promise<string>
  // Given up on before `commit`.
  close(): void
}

export interface Place {
  create(name: string, record?: FileRecord): Promise<Saving>
  discard(ref: string): Promise<void>
}

// A file the user picked.
export interface Picked {
  name: string
  // As its owner says; null when it doesn't.
  size: number | null
  voice?: Voice
  chunks: AsyncIterable<Uint8Array>
  // Called once it's read, or won't be.
  close(): void
}

export interface FilesOptions {
  // As `records` was, from last run.
  records?: FileRecord[]
  // Where voice notes are saved, apart from the user's own files. Without it
  // they're files like any other.
  voices?: Place | null
  // Whether `records` is everything there was: else folders that seem
  // nobody's are left.
  complete?: boolean
  // Write the records down now, throwing if that fails.
  save?: (records: FileRecord[]) => void
  // Tell a contact something over a private way that reaches them now:
  // whether one took it.
  say?: (contact: string, body: string) => boolean
  // Files left on a relay, and the one for a contact: null when they keep to
  // none, and then nothing of theirs goes to any.
  relay?: FileRelay | null
  through?: (contact: string) => string | null
  // Bytes free on the disk.
  free?: () => Promise<number>
  now?: () => number
  // How often it looks at what stalled or ran out, in ms.
  every?: number
}

interface Said {
  id: string
  is: 'offer' | 'stop' | 'want' | 'got' | 'no'
  offer: {
    at: number
    name: string
    size: number
    key: string
    encryption: string
    voice: Voice | null
    held?: boolean
    // When this was said.
    when: number
  } | null
  // When this was said, null by an older ekho.
  when: number | null
  // With `want`: whether they know it's all on the relay, null when that's no
  // way for them; and that it isn't there after all.
  held: boolean | null
  lacks: boolean
}

interface Link {
  conn: any
  contact: string
  kind: LinkKind
}

// One file's core, open while it moves.
interface Run {
  record: FileRecord
  // Null for one that's all here, and only has to be saved, or goes by a relay.
  link: Link | null
  relay: string | null
  core: Core | null
  stopped: boolean
  // All here, and being saved: that needs no link.
  storing: boolean
  // Being put where the user finds it: too late to stop.
  committing: boolean
  // When something last moved, for telling a stall.
  moved: number
  done: Promise<void>
  // Called as it stops, for what waits on a relay.
  halted: () => void
}

// Files between contacts, each in a Hypercore of its own that goes over
// whatever connects the two directly: Bluetooth, or the internet once both
// agreed (lib/direct.ts). Offered first; got only once the user says so;
// then saved where they find their files, and the core deleted on both
// sides.
//
// Two people who keep to one relay (lib/only-relay.ts) need no connection: while
// there's none, the one sending leaves it there sealed, piece by piece
// (lib/file-relay.ts), the other gets it once they say yes, and it's taken down.
// Neither waits for the other to have ekho open. Never by any other relay.
//
// Each side says where it is, and only moves forward: the one sending
// `offer`, then `stop`; the one receiving `want`, then `got` or `no`. What
// isn't over is said again whenever they connect or ekho comes back on
// screen, and what's out of date is answered with how it is, so whatever got
// lost sorts itself out. An ending is never answered.
//
// Events: offered (record) for a new one, either way; got (record) when they
// have all of ours; update; moving when
// whether anything does may have changed; wake (contact) when the other side
// is there now for one that's not over; warning (err).
export default class Files extends EventEmitter {
  root: string
  place: Place
  records: FileRecord[]

  _voices: Place | null
  _save: (records: FileRecord[]) => void
  _say: (contact: string, body: string) => boolean
  _relay: FileRelay | null
  _through: (contact: string) => string | null
  // Relays that won't have files, this run, and when to try again what failed.
  _refused: Set<string>
  _rests: Map<FileRecord, number>
  // How often one got nowhere there since it last did, and was lost there.
  // Enough of either and that file doesn't go by a relay again, this run.
  _fails: Map<FileRecord, number>
  _losses: Map<FileRecord, number>
  _unfit: Set<FileRecord>
  _downing: Set<FileRecord>
  _downRests: Map<FileRecord, number>
  // How often one was said again as they seemed not to know.
  _reminds: Map<FileRecord, number>
  _free: () => Promise<number>
  _now: () => number
  _links: Set<Link>
  _runs: Map<FileRecord, Run>
  // Those that ran and gave way, last in line.
  _turns: Map<FileRecord, number>
  _turn: number
  _shown: number
  _tick: ReturnType<typeof setInterval>
  _closed: boolean
  _swept: Promise<void>
  // Being copied from where they were picked.
  _copying: Set<Promise<FileRecord>>
  _discarding: Set<Promise<void>>

  constructor(root: string, place: Place, opts: FilesOptions = {}) {
    super()
    this.root = root
    this.place = place
    this.records = (opts.records ?? []).filter(isRecord)

    this._voices = opts.voices ?? null
    this._save = opts.save ?? noop
    this._say = opts.say ?? (() => false)
    this._relay = opts.relay ?? null
    this._through = opts.through ?? (() => null)
    this._refused = new Set()
    this._rests = new Map()
    this._fails = new Map()
    this._losses = new Map()
    this._unfit = new Set()
    this._downing = new Set()
    this._downRests = new Map()
    this._reminds = new Map()
    this._free = opts.free ?? (async () => Infinity)
    this._now = opts.now ?? Date.now
    this._links = new Set()
    this._runs = new Map()
    this._turns = new Map()
    this._turn = 0
    this._shown = 0
    this._tick = setInterval(() => this.check(), opts.every ?? 15_000)
    this._closed = false
    this._copying = new Set()
    this._discarding = new Set()

    // On its way as ekho closed.
    for (const r of this.records) {
      if (!r.near || r.way !== 'out' || r.state !== 'wanted') continue
      r.state = 'failed'
      r.problem = 'away'
    }
    // Picked, but ekho closed before all of it was copied.
    for (const r of this.records) if (r.state === 'packing') r.state = 'failed'
    for (const r of this.records) {
      if (over(r)) r.folder = null
      // Said again this run: the other side may have been waiting for us.
      else if (goes(r)) {
        r.told = false
        r.said = 0
      }
    }
    const complete = opts.complete !== false && this.records.length === (opts.records ?? []).length
    const keep = new Set(this.records.map((r) => r.folder).filter((f) => f !== null))
    this._swept = complete ? sweep(root, keep).catch((err) => this._warn(err)) : Promise.resolve()
  }

  get(contact: string, way: 'out' | 'in', id: string): FileRecord | null {
    const same = (r: FileRecord) => r.id === id && r.way === way && r.contact === contact
    return this.records.find(same) ?? null
  }

  // Contacts with a file both sides want across: worth connecting to.
  waiting(): string[] {
    const connects = (r: FileRecord) => goes(r) && !r.near && this.relayed(r) === null
    return [...new Set(this.records.filter(connects).map((r) => r.contact))]
  }

  // The relay a file that big goes to someone by, if any.
  relayFor(contact: string, bytes: number): string | null {
    if (this._relay === null || bytes > LARGEST) return null
    const url = this._through(contact)
    return url === null || this._refused.has(url) ? null : url
  }

  // Whether files to someone go by a relay, when they're small enough and it
  // takes them.
  keeps(contact: string): boolean {
    return this._relay !== null && this._through(contact) !== null
  }

  // The same for one there is. One of theirs only if they said it comes so.
  relayed(record: FileRecord): string | null {
    return record.plain ? null : this._offered(record)
  }

  // The same whatever they said, as they hear it from us each time: their side
  // may keep to it later than ours.
  _offered(record: FileRecord): string | null {
    if (record.near || (record.way === 'in' && record.held === undefined)) return null
    return this._unfit.has(record) ? null : this.relayFor(record.contact, record.size)
  }

  // Something changed that may let one go: a relay is up, or kept to.
  go(): void {
    this._restate()
    this._clean()
    this._pump()
  }

  // Whether a file is on its way now, and not just meant to be.
  get moving(): boolean {
    const since = this._now() - STALLED
    if (this.records.some((r) => r.state === 'packing')) return true
    return [...this._runs.values()].some((run) => run.moved > since)
  }

  // Whether this one is.
  runs(record: FileRecord): boolean {
    if (record.near && record.way === 'out') return record.state === 'wanted'
    const run = this._runs.get(record)
    return run !== undefined && run.moved > this._now() - STALLED
  }

  // All here and being saved: too late to stop.
  saves(record: FileRecord): boolean {
    return this._runs.get(record)?.storing === true
  }

  // Offer a file the user picked: copied first, then said. Rejects with
  // EMPTY or NO_SPACE before anything shows.
  async offer(contact: string, picked: Picked): Promise<FileRecord> {
    const copying = this._offer(contact, picked)
    this._copying.add(copying)
    try {
      return await copying
    } finally {
      this._copying.delete(copying)
      picked.close()
    }
  }

  // Rejects with NO_SPACE when one that big can't be sent from here.
  async room(bytes: number): Promise<void> {
    if (bytes + SPARE > (await this._free())) throw new Error('NO_SPACE')
  }

  async _offer(contact: string, picked: Picked): Promise<FileRecord> {
    if (picked.size === 0) throw new Error('EMPTY')
    await this.room(picked.size ?? 0)
    await this._swept
    const now = this._now()
    const encryption = crypto.randomBytes(32)
    const record: FileRecord = {
      id: random(),
      contact,
      way: 'out',
      name: clean(picked.name),
      size: picked.size ?? 0,
      ...(picked.voice === undefined ? {} : { voice: picked.voice }),
      key: null,
      encryption: b4a.toString(encryption, 'hex'),
      folder: random(),
      state: 'packing',
      at: now,
      moved: now,
      have: 0,
      told: false,
      said: 0,
      saving: null,
      saved: null,
      problem: null
    }
    this.records.push(record)
    this._keep()
    this.emit('offered', record)
    this.emit('moving')
    let core: Core | null = null
    try {
      fs.mkdirSync(this.root, { recursive: true })
      core = await open(path.join(this.root, record.folder!), null, encryption)
      let checked = 0
      record.size = await pack(core, this._readable(record, picked.chunks), (bytes) => {
        record.have = bytes
        if (bytes - checked > SPARE / 4) {
          checked = bytes
          this._roomy(record)
        }
        this.emit('update')
      })
      if (record.size === 0) throw new Error('EMPTY')
      record.key = b4a.toString(core.key, 'hex')
      await core.close()
      core = null
      if (record.state !== 'packing') return record
      record.problem = null
      record.have = 0
      record.at = record.moved = this._now()
      record.state = 'offered'
      this._keep()
      this._tell(record)
      this._pump()
    } catch (err) {
      if (record.state === 'packing') {
        record.problem = (err as Error).message === 'NO_SPACE' ? 'space' : null
        this._end(record, 'failed')
        this._warn(err as Error)
      }
    } finally {
      if (core !== null) await core.close().catch(noop)
      // Given up on while it was being copied: its folder couldn't go before.
      if (over(record)) this._discard(record)
      this.emit('moving')
    }
    return record
  }

  // One of theirs that came whole, kept here until the user wants it. With too
  // much waiting, the oldest goes: from whoever sent it, and of all from people
  // who aren't contacts, whose room is their own.
  hold(contact: string, file: SentFile, data: Uint8Array, by: { from: string; saved: boolean }) {
    const record = this._near(contact, 'in', file)
    record.from = by.from
    if (by.saved) record.known = true
    this.records.push(record)
    const waits = (r: FileRecord) => r.near === true && r.way === 'in' && r.state === 'offered'
    const theirs = this.records.filter((r) => waits(r) && r.from === by.from)
    if (!by.saved) for (const r of theirs.slice(0, -EACH)) this._full(r)
    const alike = this.records.filter((r) => waits(r) && r.known === record.known)
    let bytes = alike.reduce((sum, r) => sum + r.size, 0)
    for (const r of alike) {
      if (bytes <= HELD) break
      bytes -= r.size
      this._full(r)
    }

    record.folder = random()
    try {
      const folder = path.join(this.root, record.folder)
      fs.mkdirSync(folder, { recursive: true })
      fs.writeFileSync(path.join(folder, WHOLE), data)
    } catch (err) {
      this._warn(err as Error)
      record.problem = 'space'
      this._end(record, 'failed')
      return
    }
    this._keep()
    this.emit('update')
  }

  // Saved by whoever calls it. Only so many are remembered.
  _full(record: FileRecord): void {
    record.problem = 'full'
    record.state = 'failed'
    record.moved = this._now()
    this._discard(record)
    const gone = this.records.filter((r) => r.problem === 'full')
    for (const r of gone.slice(0, -EACH)) this.records.splice(this.records.indexOf(r), 1)
  }

  // One of ours that goes whole in a message, until `went` says how that was.
  sending(contact: string, file: SentFile): FileRecord {
    const record = this._near(contact, 'out', file)
    record.state = 'wanted'
    this.records.push(record)
    this._keep()
    this.emit('update')
    return record
  }

  went(record: FileRecord, problem: Problem | null, arrived = true): void {
    if (over(record)) return
    record.problem = problem
    if (!arrived) record.unsure = true
    if (problem === null) record.have = record.size
    this._end(record, problem === null ? 'done' : 'failed')
  }

  _near(contact: string, way: 'out' | 'in', file: SentFile): FileRecord {
    const { id, name, size, voice } = file
    const now = this._now()
    return {
      id,
      contact,
      way,
      near: true,
      name,
      size,
      ...(voice === undefined ? {} : { voice }),
      key: null,
      encryption: NONE,
      folder: null,
      state: 'offered',
      at: now,
      moved: now,
      have: 0,
      told: true,
      said: 0,
      saving: null,
      saved: null,
      problem: null
    }
  }

  // Yes to one offered, or try again after something stopped it.
  want(record: FileRecord): void {
    if (record.way !== 'in' || over(record)) return
    if (record.near) {
      record.problem = null
      record.state = 'wanted'
      record.have = record.size
      this._keep()
      this._pump()
      this.emit('update')
      return
    }
    // What's here of it is no use: from the start.
    if (record.problem === 'broken') {
      this._discard(record)
      record.folder = random()
      record.have = 0
    }
    record.problem = null
    if (record.state === 'offered') {
      record.state = 'wanted'
      record.moved = this._now()
      record.folder = random()
      record.told = false
    }
    this._keep()
    this._tell(record)
    this.emit('wake', record.contact)
    this._pump()
    this.emit('update')
  }

  // No to one offered, or not any more, either way.
  stop(record: FileRecord): void {
    if (over(record) || this._runs.get(record)?.committing) return
    this._end(record, record.state === 'offered' && record.way === 'in' ? 'refused' : 'stopped')
    this._tell(record)
  }

  // A contact, or their line in the chat, taken away: its files end too.
  drop(contact: string, id: string | null = null): void {
    for (const r of this.records) {
      if (r.contact === contact && (id === null || r.id === id)) this.stop(r)
    }
  }

  // Two contacts became one: what was the one's is the other's.
  moved(from: string, to: string): void {
    for (const r of this.records) if (r.contact === from) r.contact = to
    for (const link of this._links) if (link.contact === from) link.contact = to
    this._keep()
    this._pump()
  }

  // What was last said to a contact didn't get there after all.
  missed(contact: string): void {
    for (const r of this.records) if (r.contact === contact && saying(r) !== null) r.told = false
  }

  // A link to a contact, proved theirs: what isn't over is said again, and
  // moves over it.
  add(conn: any, contact: string, kind: LinkKind): void {
    const link = { conn, contact, kind }
    this._links.add(link)
    conn.on('close', () => {
      this._links.delete(link)
      for (const run of this._runs.values()) if (run.link === link && !run.storing) this._halt(run)
      this._pump()
    })
    // A faster link: whatever goes over the slower one moves to it.
    for (const run of this._runs.values()) {
      if (run.record.contact !== contact) continue
      // Straight to them, rather than by a relay.
      if (run.relay !== null) {
        // Close by is slower than what's there already.
        if (kind === 'bluetooth' && run.record.way === 'in') continue
        if (goes(run.record) && !run.storing) this._halt(run)
        continue
      }
      if (run.record.way === 'out') run.core?.replicate(conn)
      else if (kind === 'direct' && run.link?.kind === 'bluetooth' && !run.storing) this._halt(run)
    }
    for (const r of this.records) if (r.contact === contact && (!over(r) || !r.told)) this._tell(r)
    this._pump()
  }

  // Back on screen: those we wait for hear from us, so they connect.
  again(): void {
    const before = this._now() - REPEAT
    for (const r of this.records) if (goes(r) && r.said < before) this._tell(r)
  }

  // Said again now, for their phone to connect too.
  nudge(record: FileRecord): void {
    this._tell(record)
  }

  // From a saved contact, over a path that proves them.
  hear(contact: string, body: string): void {
    const said = read(body)
    if (said === null || this._closed) return
    if (said.is === 'offer' || said.is === 'stop') this._onsender(contact, said)
    else this._onreceiver(contact, said)
  }

  // Everything that goes by time: what ran out, what couldn't be said,
  // what stalled.
  check(): void {
    if (this._closed) return
    const now = this._now()
    for (const r of this.records) {
      const idle = !over(r) && r.state !== 'packing' && !this._runs.get(r)?.storing
      if (idle && now - r.moved > KEPT) this._end(r, 'expired')
      if (!r.told && now - r.said > REPEAT) this._tell(r)
    }
    const known = this.records.length
    this.records = this.records.filter((r) => !over(r) || now - r.moved < REMEMBERED)
    if (this.records.length < known) this._keep()
    for (const run of this._runs.values()) {
      if (run.moved > now - STALLED || run.storing) continue
      // Another may have more luck, then this one again.
      this._turns.set(run.record, ++this._turn)
      this._halt(run)
    }
    this.go()
    this.emit('moving')
  }

  async close(): Promise<void> {
    this._closed = true
    clearInterval(this._tick)
    const runs = [...this._runs.values()]
    for (const run of runs) this._halt(run)
    await Promise.all(runs.map((run) => run.done))
    // Each stops at its next chunk.
    await Promise.allSettled(this._copying)
    await this._swept
    await Promise.all(this._discarding)
  }

  // The one sending says something: ours is the one coming in.
  _onsender(contact: string, { id, is, offer }: Said): void {
    const record = this.get(contact, 'in', id)
    if (record === null) {
      if (is === 'offer') this._onoffer(contact, id, offer!)
      return
    }
    if (is === 'stop') {
      if (over(record) || this._runs.get(record)?.committing) return
      this._end(record, 'stopped')
      record.told = true
      return
    }
    // Where it is may have changed.
    if (offer!.when >= (record.heard ?? 0)) {
      record.heard = offer!.when
      if (offer!.held === undefined) delete record.held
      else record.held = offer!.held
      this._keep()
    }
    this._pump()
    // Said again: they don't know what we said since.
    if (record.state !== 'offered') this._tell(record)
    if (record.state === 'wanted') this.emit('wake', contact)
  }

  _onoffer(contact: string, id: string, offer: NonNullable<Said['offer']>): void {
    const now = this._now()
    if (offer.at < now - OLD || offer.at > now + DAY) return
    if (this.records.some((r) => r.key === offer.key)) return
    const waiting = this.records.filter((r) => r.contact === contact && r.state === 'offered')
    if (waiting.length >= WAITING) return
    const record: FileRecord = {
      id,
      contact,
      way: 'in',
      name: clean(offer.name),
      size: offer.size,
      // Nothing that big is one.
      ...(offer.voice === null || offer.size > MOST ? {} : { voice: offer.voice }),
      key: offer.key,
      encryption: offer.encryption,
      folder: null,
      ...(offer.held === undefined ? {} : { held: offer.held }),
      heard: offer.when,
      state: 'offered',
      at: offer.at,
      moved: now,
      have: 0,
      told: true,
      said: 0,
      saving: null,
      saved: null,
      problem: null
    }
    this.records.push(record)
    this._keep()
    this.emit('offered', record)
    this.emit('update')
  }

  // The one receiving says something: ours is the one going out.
  _onreceiver(contact: string, { id, is, held, lacks, when }: Said): void {
    const record = this.get(contact, 'out', id)
    if (record === null) {
      // Lost with our store: they needn't wait for it.
      if (is === 'want') this._say(contact, JSON.stringify({ v: 1, id, is: 'stop' }))
      return
    }
    if (record.state === 'packing') return
    if (over(record)) {
      // Even one we had their word for: they lost track of it, and ours is
      // deleted.
      if (is === 'want') this._say(contact, JSON.stringify({ v: 1, id, is: 'stop' }))
      return
    }
    if (is === 'got' || is === 'no') {
      if (is === 'got') record.have = record.size
      // A no to one they'd said yes to is them stopping it.
      const no = record.state === 'offered' ? 'refused' : 'stopped'
      this._end(record, is === 'got' ? 'done' : no)
      record.told = true
      if (is === 'got') this.emit('got', record)
      return
    }
    // Out of date: a relay hands over what was said in any order.
    if (when !== null && when < (record.heard ?? 0)) return
    if (when !== null) record.heard = when
    if (record.state === 'offered') {
      record.state = 'wanted'
      record.moved = this._now()
      this._keep()
      this.emit('update')
    }
    // Lost there, or taken down: again, from the start.
    if (lacks && stored(record)) this._lost(record)
    if (held === null) record.plain = true
    else delete record.plain
    // They don't know yet, as when what we said came in another order.
    const reminds = this._reminds.get(record) ?? 0
    if (held === false && !lacks && stored(record) && reminds < REMINDS) {
      this._reminds.set(record, reminds + 1)
      this._tell(record)
    }
    // By a relay it needs them no more, but over a link it goes straight.
    const run = this._runs.get(record)
    if (run !== undefined && run.relay !== null && this._link(contact) !== null) this._halt(run)
    this.emit('wake', contact)
    this._pump()
  }

  // Taken by the relay and gone again. One that keeps doing that isn't used.
  _lost(record: FileRecord): void {
    record.up = 0
    const times = (this._losses.get(record) ?? 0) + 1
    this._losses.set(record, times)
    if (times < LOSSES) return
    this._unfit.add(record)
    this._tell(record)
  }

  _stands(record: FileRecord): Stands {
    if (this._offered(record) === null) return 'straight'
    return (record.way === 'in' ? record.held : stored(record)) ? 'there' : 'coming'
  }

  // How one goes changed with no word from them, as when a relay turned out to
  // take no files, or isn't kept to any more: they hear it.
  _restate(): void {
    for (const r of this.records) {
      if (r.near || !r.told || over(r) || saying(r) === null) continue
      if (this._stands(r) !== (r.stands ?? 'straight')) this._tell(r)
    }
  }

  // Say how it stands with one, where there's something to say.
  _tell(record: FileRecord, lacks = false): void {
    const is = record.near ? null : saying(record)
    if (is === null) {
      record.told = true
      return
    }
    const { id, at, name, size, key, encryption, voice } = record
    const stands = this._stands(record)
    const held = stands === 'straight' ? undefined : stands === 'there'
    const when = Math.max(this._now(), (record.dated ?? 0) + 1)
    const offer =
      is === 'offer' ? { at, name, size, key, encryption, voice, held, when } : { held, when }
    record.told = this._say(
      record.contact,
      JSON.stringify({ v: 1, id, is, ...offer, ...(lacks ? { lacks } : {}) })
    )
    if (!record.told) return
    record.said = this._now()
    record.dated = when
    record.stands = stands
    this._keep()
  }

  _end(record: FileRecord, state: FileState): void {
    // Still being copied: its folder goes once that has let go of it.
    const packing = record.state === 'packing'
    record.state = state
    record.moved = this._now()
    record.told = false
    this._turns.delete(record)
    this._rests.delete(record)
    this._fails.delete(record)
    this._losses.delete(record)
    this._reminds.delete(record)
    const run = this._runs.get(record)
    if (run !== undefined) this._halt(run)
    this._takeDown(record)
    this._unfit.delete(record)
    this._keep()
    if (!packing) this._discard(record)
    this.emit('update')
  }

  // Off the relay, once it's over.
  _takeDown(record: FileRecord): void {
    const url = record.way === 'out' ? (record.relay ?? null) : this.relayed(record)
    if (url === null) return
    this._leftAt(record, url)
    this._clean()
  }

  _leftAt(record: FileRecord, url: string): void {
    record.down = [...new Set([...(record.down ?? []), url])]
  }

  // Whatever may still lie on a relay it's no use on, once that's up.
  _clean(): void {
    const now = this._now()
    for (const r of this.records) {
      // Gone by itself since, by its date.
      if (r.down !== undefined && now - r.moved > KEPT + DAY) delete r.down
      const url = r.down?.find((at) => this._relay?.up(at))
      if (url === undefined || this._downing.has(r)) continue
      if ((this._downRests.get(r) ?? 0) > now) continue
      this._downing.add(r)
      this._relay!.drop(url, r.encryption, piecesOf(r.size))
        .then(() => true)
        // One that won't is not asked for ever: they go at their date.
        .catch((err: Error) => err.message === 'RELAY_REFUSED')
        .then((gone) => {
          this._downing.delete(r)
          if (this._closed) return
          if (!gone) {
            this._downRests.set(r, this._now() + STALLED)
            return
          }
          this._downRests.delete(r)
          const left = (r.down ?? []).filter((at) => at !== url)
          if (left.length > 0) r.down = left
          else delete r.down
          this._keep()
        })
    }
  }

  // Delete its core, once nothing has it open.
  _discard(record: FileRecord): void {
    const { folder, saving } = record
    if (folder === null) return
    record.folder = null
    record.saving = null
    const run = this._runs.get(record)
    const deleting = Promise.resolve(run?.done)
      .then(() => (saving === null ? undefined : this._place(record).discard(saving)))
      .catch((err) => this._warn(err))
      .then(() => discard(this.root, folder))
      .catch((err) => this._warn(err))
      .then(() => {
        this._discarding.delete(deleting)
      })
    this._discarding.add(deleting)
  }

  _link(contact: string): Link | null {
    const links = [...this._links].filter((l) => l.contact === contact)
    return links.find((l) => l.kind === 'direct') ?? links[0] ?? null
  }

  // Start whichever can go now: the longest waiting first, so both sides
  // mean the same ones.
  _pump(): void {
    if (this._closed) return
    const turn = (r: FileRecord) => this._turns.get(r) ?? 0
    const next = this.records
      .filter((r) => (goes(r) || this._leaves(r)) && r.problem === null && !this._runs.has(r))
      .filter((r) => !r.near || r.way === 'in')
      .sort((a, b) => turn(a) - turn(b) || a.at - b.at)
    for (const record of next) {
      const running = [...this._runs.keys()].filter((r) => r.way === record.way).length
      if (running >= (record.way === 'in' ? GETTING : GIVING)) continue
      const direct = goes(record) ? this._link(record.contact) : null
      const slow = record.way === 'in' && direct?.kind === 'bluetooth'
      const relay = direct === null || slow ? this._by(record) : null
      const link = relay === null ? direct : null
      // One at a time, or a slow connection has no time for any.
      const busy = [...this._runs.values()].some((r) => r.relay !== null && r.record.way === 'out')
      if (relay !== null && record.way === 'out' && busy) continue
      const whole = record.way === 'in' && record.have === record.size
      if (link === null && relay === null && !whole) continue
      const run: Run = {
        record,
        link,
        relay,
        core: null,
        stopped: false,
        storing: false,
        committing: false,
        moved: this._now(),
        done: Promise.resolve(),
        halted: noop
      }
      this._runs.set(record, run)
      run.done = this._run(run)
        .catch((err) => this._broken(run, err))
        .then(async () => {
          // Closed before it can start again, as only one can have it open.
          if (run.core !== null) await run.core.close().catch(noop)
          this._runs.delete(record)
          this.emit('moving')
          this._pump()
        })
      this.emit('moving')
    }
  }

  // One of ours to leave on a relay before they said yes: they may get it with
  // ekho closed here.
  _leaves(record: FileRecord): boolean {
    return record.way === 'out' && record.state === 'offered' && this._link(record.contact) === null
  }

  // The relay one can go by now.
  _by(record: FileRecord): string | null {
    const url = this.relayed(record)
    if (url === null || (this._rests.get(record) ?? 0) > this._now()) return null
    const done = record.way === 'in' ? record.held !== true : stored(record) && record.relay === url
    if (done) return null
    return this._relay!.up(url) ? url : null
  }

  // Its core can't be read, as after the battery was pulled out. Never tried
  // again by itself. Ours is lost, so they hear it won't come.
  _broken(run: Run, err: Error): void {
    if (run.stopped) return
    this._stuck(run, 'broken', err)
    if (run.record.way === 'in') return
    this._end(run.record, 'failed')
    this._tell(run.record)
  }

  _halt(run: Run): void {
    run.stopped = true
    run.halted()
    // Whatever waits on it hears it's over.
    run.core?.close().catch(noop)
  }

  async _run(run: Run): Promise<void> {
    await this._swept
    const { record } = run
    const { folder, key, encryption } = record
    if (folder === null || run.stopped) return
    if (record.near) {
      const data = await fs.promises.readFile(path.join(this.root, folder, WHOLE))
      return this._store(run, (write) => write(data as Uint8Array))
    }
    const pieces = path.join(this.root, folder, PIECES)
    if (record.way === 'in' && run.relay !== null) {
      if (!(await this._pull(run, pieces))) return
    }
    if (record.way === 'in' && fs.existsSync(pieces) && sizeOf(pieces) === record.size) {
      return this._store(run, (write) => copy(pieces, write))
    }
    const core = await open(
      path.join(this.root, folder),
      record.way === 'in' ? b4a.from(key!, 'hex') : null,
      b4a.from(encryption, 'hex')
    )
    run.core = core
    if (run.stopped) return
    if (record.way === 'out') {
      return run.relay === null ? this._give(run, core) : this._leave(run, core)
    }
    if (!(await this._fetch(run, core))) return
    await this._store(run, (write) => unpack(core, record.size, write))
  }

  // Leave it on the relay for them, from where that got to.
  async _leave(run: Run, core: Core): Promise<void> {
    const { record } = run
    const url = run.relay!
    if (record.relay !== url) {
      // Kept to another since.
      if (record.relay !== undefined) this._leftAt(record, record.relay)
      if (record.down !== undefined) record.down = record.down.filter((at) => at !== url)
      record.relay = url
      record.up = 0
    }
    const pieces = piecesOf(record.size)
    const until = this._now() + KEPT
    while (record.up! < pieces) {
      const from = record.up!
      const count = Math.min(PUTTING, pieces - from)
      const put = async (index: number) => {
        // One after another, as each is worked out on the thread that draws.
        await new Promise((resolve) => setTimeout(resolve, (index - from) * 5))
        if (run.stopped) return
        const data = await piece(core, index)
        if (run.stopped) return
        await this._relay!.put(url, record.encryption, index, data, until)
      }
      const all = Promise.all(Array.from({ length: count }, (_, i) => put(from + i)))
      if (!(await this._answered(run, all))) return
      record.up = from + count
      this._fails.delete(record)
      this._across(run, Math.min(record.up * PIECE, record.size))
      this._keep()
    }
    // It's there, and not with them yet.
    record.have = 0
    this._keep()
    this._tell(record)
    this.emit('update')
  }

  // Get it from the relay, from where that got to: whether it's all here.
  async _pull(run: Run, file: string): Promise<boolean> {
    const { record } = run
    // Written whole pieces at a time, but for when the phone went off.
    let have = fs.existsSync(file) ? sizeOf(file) : 0
    fs.mkdirSync(path.dirname(file), { recursive: true })
    if (have > record.size || (have < record.size && have % PIECE > 0)) {
      fs.rmSync(file)
      have = 0
    }
    if (room(record) - have > (await this._free())) return this._stuck(run, 'space')
    while (have < record.size && !run.stopped) {
      const from = have / PIECE
      const count = Math.min(PULLING, piecesOf(record.size) - from)
      let pieces: Uint8Array[] = []
      const asked = this._relay!.get(run.relay!, record.encryption, from, count)
      const here = asked.then((all) => {
        pieces = all
      })
      if (!(await this._answered(run, here))) return false
      if (pieces.length === 0) {
        // Gone from there: they leave it anew.
        record.held = false
        this._keep()
        this._tell(record, true)
        return false
      }
      const long = (i: number) => Math.min(PIECE, record.size - (from + i) * PIECE)
      if (pieces.some((data, i) => data.byteLength !== long(i))) {
        this._end(record, 'failed')
        this._tell(record)
        return false
      }
      append(file, pieces)
      this._fails.delete(record)
      have += pieces.reduce((sum, data) => sum + data.byteLength, 0)
      this._across(run, have)
    }
    return !run.stopped
  }

  // Whether a relay did what it was asked. If not it's tried again in a while,
  // or not at all once it said it won't.
  async _answered(run: Run, asked: Promise<unknown>): Promise<boolean> {
    const halted = new Promise<void>((resolve) => (run.halted = resolve))
    try {
      await Promise.race([asked, halted])
      return !run.stopped
    } catch (err) {
      if (run.stopped) return false
      const { message } = err as Error
      if (!message.startsWith('RELAY_')) throw err
      this._warn(new Error(message + ' for a file'))
      this._rests.set(run.record, this._now() + REST)
      const fails = (this._fails.get(run.record) ?? 0) + 1
      this._fails.set(run.record, fails)
      if (message === 'RELAY_REFUSED') this._refused.add(run.relay!)
      if (fails >= FAILS) this._unfit.add(run.record)
      // They hear it doesn't come that way.
      this._restate()
      this.emit('update')
      return false
    }
  }

  // Let them get it, for as long as it isn't stopped.
  async _give(run: Run, core: Core): Promise<void> {
    const { record } = run
    // Counted once it's off this phone, not when it's handed over: all of a
    // photo is at once, and the count would then stand still while it goes. It
    // moves a batch at a time, as each connection says all it had is gone:
    // here, what each was handed since it was last asked.
    const handed = new Map<Stream, number>()
    let gone = record.have
    let least = 0
    const count = async (stream: Stream) => {
      for (let bytes = handed.get(stream)!; bytes > 0; bytes = handed.get(stream)!) {
        handed.set(stream, 0)
        if (!(await stream.flush()) || run.stopped) break
        gone = Math.max(gone + bytes, least)
        this._across(run, Math.min(gone, record.size))
      }
      handed.delete(stream)
    }
    core.on('upload', (index, bytes, { stream }) => {
      run.moved = this._now()
      // They ask for no more than this ahead of what they have, over whichever
      // link: all that says how far they are once ekho was closed halfway.
      least = Math.max(least, (index - WINDOW.direct) * BLOCK)
      const counting = handed.has(stream)
      handed.set(stream, (handed.get(stream) ?? 0) + bytes)
      // Once this one is written, which Hypercore does right after saying so.
      if (!counting) queueMicrotask(() => count(stream))
    })
    const closed = new Promise<void>((resolve) => (core as any).once('close', resolve))
    for (const link of this._links) {
      if (link.contact === record.contact) core.replicate(link.conn)
    }
    await closed
  }

  // Get all of it, a window at a time: whether it's all here, and what it
  // was said to be.
  async _fetch(run: Run, core: Core): Promise<boolean> {
    const { record, link } = run
    if (whole(core, record.size)) return true
    if (link === null) {
      // Not all here after all: it waits for them like any other.
      record.have = core.contiguousLength * BLOCK
      return false
    }
    const blocks = blocksOf(record.size)
    const window = WINDOW[link.kind]
    // Not what was offered: dropped as soon as they say so, not once it's
    // filled the disk.
    let wrong = false
    const check = () => {
      if (core.length <= blocks && core.byteLength <= record.size) return
      wrong = true
      core.close().catch(noop)
    }
    core.on('append', check)
    check()
    // Those asked for now come in any order: all here before that, some of them
    // from before a link dropped, and how many came since.
    let before = 0
    let came = 0
    core.on('download', () => {
      run.moved = this._now()
      this._across(run, Math.min((before + ++came) * BLOCK, record.size))
    })
    let checked = -1
    let linked = false
    while (!wrong && core.contiguousLength < blocks) {
      const start = core.contiguousLength
      // Room for the rest, and for the copy that's saved in the end.
      if (checked === -1 || start - checked > 1024) {
        checked = start
        const need = room(record) - start * BLOCK
        if (need > (await this._free())) return this._stuck(run, 'space')
        if (run.stopped) return false
      }
      // Only once there's room: opened and closed at once, the other side
      // may miss it opening again.
      if (!linked) {
        linked = true
        core.replicate(link.conn)
      }
      const end = Math.min(start + window, blocks)
      came = 0
      before = start
      for (let i = start; i < end; i++) if (await core.has(i)) before++
      if (run.stopped) return false
      if (wrong) break
      // False when it's closed: never taken as having arrived.
      const arrived = await core.download({ start, end }).done()
      if (run.stopped) return false
      if (wrong) break
      if (!arrived) return false
      this._across(run, Math.min(core.contiguousLength * BLOCK, record.size))
    }
    if (!wrong && whole(core, record.size)) return true
    this._end(record, 'failed')
    this._tell(record)
    return false
  }

  // Save it where the user finds it. Only once that's on the disk, and
  // written down, do they hear we have it, as then they delete theirs.
  async _store(
    run: Run,
    all: (write: (chunk: Uint8Array) => Promise<void>) => Promise<void>
  ): Promise<void> {
    const { record } = run
    const place = this._place(record)
    run.storing = true
    try {
      if (record.saving !== null) await place.discard(record.saving).catch(noop)
      const saving = await place.create(record.name, record)
      record.saving = saving.ref
      try {
        this._save(this.records)
        await all(async (chunk) => {
          if (run.stopped) throw new Error('STOPPED')
          await saving.write(chunk)
          run.moved = this._now()
        })
      } catch (err) {
        saving.close()
        throw err
      }
      if (run.stopped) return saving.close()
      run.committing = true
      record.saved = await saving.commit()
      record.saving = null
    } catch (err) {
      run.committing = false
      if (!run.stopped) this._stuck(run, 'save', err as Error)
      return
    }
    record.state = 'done'
    record.have = record.size
    record.moved = this._now()
    record.told = false
    try {
      this._save(this.records)
    } catch (err) {
      // Not written down: a restart would want it again, so they keep it.
      record.state = 'wanted'
      this._stuck(run, 'save', err as Error)
      return
    }
    this._tell(record)
    this._takeDown(record)
    this._discard(record)
    this.emit('update')
  }

  _place(record: FileRecord): Place {
    return record.voice === undefined ? this.place : (this._voices ?? this.place)
  }

  // It can't go on until the user does something.
  _stuck(run: Run, problem: Problem, err: Error | null = null): false {
    run.record.problem = problem
    if (err !== null) this._warn(err)
    this._keep()
    this.emit('update')
    return false
  }

  _across(run: Run, bytes: number): void {
    const { record } = run
    run.moved = this._now()
    record.moved = run.moved
    if (bytes <= record.have) return
    record.have = bytes
    // A few times a second is plenty to show.
    if (run.moved - this._shown < 250 && bytes < record.size) return
    this._shown = run.moved
    this.emit('update')
  }

  async *_readable(record: FileRecord, chunks: AsyncIterable<Uint8Array>) {
    for await (const chunk of chunks) {
      if (record.state !== 'packing' || this._closed) throw new Error('STOPPED')
      if (record.problem === 'space') throw new Error('NO_SPACE')
      yield chunk
    }
  }

  // While copying, the rest of the phone fills up too.
  _roomy(record: FileRecord): void {
    this._free()
      .then((free) => {
        if (free < SPARE) record.problem = 'space'
      })
      .catch(noop)
  }

  _keep(): void {
    try {
      this._save(this.records)
    } catch (err) {
      this._warn(err as Error)
    }
  }

  _warn(err: Error): void {
    if (!this._closed) this.emit('warning', err)
  }
}

// The size of the biggest, as far as they say.
export function biggest(files: Picked[]): number {
  return Math.max(0, ...files.map((f) => f.size ?? 0))
}

// How much has to be free to get one: it's here twice while it's saved.
export function room(record: FileRecord): number {
  return record.size * 2 + SPARE
}

export function over(record: FileRecord): boolean {
  const { state } = record
  return state !== 'packing' && state !== 'offered' && state !== 'wanted'
}

// Whether all of one of ours is on the relay.
export function stored(record: FileRecord): boolean {
  return record.relay !== undefined && record.up! >= piecesOf(record.size)
}

async function piece(core: Core, index: number): Promise<Uint8Array> {
  const first = (index * PIECE) / BLOCK
  const blocks: Uint8Array[] = []
  for (let i = first; i < Math.min(first + PIECE / BLOCK, core.length); i++) {
    blocks.push((await core.get(i, { wait: false }))!)
  }
  return b4a.concat(blocks)
}

function sizeOf(file: string): number {
  return fs.statSync(file).size
}

// On the disk once it returns: what's counted as here after a restart is.
function append(file: string, pieces: Uint8Array[]): void {
  const fd = fs.openSync(file, 'a')
  try {
    const data = b4a.concat(pieces)
    for (let at = 0; at < data.byteLength;) at += fs.writeSync(fd, data, at)
    fs.fsyncSync(fd)
  } finally {
    fs.closeSync(fd)
  }
}

async function copy(file: string, write: (chunk: Uint8Array) => Promise<void>): Promise<void> {
  const size = sizeOf(file)
  const fd = fs.openSync(file, 'r')
  try {
    for (let at = 0; at < size;) {
      const chunk = b4a.alloc(Math.min(PIECE, size - at))
      const bytes = fs.readSync(fd, chunk, 0, chunk.byteLength, at)
      if (bytes === 0) throw new Error('INCOMPLETE')
      await write(chunk.subarray(0, bytes))
      at += bytes
    }
  } finally {
    fs.closeSync(fd)
  }
}

function goes(record: FileRecord): boolean {
  return record.state === 'wanted'
}

function saying(record: FileRecord): Said['is'] | null {
  const { state, way } = record
  if (way === 'out') {
    if (state === 'offered' || state === 'wanted') return 'offer'
    return state === 'stopped' || state === 'expired' || state === 'failed' ? 'stop' : null
  }
  if (state === 'offered') return null
  if (state === 'wanted') return 'want'
  return state === 'done' ? 'got' : 'no'
}

function read(body: string): Said | null {
  if (body.length > MAX) return null
  let s: any
  try {
    s = JSON.parse(body)
  } catch {
    return null
  }
  if (typeof s !== 'object' || s === null || s.v !== 1 || !isHex(s.id, 32)) return null
  if (!['offer', 'stop', 'want', 'got', 'no'].includes(s.is)) return null
  const held = typeof s.held === 'boolean' ? s.held : null
  const when = Number.isSafeInteger(s.when) ? s.when : null
  if (s.is !== 'offer') {
    return { id: s.id, is: s.is, offer: null, held, lacks: s.lacks === true, when }
  }
  if (!Number.isSafeInteger(s.size) || s.size <= 0 || !Number.isSafeInteger(s.at)) return null
  if (typeof s.name !== 'string' || !isHex(s.key, 64) || !isHex(s.encryption, 64)) return null
  const { at, name, size, key, encryption } = s
  const voice = readVoice(s.voice)
  const by = held === null ? {} : { held }
  const offer = { at, name, size, key, encryption, voice, when: when ?? at, ...by }
  return { id: s.id, is: 'offer', offer, held, lacks: false, when }
}

// A name safe to show and to save under, whoever chose it: no folders, no
// characters that don't show or turn the text around, not hidden, and not
// so long its ending can't be seen.
export function clean(name: string): string {
  // Another app's can be of any length: both ends are all that's looked at.
  const near = name.length > 1000 ? name.slice(0, 500) + name.slice(-500) : name
  const plain = near
    .replace(/^.*[/\\]/s, '')
    .replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '')
    .replace(/[<>:"|?*]/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|[.\s]+$/g, '')
  if (plain === '') return 'file'
  const chars = [...plain]
  if (chars.length <= 80) return plain
  const dot = plain.lastIndexOf('.')
  const ending = dot > 0 ? [...plain.slice(dot)] : []
  if (ending.length > 12) return chars.slice(0, 80).join('')
  return chars.slice(0, 80 - ending.length).join('') + ending.join('')
}

const STATES = ['packing', 'offered', 'wanted', 'done', 'refused', 'stopped', 'expired', 'failed']

function isRecord(r: any): r is FileRecord {
  return (
    typeof r === 'object' &&
    r !== null &&
    isHex(r.id, 32) &&
    typeof r.contact === 'string' &&
    (r.way === 'in' || r.way === 'out') &&
    typeof r.name === 'string' &&
    Number.isSafeInteger(r.size) &&
    (r.key === null || isHex(r.key, 64)) &&
    isHex(r.encryption, 64) &&
    (r.folder === null || isHex(r.folder, 32)) &&
    STATES.includes(r.state) &&
    (r.near === undefined || r.near === true) &&
    (r.relay === undefined || (typeof r.relay === 'string' && Number.isSafeInteger(r.up))) &&
    (r.held === undefined || typeof r.held === 'boolean') &&
    (r.down === undefined || (Array.isArray(r.down) && r.down.every(isString))) &&
    (r.dated === undefined || Number.isFinite(r.dated)) &&
    (r.heard === undefined || Number.isFinite(r.heard)) &&
    (r.voice === undefined || readVoice(r.voice) !== null) &&
    (r.near === true
      ? r.way === 'out' || over(r) || r.folder !== null
      : (r.state !== 'wanted' || (r.key !== null && r.folder !== null)) &&
        (r.state !== 'offered' || r.key !== null)) &&
    Number.isFinite(r.moved)
  )
}

function isString(value: unknown): boolean {
  return typeof value === 'string'
}

function isHex(value: unknown, length: number): boolean {
  return typeof value === 'string' && value.length === length && /^[0-9a-f]+$/.test(value)
}

function random(): string {
  return b4a.toString(crypto.randomBytes(16), 'hex')
}

function noop() {}
