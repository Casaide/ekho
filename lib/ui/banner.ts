import native from 'bare-native'
import theme from '../theme.ts'
import traits from '../cards/traits.ts'
import { STRIP, stripColors } from '../cards/draw.ts'
import { drawings, topBar, view } from './kit.ts'

const { Image } = native

// The open sky over a landscape, for what's above the bar: the phone's own
// status bar.
export function skyOf(seed: string): string {
  return stripColors(traits(seed), theme.current.night).sky
}

// A top bar with the landscape of whoever the page is about behind it. It
// stands on the bar's bottom edge and reaches up under the status bar.
export default class Banner {
  root: any
  _picture: any
  _shown: string

  constructor(children: any[]) {
    this._picture = new Image()
    this._shown = ''
    this.root = view({}, [this._picture, topBar(children)])
  }

  // On a page whose card is on it already.
  bare(): void {
    if (this._shown === '') return
    this._shown = ''
    this.root.style = {}
    this._picture.style = { display: 'none' }
  }

  // `width`: the page's, in points.
  wear(seed: string, width: number, mast = false): void {
    const { night } = theme.current
    const shown = [seed, width, mast, night].join()
    if (shown === this._shown) return
    this._shown = shown
    // As wide as a phone's page at most: beside a wider one's words is sky.
    const across = Math.min(width, 480)
    const height = Math.round((STRIP.height * across) / STRIP.width)
    this.root.style = { backgroundColor: skyOf(seed) }
    this._picture.style = { position: 'absolute', right: 0, bottom: 0, width: across, height }
    const file = drawings()?.strip(seed, night, mast) ?? null
    if (file !== null) this._picture.source = file
  }
}
