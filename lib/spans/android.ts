import SpannableStringBuilder from 'bare-ndk/spannable-string-builder'
import ForegroundColorSpan from 'bare-ndk/foreground-color-span'
import Spanned from 'bare-ndk/spanned'
import type { Spot } from '../mentions.ts'

// Text for an Android field with parts of it in another colour (`#rrggbb`),
// which move with their words as the rest is typed and don't grow past them.
export default function spans(text: string, spots: Spot[], color: string): any {
  const argb = 0xff000000 | parseInt(color.slice(1), 16)
  const builder = new SpannableStringBuilder().append(text)
  for (const { start, end } of spots) {
    const span = new ForegroundColorSpan({ color: argb } as never)
    builder.setSpan(span, start, end, Spanned.SPAN.EXCLUSIVE_EXCLUSIVE)
  }
  return builder
}
