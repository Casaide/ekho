import tap from 'bare-tap'
import traits from '../lib/cards/traits.ts'

const { test } = tap

// Everyone's card is drawn from these, on every phone: a change here changes
// how people are known, so it's never one to make in passing.
const PINNED = [
  ['key:aa11', '#F4EFE6', 'oswald', 0, 'moon', 0, 'firs', 0.7998, 0.2762, 0.7588, 0.6207, -25],
  ['name:lena', '#7A2D3A', 'oswald', 0, 'low sun', 1, 'tree', 0.3539, 0.3465, 0.469, 0.9748, -25],
  ['room:#mesh', '#F0A34A', 'ptserif', 0, 'stars', 3, 'heron', 0.7228, 0.7959, 0.5499, 0.7532, 65],
  [
    'name:!a1b2c3d4',
    '#E9E2D2',
    'alegreya',
    2,
    'low sun',
    1,
    'peak',
    0.4468,
    0.6496,
    0.9942,
    0.6474,
    -25
  ]
]

const near = (n: number) => Math.round(n * 10_000) / 10_000

test('the same key gives the same card, in every version', (t) => {
  for (const pinned of PINNED) {
    const seed = pinned[0] as string
    const { paper, face, layout, sky, land, thing, thingX, skyX, lie, hatch } = traits(seed)
    t.deepStrictEqual(
      [
        seed,
        paper[0],
        face.name,
        layout,
        sky,
        land,
        thing,
        ...[thingX, skyX, lie[0], lie[11]].map(near),
        hatch
      ],
      pinned
    )
  }
})

test('a machine always has a mast, and nobody else', (t) => {
  t.equal(traits('key:aa11', { mast: true }).thing, 'mast')
  for (let i = 0; i < 200; i++) if (traits('key:' + i).thing === 'mast') t.fail('key:' + i)
})
