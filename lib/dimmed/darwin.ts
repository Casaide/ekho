import AppKitAttributedString from 'bare-app-kit/attributed-string'
import AppKitColor from 'bare-app-kit/color'

// What an empty field says on macOS, in a colour of ours (`#rrggbb`).
export default function dimmed(value: string, font: any, color: string): any {
  const [red, green, blue] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255)
  return new AppKitAttributedString({
    string: value,
    attributes: { font, foregroundColor: AppKitColor.rgb(red, green, blue) }
  } as never)
}
