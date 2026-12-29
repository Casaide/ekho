import type Ui from './index.ts'
import { themes } from '../theme.ts'
import type { Theme } from '../theme.ts'
import { colors, view, text, press } from './kit.ts'
import style from './style.ts'

const PAPER = '#FBFAF7'
const DARK = '#1C1B1A'

// By day, by night, or as the phone is: a small page of each. A tap puts it on.
export function dayPicker(ui: Ui): any {
  return view(
    { flexDirection: 'row', gap: 12 },
    themes.map((theme) => {
      const on = theme.name === ui.theme
      return press(
        view({ flex: 1, gap: 8, alignItems: 'center', cursor: 'pointer' }, [
          page(theme, on),
          text(style.say(theme.label), {
            color: on ? colors.text : colors.muted,
            fontSize: 15,
            fontWeight: on ? '600' : 'normal'
          })
        ]),
        () => {
          if (!on) ui.setTheme(theme.name)
        }
      )
    })
  )
}

function page({ name }: Theme, on: boolean): any {
  const half = (ground: string, ink: string) =>
    view({ flex: 1, backgroundColor: ground, padding: 12, gap: 8 }, [
      view({ height: 3, width: '70%', backgroundColor: ink }),
      view({ height: 3, width: '45%', backgroundColor: ink }),
      view({ height: 3, width: '60%', backgroundColor: ink })
    ])
  const day = () => half(PAPER, DARK)
  const night = () => half(DARK, PAPER)
  return view(
    {
      width: '100%',
      height: 84,
      flexDirection: 'row',
      borderWidth: 2,
      borderRadius: 14,
      overflow: 'hidden',
      borderColor: on ? colors.text : colors.line
    },
    name === 'auto' ? [day(), night()] : [name === 'day' ? day() : night()]
  )
}
