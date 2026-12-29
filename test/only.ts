import tap from 'bare-tap'
import native from 'bare-native'
const { Window, Text, View } = native as any
const { test } = tap
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const v = (style: any, children: any[]) => {
  const n = new View()
  n.style = style
  for (const c of children) n.appendChild(c)
  return n
}
test('probe', async (t: any) => {
  const words = ['#varna', '#bulgaria', '#varna · channel · radio and irc']
  const rows: any[] = []
  const all: any[] = []
  for (const textAlign of [undefined, 'left', 'center', 'right'] as any[]) {
    for (const extra of [0, 1, 2, 3, 4]) {
      const cells = words.map((w, i) => {
        const n = new Text(w)
        n.style = { fontSize: i === 1 ? 24 : 14, fontWeight: i === 1 ? 'bold' : 'normal', color: '#000', ...(textAlign ? { textAlign } : {}) }
        const m = n._layout.measure
        n._layout.measure = (...a: number[]) => {
          const r = m(...a)
          return { width: r.width + extra, height: r.height }
        }
        const f = n._text
        all.push([textAlign ?? '-', extra, w, n._layout.measure(NaN, 0, NaN, 0).width, f.fittingSize.width, f.intrinsicContentSize.width])
        return v({ width: i === 2 ? 330 : 180, alignItems: 'center' }, [n])
      })
      const label = new Text((textAlign ?? '-') + ' +' + extra)
      label.style = { width: 90, fontSize: 12, color: '#a00' }
      rows.push(v({ flexDirection: 'row', height: 32 }, [label, ...cells]))
    }
  }
  const window = new Window(800, 680)
  window.content(v({ backgroundColor: '#fff', flex: 1, padding: 8 }, rows))
  window.show()
  await wait(1000)
  for (const a of all) console.log('PROBE ' + a.join(' | '))
  for (const s of [f(''), f('M')]) console.log('PROBE plain ' + s)
  await wait(20000)
  t.ok(true)
})
function f(s: string) {
  const T = new Text(s)
  const x = T._text
  const before = x.fittingSize.width
  x.stringValue = s
  return [before, x.fittingSize.width, T._layout.measure(NaN, 0, NaN, 0).width].join(' ')
}
