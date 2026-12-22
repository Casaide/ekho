// Builds lib/world.ts, the map's view from far out, from lib/towns.txt: which
// squares of the world are land, and the biggest town of each part of it.
// Land is where the towns are, with gaps no wider than a desert or a forest
// closed, so no outline has to come from anywhere else. Run it after
// scripts/towns.cjs; not run by the app or CI:
//
//   node scripts/world.cjs

const fs = require('fs')
const path = require('path')

const BASE32 = '0123456789bcdefghjkmnpqrstuvwxyz'
// Three letters of geohash: squares of 1.4 degrees.
const COLUMNS = 256
const ROWS = 128
// Gaps closed, in squares: along a row, and up and down.
const GAP = 9

const text = fs.readFileSync(path.join(__dirname, '..', 'lib', 'towns.txt'), 'utf8')
const lines = text
  .slice(text.indexOf('\n\n') + 2)
  .trim()
  .split('\n')

const land = Array.from({ length: ROWS }, () => new Uint8Array(COLUMNS))
const biggest = new Map()
for (const line of lines) {
  const [cell, population, name] = line.split('\t')
  const { x, y } = square(cell.slice(0, 3))
  land[y][x] = 1
  const part = cell.slice(0, 2)
  const best = biggest.get(part)
  if (best === undefined || Number(population) > best.population) {
    biggest.set(part, { cell, population: Number(population), name })
  }
}

// Closed where there's land on both sides across and both sides up and down:
// a gap in a continent, rather than a sea between two.
const closed = land.map((row, y) =>
  row.map((on, x) => (on || (between(x, y, 1, 0) && between(x, y, 0, 1)) ? 1 : 0))
)

function between(x, y, dx, dy) {
  const reach = (sign) => {
    for (let i = 1; i <= GAP; i++) {
      if (land[y + dy * i * sign]?.[x + dx * i * sign]) return i
    }
    return Infinity
  }
  return reach(1) + reach(-1) <= GAP + 1
}

// From the north, west first.
function square(cell) {
  let x = 0
  let y = 0
  let even = true
  for (const letter of cell) {
    const value = BASE32.indexOf(letter)
    for (let bit = 4; bit >= 0; bit--) {
      const on = (value >> bit) & 1
      if (even) x = (x << 1) | on
      else y = (y << 1) | on
      even = !even
    }
  }
  return { x, y: ROWS - 1 - y }
}

const rows = closed.map((row) => {
  let hex = ''
  for (let x = 0; x < COLUMNS; x += 4) {
    hex += ((row[x] << 3) | (row[x + 1] << 2) | (row[x + 2] << 1) | row[x + 3]).toString(16)
  }
  return hex
})

const towns = [...biggest.values()].sort((a, b) => b.population - a.population)
const quote = (s) => (s.includes("'") ? JSON.stringify(s) : "'" + s + "'")
fs.writeFileSync(
  path.join(__dirname, '..', 'lib', 'world.ts'),
  `// Built by scripts/world.cjs from lib/towns.txt (GeoNames, CC BY 4.0).

// Land, a row of 1.4 degree squares each, north to south, west first, a bit
// for each square.
export const LAND = [
${rows.map((row) => "  '" + row + "'").join(',\n')}
]

// The biggest town of each part of the world (two letters of geohash), the
// biggest first: its geohash, how many live there, its name.
export const TOWNS: [string, number, string][] = [
${towns.map((t) => `  ['${t.cell}', ${t.population}, ${quote(t.name)}]`).join(',\n')}
]
`
)
if (process.argv.includes('--show')) {
  for (const row of closed) console.log([...row].map((on) => (on ? '#' : ' ')).join(''))
}
console.log(towns.length + ' towns')
