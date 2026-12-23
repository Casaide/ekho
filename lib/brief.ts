import { withoutKeys } from './channel-link.ts'
import { withoutPositions } from './position.ts'

// A message where it's read rather than opened, in a list or a notification:
// links that say nothing to someone reading are left out, or put in words. The Android listener
// does the same with those ekho writes (Told.java).
export function brief(text: string): string {
  return withoutPositions(withoutKeys(text))
}
