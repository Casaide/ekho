// What a release tells testers, taken from the "What's new" section of each
// pull request it ships. The section is plain bullets, each leading with a few
// words in bold, optionally under `### Fixed` and the like. GitHub's release
// gets the whole section; Play's "what's new" gets the bold words only, since
// it holds 500 characters.

type Item = { bullet: boolean; lines: string[] }
type Group = { name: string; items: Item[] }

const HEADING = /^##\s+what['’]s new\s*$/i
const END = /^(##\s|---\s*$)/
const SUBHEADING = /^###\s+(.+?)\s*$/
const BULLET = /^([-*+]|\d+\.)\s/
const LEAD = /^([-*+]|\d+\.)\s+\*\*([^*]+)\*\*/
const QUIET = /^nothing (you['’]ll|to) notice/i
const PLACEHOLDER = '**A few words.**'
export const NONE = "Nothing you'll notice in this one: fixes behind the scenes."

export function whatsNew(body: string | null): string {
  const text = (body || '').replace(/\r\n/g, '\n').replace(/<!--[\s\S]*?-->/g, '')
  const lines = text.split('\n')
  const start = lines.findIndex((line) => HEADING.test(line))
  if (start === -1) return ''

  const rest = lines.slice(start + 1)
  const end = rest.findIndex((line) => END.test(line))
  return (end === -1 ? rest : rest.slice(0, end)).join('\n').trim()
}

export function problems(section: string): string[] {
  if (section.trim() === '') {
    return [
      'No "## What\'s new" section, or it\'s empty. List what testers will notice, ' +
        'each line leading with a few words in bold, or say "Nothing you\'ll notice."'
    ]
  }

  const lines = section.split('\n')
  const quiet = lines.some((line) => QUIET.test(line.trim()))
  if (!quiet && !lines.some((line) => LEAD.test(line))) {
    return [
      'List what testers will notice as bullets, each leading with a few words in bold, or say "Nothing you\'ll notice."'
    ]
  }

  const found = []
  for (const line of lines) {
    if (BULLET.test(line) && !LEAD.test(line)) {
      found.push(`Lead with a few words in bold: ${line}`)
    } else if (line.includes(PLACEHOLDER)) {
      found.push(`Still the template's example: ${line}`)
    }
  }
  return found
}

export function releaseNotes(sections: string[]): string {
  const groups = merge(sections)
  if (groups.length === 0) return `## What's new\n\n${NONE}`

  const out: string[] = []
  for (const group of groups) {
    if (out.length > 0) out.push('')
    out.push(`## ${group.name}`)

    let last: Item | null = null
    for (const item of group.items) {
      if (last === null || !last.bullet || !item.bullet) out.push('')
      out.push(...item.lines)
      last = item
    }
  }
  return out.join('\n')
}

export function playNotes(sections: string[], max = 500): string {
  const lines = []
  for (const group of merge(sections)) {
    const prefix = group.name === "What's new" ? '' : `${group.name}: `
    for (const item of group.items) {
      const lead = item.bullet && LEAD.exec(item.lines[0])
      if (!lead) continue
      const words = lead[2].trim().replace(/[.:,;]+$/, '')
      const stop = /[?!]$/.test(words) ? '' : '.'
      lines.push(`• ${prefix}${prefix ? lower(words) : words}${stop}`)
    }
  }
  if (lines.length === 0) return 'Fixes behind the scenes.'

  const more = '• And more in the release notes.'
  if (length(lines.join('\n')) <= max) return lines.join('\n')

  const kept = []
  for (const line of lines) {
    if (length([...kept, line, more].join('\n')) > max) break
    kept.push(line)
  }
  return [...kept, more].join('\n')
}

function merge(sections: string[]): Group[] {
  const groups: Group[] = [{ name: "What's new", items: [] }]
  const named = (name: string) => {
    let group = groups.find((g) => g.name.toLowerCase() === name.toLowerCase())
    if (!group) {
      group = { name, items: [] }
      groups.push(group)
    }
    return group
  }

  for (const section of sections) {
    let group: Group | null = null
    let item: Item | null = null

    for (const line of section.split('\n')) {
      const sub = SUBHEADING.exec(line)
      if (sub) {
        group = named(sub[1])
        item = null
      } else if (line.trim() === '') {
        item = null
      } else if (BULLET.test(line)) {
        item = { bullet: true, lines: [line] }
        ;(group || groups[0]).items.push(item)
      } else if (item !== null && (/^\s/.test(line) || !item.bullet)) {
        item.lines.push(line)
      } else if (!QUIET.test(line.trim())) {
        item = { bullet: false, lines: [line] }
        ;(group || groups[0]).items.push(item)
      }
    }
  }

  return groups.filter((g) => g.items.length > 0)
}

function lower(words: string): string {
  return /^.[a-z]/.test(words) ? words[0].toLowerCase() + words.slice(1) : words
}

function length(text: string): number {
  return [...text].length
}
