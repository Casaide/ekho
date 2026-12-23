import { withoutKeys } from './channel-link.ts'
import { withoutPositions } from './position.ts'

// A message where it's read rather than opened, in a list or a notification:
// without the links that say nothing to someone reading. The Android listener
// does the same (Told.java).
export function brief(text: string): string {
  return withoutPositions(withoutKeys(text))
}
