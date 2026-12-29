import activity from 'bare-ndk/activity'
import resources from 'bare-ndk/resources'

const { UI_MODE_NIGHT } = resources

// Whether the phone is dark, as bare-native's Appearance asks it, but before
// there's a window to ask: what's drawn first is in the right colours, not
// drawn again in them.
export default function night(): boolean {
  return (activity.resources.configuration.uiMode & UI_MODE_NIGHT.MASK) === UI_MODE_NIGHT.YES
}
