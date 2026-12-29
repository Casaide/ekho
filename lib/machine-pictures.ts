import b4a from 'b4a'

// A picture from a machine (a script, Claude's nudge), over Nostr, where one
// message holds 16 KB: in parts, each sent as app data and so sealed and
// signed like its words, put back together here. Only from a machine you
// added (Messenger drops the rest before this). Nothing is fetched from
// anywhere: the picture is in the parts.
//
// A part's body: { id, i, n, type, name, data } with `data` base64, `i` from
// 0 and `n` parts in all, the same `id`, `type` and `name` in each.
export const TYPE = 'ekho/picture'

// At most so many parts, each at most so big, so a picture is at most about
// 350 KB; what isn't whole after a while is forgotten.
export const PARTS = 32
export const PART = 11 * 1024
const WAIT = 10 * 60_000
const OPEN = 4
const TYPES = ['image/jpeg', 'image/png', 'image/webp']

export interface Picture {
  name: string
  type: string
  data: Uint8Array
}

interface Coming {
  from: string
  type: string
  name: string
  parts: (Uint8Array | null)[]
  at: number
}

export default class MachinePictures {
  _coming = new Map<string, Coming>()
  _now: () => number

  constructor(now: () => number) {
    this._now = now
  }

  // The whole picture once this was its last part, else null.
  take(from: string, body: string): Picture | null {
    const part = read(body)
    if (part === null) return null
    this._forget()
    const key = from + ':' + part.id
    let coming = this._coming.get(key)
    if (coming === undefined) {
      if ([...this._coming.values()].filter((c) => c.from === from).length >= OPEN) return null
      coming = {
        from,
        type: part.type,
        name: part.name,
        parts: new Array(part.n).fill(null),
        at: this._now()
      }
      this._coming.set(key, coming)
    }
    const same =
      coming.parts.length === part.n && coming.type === part.type && coming.name === part.name
    if (!same) return null
    coming.parts[part.i] = part.data
    if (coming.parts.includes(null)) return null
    this._coming.delete(key)
    return { name: coming.name, type: coming.type, data: b4a.concat(coming.parts as Uint8Array[]) }
  }

  _forget(): void {
    const since = this._now() - WAIT
    for (const [key, c] of this._coming) if (c.at < since) this._coming.delete(key)
  }
}

function read(
  body: string
): { id: string; i: number; n: number; type: string; name: string; data: Uint8Array } | null {
  let p: any
  try {
    p = JSON.parse(body)
  } catch {
    return null
  }
  if (typeof p?.id !== 'string' || !/^[0-9a-f]{8,64}$/.test(p.id)) return null
  if (!Number.isInteger(p.n) || p.n < 1 || p.n > PARTS) return null
  if (!Number.isInteger(p.i) || p.i < 0 || p.i >= p.n) return null
  if (!TYPES.includes(p.type) || typeof p.name !== 'string' || p.name.length > 100) return null
  if (typeof p.data !== 'string') return null
  const data = b4a.from(p.data, 'base64')
  if (data.byteLength === 0 || data.byteLength > PART) return null
  return { id: p.id, i: p.i, n: p.n, type: p.type, name: p.name, data }
}
