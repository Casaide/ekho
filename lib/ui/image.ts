import native from 'bare-native'
import { view, fitOnApple } from './kit.ts'

const { Image } = native

// A picture in a box of a fixed size it never draws outside of. bare-native
// doesn't clip a view's contents (as on the web), and on Android a picture
// filling its box (cover) is drawn larger than the box, over everything
// around it; the box clips it. Turned to stand upright by `turn` degrees
// (Preview.turn), on its side in the box when that's a quarter.
export function image(
  file: string,
  turn: number | undefined,
  width: number,
  height: number,
  fit: 'cover' | 'contain'
): any {
  const node = new Image()
  node.style = { width, height, resizeMode: fit, ...turned(turn, width, height) }
  node.source = file
  fitOnApple(node)
  // Undecodable: an empty box.
  node.on('error', () => {})
  return view({ width, height, borderRadius: 4, overflow: 'hidden' }, [node])
}

// The style that turns a picture upright in a box of this size. Apple's image
// views do it themselves; Android's and GTK's show it as the camera kept it.
function turned(turn: number | undefined, width: number, height: number): any {
  if (!turn || Bare.platform === 'darwin' || Bare.platform === 'ios') return {}
  const transform = [{ rotate: turn + 'deg' }]
  if (turn === 180) return { transform }
  const over = (width - height) / 2
  return { position: 'absolute', left: over, top: -over, width: height, height: width, transform }
}
