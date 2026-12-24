// A release of ekho, as it's told to those running an older one: an event on
// the relays, signed by a key only the release job has. Written there on Node
// (scripts/release-notice.ts) and read here, so nothing is imported.

export interface Release {
  // As `0.83.0`.
  version: string
  // What's new, as on GitHub's release; empty when there's nothing to notice.
  notes: string
}

// Newest per key and name: a relay keeps only the last release's.
export const KIND = 30078
export const NAME = 'casa.cassidy.ekho/release'

// The most said of a release: it's asked for by every ekho, and kept in a
// linked device's feed for good.
const LONGEST = 4000

const VERSION = /^\d{1,4}\.\d{1,3}\.\d{1,3}$/

// The event for a release, to be signed. `on` is where it can be had
// (Bare.platform): a Mac build can fail while the phone's is out.
export function notice(
  release: Release,
  on: string[],
  at: number
): { kind: number; created_at: number; tags: string[][]; content: string } {
  const content = JSON.stringify({ version: release.version, notes: short(release.notes), on })
  return { kind: KIND, created_at: at, tags: [['d', NAME]], content }
}

// What an event says, null when it isn't one of these.
export function read(content: string): (Release & { on: string[] }) | null {
  let said: any
  try {
    said = JSON.parse(content)
  } catch {
    return null
  }
  if (typeof said?.version !== 'string' || !VERSION.test(said.version)) return null
  if (typeof said.notes !== 'string' || !Array.isArray(said.on)) return null
  return { version: said.version, notes: short(said.notes), on: said.on }
}

export function newer(a: string, b: string): boolean {
  return codeOf(a) > codeOf(b)
}

// Android's number for a version, as bare-build makes it.
export function codeOf(version: string): number {
  const [major, minor, patch] = version.split('.').map(Number)
  return major * 1_000_000 + minor * 1_000 + patch
}

export function versionOf(code: number): string {
  return [Math.floor(code / 1_000_000), Math.floor(code / 1_000) % 1_000, code % 1_000].join('.')
}

// Cut between lines.
function short(notes: string): string {
  if (notes.length <= LONGEST) return notes
  const cut = notes.slice(0, LONGEST)
  return cut.slice(0, Math.max(0, cut.lastIndexOf('\n')))
}

export interface Line {
  kind: 'heading' | 'item' | 'text'
  // An item's first words, which say what it is.
  lead: string
  text: string
}

// Notes as lines to draw, the Markdown gone: the pull requests' "What's new"
// sections, so headings, bullets led by a few words in bold, and paragraphs.
export function linesOf(notes: string): Line[] {
  const lines: Line[] = []
  let open = false
  for (const raw of notes.split('\n')) {
    const line = raw.trim()
    if (line === '' || /^(!\[|<)/.test(line)) {
      open = false
      continue
    }
    const heading = /^#+\s+(.*)$/.exec(line)
    const bullet = /^(?:[-*+]|\d+\.)\s+(.*)$/.exec(line)
    if (heading !== null) {
      lines.push({ kind: 'heading', lead: '', text: plain(heading[1]) })
      open = false
    } else if (bullet !== null || !open) {
      const said = bullet?.[1] ?? line
      const lead = /^\*\*([^*]+)\*\*\s*(.*)$/.exec(said)
      lines.push({
        kind: bullet === null ? 'text' : 'item',
        lead: plain(lead?.[1] ?? ''),
        text: plain(lead?.[2] ?? said)
      })
      open = true
    } else {
      const last = lines[lines.length - 1]
      last.text = (last.text + ' ' + plain(line)).trim()
    }
  }
  return lines
}

function plain(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\*\*|`/g, '')
    .trim()
}
