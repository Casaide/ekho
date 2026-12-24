import type Ui from './index.ts'
import { looks, themes, find } from '../theme.ts'
import type { Colors, Look } from '../theme.ts'
import { colors, view, text, press } from './kit.ts'
import style from './style.ts'

// Choosing how ekho looks: each look drawn small as it is, in the colour on
// now, and the colours under them. A tap puts one on at once.
export function lookPicker(ui: Ui): any {
  const theme = find(ui.theme)
  return view({ gap: 18 }, [
    view(
      { flexDirection: 'row', gap: 12 },
      looks.map((look) => {
        const on = look.name === ui.look
        return press(
          view({ flex: 1, gap: 8, cursor: 'pointer' }, [
            view(
              {
                height: 132,
                padding: 12,
                gap: 9,
                justifyContent: 'center',
                borderRadius: 14,
                borderWidth: 2,
                borderColor: on ? colors.accent : colors.line,
                backgroundColor: theme.looks[look.name].ground
              },
              look.name === 'signal'
                ? terminal(theme.looks.signal, look)
                : bubbles(theme.looks.calm, look)
            ),
            view({ alignItems: 'center', gap: 2 }, [
              text(style.say(look.name), {
                color: on ? colors.accent : colors.text,
                fontSize: 14,
                fontWeight: 'bold'
              }),
              text(style.say(look.about), { color: colors.muted, fontSize: 12 })
            ])
          ]),
          () => {
            if (!on) ui.setLook(look.name)
          }
        )
      })
    ),
    view(
      { flexDirection: 'row', justifyContent: 'space-between' },
      themes.map((one) => {
        const on = one === theme
        const { accent } = one.looks[ui.look]
        return press(
          view({ width: 64, alignItems: 'center', gap: 6, paddingVertical: 4, cursor: 'pointer' }, [
            view(
              {
                width: 40,
                height: 40,
                padding: 4,
                borderRadius: 20,
                borderWidth: 2,
                borderColor: on ? accent : colors.ground
              },
              [view({ width: 28, height: 28, borderRadius: 14, backgroundColor: accent })]
            ),
            text(style.say(one.label), { color: on ? colors.text : colors.muted, fontSize: 12 })
          ]),
          () => {
            if (!on) ui.setTheme(one.name)
          }
        )
      })
    )
  ])
}

const THEIRS = 'on my way'
const OURS = 'see you!'

// Signal, small: a prompt, and lines with a bar beside them.
function terminal(c: Colors, { font }: Look): any[] {
  const words = { fontFamily: font, fontSize: 12 }
  const bar = (color: string) => view({ width: 2, backgroundColor: color })
  return [
    view({ flexDirection: 'row' }, [
      text('~/', { ...words, color: c.accent, fontWeight: 'bold' }),
      text('mia', { ...words, color: c.text, fontWeight: 'bold' })
    ]),
    view({ height: 1, backgroundColor: c.edge }),
    view({ flexDirection: 'row', gap: 8, height: 18 }, [
      bar(c.edge),
      text(THEIRS, { ...words, color: c.text })
    ]),
    view({ flexDirection: 'row', gap: 8, height: 18, justifyContent: 'flex-end' }, [
      text(OURS, { ...words, color: c.text }),
      bar(c.accent)
    ])
  ]
}

// Calm, small: a face, and bubbles.
function bubbles(c: Colors, { font }: Look): any[] {
  const words = { fontFamily: font, fontSize: 13 }
  const bubble = (said: string, color: string, side: string) =>
    view(
      {
        alignSelf: side,
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 13,
        backgroundColor: color
      },
      [text(said, { ...words, color: c.text })]
    )
  return [
    view({ flexDirection: 'row', alignItems: 'center', gap: 8 }, [
      view(
        {
          width: 22,
          height: 22,
          borderRadius: 11,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: c.well
        },
        [text('M', { ...words, fontSize: 11, color: c.accent, fontWeight: 'bold' })]
      ),
      text('Mia', { ...words, color: c.text, fontWeight: 'bold' })
    ]),
    bubble(THEIRS, c.theirs, 'flex-start'),
    bubble(OURS, c.mine, 'flex-end')
  ]
}
