import signal from './looks/signal.ts'
import calm from './looks/calm.ts'
import theme, { apply } from '../theme.ts'

// The look every screen is drawn in. Screens and components ask it for sizes
// and styles rather than writing them inline, so another look is one more
// module in `looks/`, listed here and in `lib/theme.ts`.
//
// One object, changed in place by `wear`: read it when building, as `colors`.
const looks = { signal, calm }
const style = { ...signal }

// Put on a colour and a look, by name.
export function wear(colour: string | null | undefined, look?: string | null): void {
  apply(colour, look)
  Object.assign(style, looks[theme.current.look.name])
}

export default style
