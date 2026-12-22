// Builds lib/world.ts, the biggest town of each part of the world, from
// lib/towns.txt: from far out, reading them all would take too long. Run it
// after scripts/towns.cjs; not run by the app or CI:
//
//   node scripts/world.cjs

const fs = require('fs')
const path = require('path')

const text = fs.readFileSync(path.join(__dirname, '..', 'lib', 'towns.txt'), 'utf8')
const lines = text
  .slice(text.indexOf('\n\n') + 2)
  .trim()
  .split('\n')

const biggest = new Map()
for (const line of lines) {
  const [cell, population, name] = line.split('\t')
  const part = cell.slice(0, 2)
  const best = biggest.get(part)
  if (best === undefined || Number(population) > best.population) {
    biggest.set(part, { cell, population: Number(population), name })
  }
}

const towns = [...biggest.values()].sort((a, b) => b.population - a.population)
const quote = (s) => (s.includes("'") ? JSON.stringify(s) : "'" + s + "'")
fs.writeFileSync(
  path.join(__dirname, '..', 'lib', 'world.ts'),
  `// Built by scripts/world.cjs from lib/towns.txt (GeoNames, CC BY 4.0).

// The biggest town of each part of the world (two letters of geohash), the
// biggest first: its geohash, how many live there, its name.
export const TOWNS: [string, number, string][] = [
${towns.map((t) => `  ['${t.cell}', ${t.population}, ${quote(t.name)}]`).join(',\n')}
]
`
)
console.log(towns.length + ' towns')
