import type { Node } from './presence.ts'
import { readable } from './radio-link.ts'

export interface RadioName {
  name: string
  // The short name (up to four letters), where the name isn't it: ekho went
  // by it before, so replies on IRC may still quote it.
  short: string | null
}

// What a radio's owner goes by: the full name they gave it, as a bridge has
// it on IRC, else its short one; null while neither is known. A bridge gives
// everyone it says on the mesh a radio of their own, their nick its full name
// and their network its short one, the same for all of them.
export function radioName(node: Pick<Node, 'longName' | 'shortName'>): RadioName | null {
  const [full, short] = [readable(node.longName ?? ''), readable(node.shortName ?? '')]
  const name = full ?? short
  return name === null ? null : { name, short: short === name ? null : short }
}
