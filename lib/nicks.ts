import b4a from 'b4a'
import { read } from 'anypath/mentions'

// The longest nick many servers take, in bytes.
const NICK = 30

// A name without what a bridge adds to it (`lena|mt`).
export function bare(name: string): string {
  return name.replace(/(.)\|(mt|mc|bc|ns)$/i, '$1')
}

// A name however it's written: without what a bridge or a place adds
// (`ana#cc3e`), spaces as a bridge has them.
export function unmarked(name: string): string {
  return name
    .replace(/(.)(\|[a-z]+|#[0-9a-f]{4})$/i, '$1')
    .replaceAll(' ', '_')
    .toLowerCase()
}

// Whether a radio's name is written so by a bridge (`Hill@top` as
// `Hill_top|mt`): `_` for what a nick can't have, cut to fit in one.
export function bridgedAs(name: string, nick: string): boolean {
  if (!/.\|(mt|mc)$/i.test(nick)) return false
  const signs = name.replace(/[ -~]/g, (c) => (/[\w\-[\]{}\\|^`]/.test(c) ? c : '_'))
  const [written, theirs] = [signs.toLowerCase(), bare(nick).toLowerCase()]
  if (!written.startsWith(theirs)) return false
  // Cut only where the next letter wouldn't have fitted.
  const [next = ''] = written.slice(theirs.length)
  return next === '' || b4a.byteLength(nick + next) > NICK
}

// Text for a line in a list, its mentions as names.
export function withNames(text: string, nodeName: (node: string) => string | null): string {
  return read(text)
    .map((part) => {
      if (part.node !== null) return '@' + (nodeName(part.node) ?? part.node)
      return part.name === null ? part.text : '@' + bare(part.name)
    })
    .join('')
}
