import native from 'bare-native'
import theme, { mix } from '../theme.ts'
import traits from '../cards/traits.ts'
import { STRIP, stripColors } from '../cards/draw.ts'
import { colors, drawings, topBar, view } from './kit.ts'

const { Image } = native

// The open sky over a landscape, for what's above the bar: the phone's own
// status bar.
// `much`: how much of the landscape shows (`wear`).
// Chats has many cards of its own under its landscape, so less of that.
export const FAINT = 0.4

export function skyOf(seed: string, much = 1, yours = false): string {
  const { sky } = stripColors(traits(seed), theme.current.night, yours)
  return much === 1 ? sky : mix(sky, theme.colors.ground, much)
}

// A top bar with the landscape of whoever the page is about behind it. It
// stands on the bar's bottom edge and reaches up under the status bar.
export default class Banner {
  root: any
  _picture: any
  // The page, under a picture that lets some of it through.
  _page: any
  _shown: string

  constructor(children: any[]) {
    this._picture = new Image()
    this._page = view({ display: 'none' })
    this._shown = ''
    this.root = view({}, [this._page, this._picture, topBar(children)])
  }

  // On a page whose card is on it already.
  bare(): void {
    if (this._shown === '') return
    this._shown = ''
    this.root.style = {}
    this._picture.style = { display: 'none' }
    this._page.style = { display: 'none' }
  }

  // `width`: the page's, in points.
  // `much`: how much of it shows, over the page. `yours`: a page of the app's
  // own, in midnight by night.
  wear(seed: string, width: number, mast = false, much = 1, yours = false): void {
    const { night } = theme.current
    const shown = [seed, width, mast, night].join()
    if (shown === this._shown) return
    this._shown = shown
    // As wide as a phone's page at most: beside a wider one's words is sky.
    const across = Math.min(width, 480)
    const height = Math.round((STRIP.height * across) / STRIP.width)
    this.root.style = { backgroundColor: skyOf(seed, much, yours) }
    const place = { position: 'absolute', right: 0, bottom: 0, width: across, height }
    this._page.style =
      much === 1 ? { display: 'none' } : { ...place, backgroundColor: colors.ground }
    this._picture.style = { ...place, opacity: much }
    const file = drawings()?.strip(seed, night, mast, yours) ?? null
    if (file !== null) this._picture.source = file
  }
}
