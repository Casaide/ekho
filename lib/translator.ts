import EventEmitter from 'bare-events'
import type { ModelFiles } from './bergamot.ts'

// A loaded translation model: texts in, translations out, in order.
export interface Model {
  runBatch(texts: string[]): Promise<string[]>
  unload(): Promise<unknown>
}

// The most texts waiting, how many go to the model at once, and the pause
// between batches, in milliseconds.
const QUEUE = 60
const BATCH = 8
const PAUSE = 50

export type TranslatorState = 'off' | 'downloading' | 'loading' | 'on' | 'failed'

// Text in one language, in another, on this device, with one model. Off until
// started; then the model is fetched once (`files`, with progress) and
// loaded (`open`). Each text is translated once: kept for the session, and
// beyond it when given `kept`.
//
// Translating runs on its own, never on the way to showing anything:
// `translation` only reads what's known, `want` and `translate` ask. What's
// asked goes newest first, in small batches with a pause between, and at
// most QUEUE wait: older asks are dropped, as the newest are what's on
// screen. `detect`: what `want` takes without being forced; `prepare`: what
// the model is given for a text.
//
// Events: change, when the state or progress changed; translated (texts),
// once per batch.
export default class Translator extends EventEmitter {
  files: (onprogress: (done: number) => void) => Promise<ModelFiles>
  open: (files: ModelFiles) => Promise<Model>
  detect: (text: string) => boolean
  prepare: (text: string) => string
  kept: {
    get(text: string): Promise<string | null>
    put(text: string, out: string): Promise<unknown>
  } | null
  state: TranslatorState
  // While downloading, the share done, 0 to 1; when failed, why.
  progress: number
  error: string | null

  _model: Model | null
  // Every model not unloaded yet, one being turned off included.
  _loaded: Set<Model>
  _known: Map<string, string>
  _queue: string[]
  // Looked for among those kept already; and those with the model now.
  _looked: Set<string>
  _busy: string[]
  _running: boolean
  // Which start this is: one stopped, or started again, meanwhile gives up.
  _turn: number
  // Under way, and shared by a start that comes before it's done; and what
  // the model has now, waited for before it's unloaded.
  _fetching: Promise<ModelFiles> | null
  _batch: Promise<string[]> | null

  constructor(
    files: (onprogress: (done: number) => void) => Promise<ModelFiles>,
    open: (files: ModelFiles) => Promise<Model>,
    opts: {
      detect?: (text: string) => boolean
      prepare?: (text: string) => string
      kept?: Translator['kept']
    } = {}
  ) {
    super()
    this.files = files
    this.open = open
    this.detect = opts.detect ?? (() => false)
    this.prepare = opts.prepare ?? ((text) => text)
    this.kept = opts.kept ?? null
    this.state = 'off'
    this.progress = 0
    this.error = null
    this._model = null
    this._loaded = new Set()
    this._known = new Map()
    this._queue = []
    this._looked = new Set()
    this._busy = []
    this._running = false
    this._turn = 0
    this._fetching = null
    this._batch = null
  }

  async start(): Promise<void> {
    if (this.state !== 'off' && this.state !== 'failed') return
    const turn = ++this._turn
    this._set('downloading')
    try {
      const files = await this._fetch()
      // Turned off meanwhile: left off.
      if (this._turn !== turn) return
      this._set('loading')
      const model = await this.open(files)
      this._loaded.add(model)
      if (this._turn !== turn) return void (await this._unload(model))
      this._model = model
      this._set('on')
      this._run()
    } catch (err) {
      if (this._turn !== turn) return
      this.error = (err as Error).message
      this._set('failed')
    }
  }

  // One download, however many starts wait for it.
  async _fetch(): Promise<ModelFiles> {
    this._fetching ??= this.files((done) => {
      this.progress = done
      if (this.state === 'downloading') this.emit('change')
    })
    try {
      return await this._fetching
    } finally {
      this._fetching = null
    }
  }

  async stop(): Promise<void> {
    const model = this._model
    this._turn++
    this._model = null
    this._queue = []
    this._set('off')
    if (model === null) return
    // Unloaded under it, a batch might never come back.
    await this._batch?.catch(() => {})
    await this._unload(model)
  }

  // For when ekho ends: every model is told to unload before this returns, as
  // no timer or I/O runs after. One left loaded keeps the process waiting for
  // it for good, its window gone. Unloading ends a batch under way, which
  // nobody is told of: there's no screen left to show it on.
  close(): void {
    this.removeAllListeners()
    this._turn++
    this._model = null
    this._queue = []
    for (const model of this._loaded) this._unload(model).catch(() => {})
  }

  // Once each, whoever asks: turned off, then closed before that was done.
  async _unload(model: Model): Promise<void> {
    if (this._loaded.delete(model)) await model.unload()
  }

  // The translation of a text: ready, or null while it's on its way
  // (`translated` says when), and null for one not asked for that `detect`
  // doesn't pick, or when off.
  translation(text: string): string | null {
    return this._known.get(text) ?? null
  }

  // Whether it's on its way: asked for, and not back yet.
  pending(text: string): boolean {
    return this._model !== null && (this._busy.includes(text) || this._queue.includes(text))
  }

  // Translate these, oldest first, if `detect` takes them: as they arrive,
  // and the latest of a conversation as it opens.
  want(texts: string[]): void {
    for (const text of texts) {
      if (!this.detect(text) || this._known.has(text) || this._busy.includes(text)) continue
      // Asked again, it's what's on screen now: next.
      this._queue = this._queue.filter((waiting) => waiting !== text)
      this._queue.push(text)
    }
    if (this._queue.length > QUEUE) this._queue.splice(0, this._queue.length - QUEUE)
    this._run()
  }

  // Translate this text whatever it looks like: its translation comes from
  // `translation` once `translated` says so.
  translate(text: string): void {
    if (this._known.has(text) || this._busy.includes(text)) return
    if (this._queue.includes(text)) return
    this._queue.push(text)
    this._run()
  }

  // Kept ones first and all at once, as they take no time; then newest
  // first, a few at a time, from the model, with a pause after each so the
  // app keeps up.
  async _run(): Promise<void> {
    if (this._running || this._model === null || this._queue.length === 0) return
    this._running = true
    await this._recall()
    const fresh = this._queue.splice(-BATCH).reverse()
    const model = this._model
    if (fresh.length > 0 && model !== null) {
      this._busy = fresh
      try {
        this._batch = model.runBatch(fresh.map(this.prepare))
        const out = await this._batch
        fresh.forEach((text, i) => {
          const english = out[i].trim()
          this._known.set(text, english)
          // Not kept (the store closed, say): done again next session.
          this.kept?.put(text, english).catch(() => {})
        })
      } catch {
        // A text the model can't take stays as written.
        for (const text of fresh) this._known.set(text, text)
      }
      this._batch = null
      this._busy = []
      this.emit('translated', fresh)
    }
    await new Promise((resolve) => setTimeout(resolve, PAUSE))
    this._running = false
    this._run()
  }

  // Those waiting that were translated before.
  async _recall(): Promise<void> {
    if (this.kept === null) return
    const asked = this._queue.filter((text) => !this._looked.has(text))
    for (const text of asked) this._looked.add(text)
    const kept = await Promise.all(asked.map((text) => this._kept(text)))
    const found = asked.filter((_text, i) => kept[i] !== null)
    if (found.length === 0) return
    asked.forEach((text, i) => {
      if (kept[i] !== null) this._known.set(text, kept[i]!)
    })
    this._queue = this._queue.filter((text) => !found.includes(text))
    this.emit('translated', found)
  }

  // What was kept from before; null if nothing was, or the store can't say.
  async _kept(text: string): Promise<string | null> {
    try {
      return await this.kept!.get(text)
    } catch {
      return null
    }
  }

  _set(state: TranslatorState): void {
    this.state = state
    if (state !== 'failed') this.error = null
    this.emit('change')
  }
}

// Some Bulgarian in it, most likely, on this mesh: a word in Cyrillic of two
// letters or more, or two of any length. People mix in English terms
// ("колко е hop to gw"), which the model leaves as they are.
export function bulgarian(text: string): boolean {
  const words = (text.match(/\p{L}+/gu) ?? []).filter((w) => /\p{Script=Cyrillic}/u.test(w))
  return words.length >= 2 || words.some((w) => w.length >= 2)
}

// What the Bulgarian model is given: Bulgarian typed in Latin letters is
// spelled in Cyrillic first, as the model reads Cyrillic.
export function forModel(text: string): string {
  return latin(text) && !bulgarian(text) ? cyrillic(text) : text
}

// Mostly Latin letters.
function latin(text: string): boolean {
  const letters = text.match(/\p{L}/gu) ?? []
  return letters.filter((c) => /[a-z]/i.test(c)).length * 2 > letters.length
}

// Bulgarian typed in Latin letters, as people do in chat, in Cyrillic: the
// official transliteration backwards, plus chat habits (4 for ч, 6 for ш,
// w for в, q for я). Rough, but enough for the model to read.
const PAIRS: [string, string][] = [
  ['sht', 'щ'],
  ['sh', 'ш'],
  ['ch', 'ч'],
  ['zh', 'ж'],
  ['ts', 'ц'],
  ['yu', 'ю'],
  ['ju', 'ю'],
  ['ya', 'я'],
  ['ja', 'я'],
  ['a', 'а'],
  ['b', 'б'],
  ['c', 'ц'],
  ['d', 'д'],
  ['e', 'е'],
  ['f', 'ф'],
  ['g', 'г'],
  ['h', 'х'],
  ['i', 'и'],
  ['j', 'й'],
  ['k', 'к'],
  ['l', 'л'],
  ['m', 'м'],
  ['n', 'н'],
  ['o', 'о'],
  ['p', 'п'],
  ['q', 'я'],
  ['r', 'р'],
  ['s', 'с'],
  ['t', 'т'],
  ['u', 'у'],
  ['v', 'в'],
  ['w', 'в'],
  ['x', 'кс'],
  ['y', 'ъ'],
  ['z', 'з']
]

export function cyrillic(text: string): string {
  // 4 and 6 stand for letters only inside a word, not in "at 6".
  const spelled = text
    .replace(/(?<=\p{L})4|4(?=\p{L})/gu, 'ч')
    .replace(/(?<=\p{L})6|6(?=\p{L})/gu, 'ш')
  let out = ''
  let i = 0
  outer: while (i < spelled.length) {
    for (const [from, to] of PAIRS) {
      const part = spelled.slice(i, i + from.length)
      if (part.toLowerCase() !== from) continue
      out +=
        part[0] === part[0].toUpperCase() && part[0] !== part[0].toLowerCase()
          ? to[0].toUpperCase() + to.slice(1)
          : to
      i += from.length
      continue outer
    }
    out += spelled[i]
    i++
  }
  return out
}
