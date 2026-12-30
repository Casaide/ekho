import { withoutKeys } from './channel-link.ts'
import { withoutTags } from './bridge-tags.ts'
import { invited } from './connect.ts'
import { withoutPositions } from './position.ts'
import { withNames } from './nicks.ts'
import { withoutQuote } from './reactions.ts'

// A message where it's read rather than opened, in a list or a notification:
// what says nothing to someone reading, or isn't for a lock screen, is left
// out or put in words. The Android listener does the same with the links ekho
// writes and with answers (Told.java); an ask to connect never comes that way.
// `nodeName`: what a node mentioned goes by, where that's known.
export function brief(text: string, nodeName: NodeName = () => null): string {
  if (invited(text) !== null) return 'an ask to connect on ekho'
  return withoutQuote(text, (said) => tidy(said, nodeName))
}

// The same with what it answers still quoted, as an always-on device
// not updated sends it.
export function briefQuoted(text: string): string {
  return tidy(text, () => null)
}

function tidy(text: string, nodeName: NodeName): string {
  return withNames(withoutPositions(withoutKeys(withoutTags(text))), nodeName)
}

type NodeName = (node: string) => string | null
