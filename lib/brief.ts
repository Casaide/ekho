import { withoutKeys } from './channel-link.ts'
import { invited } from './connect.ts'
import { withoutPositions } from './position.ts'
import { withoutReport } from './signal-report.ts'

// A message where it's read rather than opened, in a list or a notification:
// what says nothing to someone reading, or isn't for a lock screen, is left
// out or put in words. The Android listener does the same with the links ekho
// writes (Told.java); an ask to chat privately never comes that way.
export function brief(text: string): string {
  if (invited(text) !== null) return 'an ask to chat privately'
  return withoutReport(withoutPositions(withoutKeys(text)))
}
