import { read } from 'anypath/mentions'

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

// Text for a line in a list, its mentions as names.
export function withNames(text: string, nodeName: (node: string) => string | null): string {
  return read(text)
    .map((part) => {
      if (part.node !== null) return '@' + (nodeName(part.node) ?? part.node)
      return part.name === null ? part.text : '@' + bare(part.name)
    })
    .join('')
}
