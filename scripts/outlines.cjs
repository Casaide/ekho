// Builds lib/outlines.bin, the coastlines and borders the map is drawn from,
// and lib/countries.ts, where each country's name goes. From Natural Earth
// (public domain), as packed by world-atlas; not run by the app or CI:
//
//   npm pack world-atlas@2.0.2 && tar xzf world-atlas-2.0.2.tgz
//   node scripts/outlines.cjs package/countries-10m.json package/countries-50m.json

const fs = require('fs')
const path = require('path')

const [fine, coarse] = process.argv.slice(2).map(read)

fs.writeFileSync(
  path.join(__dirname, '..', 'lib', 'outlines.bin'),
  // Simplified by at most `slack` degrees, and kept in steps of `1 / unit`.
  Buffer.concat([
    pack(coarse, { unit: 100, slack: 0.03, least: 0.3 }),
    pack(fine, { unit: 1000, slack: 0.002, least: 0 })
  ])
)

function read(file) {
  const topology = JSON.parse(fs.readFileSync(file))
  const { scale, translate } = topology.transform
  const arcs = topology.arcs.map((arc) => {
    let [x, y] = [0, 0]
    return whole(
      arc.map(([dx, dy]) => [
        (x += dx) * scale[0] + translate[0],
        (y += dy) * scale[1] + translate[1]
      ])
    )
  })
  const countries = topology.objects.countries.geometries.map((g) => ({
    name: g.properties.name,
    polygons: g.type === 'Polygon' ? [g.arcs] : (g.arcs ?? [])
  }))
  crimea(arcs, countries)
  // One between two countries is a border; one with nothing over it is coast.
  // Land is what an odd number of coasts are crossed to get to, so it's the
  // odd ones that have to be coast.
  const used = new Map()
  for (const { polygons } of countries) {
    for (const i of polygons.flat(2)) {
      const at = i < 0 ? ~i : i
      used.set(at, (used.get(at) ?? 0) + 1)
    }
  }
  // One between two halves of the same country is where it was cut at the
  // date line.
  for (const { polygons } of countries) {
    const own = polygons.flat(2).map((i) => (i < 0 ? ~i : i))
    for (const at of new Set(own)) if (own.filter((i) => i === at).length > 1) used.delete(at)
  }
  join(
    arcs,
    [...used].filter(([, times]) => times % 2 !== 0).map(([at]) => at)
  )
  return { arcs, countries, used }
}

// Natural Earth draws borders as they're held; nearly every country, and the
// UN, has Crimea in Ukraine.
function crimea(arcs, countries) {
  const russia = countries.find((c) => c.name === 'Russia')
  const ukraine = countries.find((c) => c.name === 'Ukraine')
  const there = ([outer]) => {
    const points = outer.flatMap((i) => arcs[i < 0 ? ~i : i])
    return points.every(([x, y]) => x > 32 && x < 37 && y > 44 && y < 46.5)
  }
  const parts = russia.polygons.filter(there)
  if (parts.length === 0) throw new Error('Crimea is not a part of its own here')
  russia.polygons = russia.polygons.filter((p) => !there(p))
  ukraine.polygons.push(...parts)
}

// Antarctica goes all the way round, so its coast has two ends: closed over
// the pole.
function closed(arc) {
  const [from, to] = [arc[0], arc[arc.length - 1]]
  if (Math.abs(Math.abs(to[0] - from[0]) - 360) > 0.01) return arc
  return [...arc, [to[0], -90], [from[0], -90], from]
}

// Every coast put where it follows on from the last round its land, over the
// date line too: one left a world away from the rest would be a sea alone.
function join(arcs, coasts) {
  const spot = ([x, y]) =>
    (((Math.round(x * 1e4) % 36e5) + 36e5) % 36e5) + ',' + Math.round(y * 1e4)
  const ends = (at) => [arcs[at][0], arcs[at][arcs[at].length - 1]]
  const met = new Map()
  for (const at of coasts) {
    for (const end of ends(at)) met.set(spot(end), [...(met.get(spot(end)) ?? []), at])
  }
  const placed = new Set()
  for (const first of coasts) {
    const queue = [first]
    placed.add(first)
    while (queue.length > 0) {
      for (const end of ends(queue.pop())) {
        for (const at of met.get(spot(end))) {
          if (placed.has(at)) continue
          placed.add(at)
          queue.push(at)
          const same = ends(at).find((e) => spot(e) === spot(end))
          const by = Math.round((end[0] - same[0]) / 360) * 360
          if (by !== 0) arcs[at] = arcs[at].map(([x, y]) => [x + by, y])
        }
      }
    }
  }
}

function pack({ arcs, used }, { unit, slack, least }) {
  const lines = []
  for (const [i, times] of used) {
    const arc = arcs[i]
    const [from, to] = [arc[0], arc[arc.length - 1]]
    const round = from[0] === to[0] && from[1] === to[1]
    if (round && Math.max(span(arc, 0), span(arc, 1)) < least) continue
    lines.push({ border: times % 2 === 0, points: closed(simple(arc, slack)) })
  }
  const bytes = []
  const varint = (n) => {
    while (n > 127) {
      bytes.push((n & 127) | 128)
      n >>>= 7
    }
    bytes.push(n)
  }
  const signed = (n) => varint(n < 0 ? -n * 2 - 1 : n * 2)
  varint(unit)
  varint(lines.length)
  for (const { border, points } of lines) {
    varint(points.length * 2 + (border ? 1 : 0))
    let [x, y] = [0, 0]
    for (const point of points) {
      const [nx, ny] = point.map((v) => Math.round(v * unit))
      signed(nx - x)
      signed(ny - y)
      ;[x, y] = [nx, ny]
    }
  }
  console.log(lines.length + ' lines, ' + bytes.length + ' bytes')
  return Buffer.from(bytes)
}

function span(points, axis) {
  const values = points.map((p) => p[axis])
  return Math.max(...values) - Math.min(...values)
}

// Without the points that are within `slack` of a line between those kept.
function simple(points, slack) {
  const keep = new Uint8Array(points.length)
  keep[0] = keep[points.length - 1] = 1
  const parts = [[0, points.length - 1]]
  while (parts.length > 0) {
    const [from, to] = parts.pop()
    let far = slack
    let at = -1
    for (let i = from + 1; i < to; i++) {
      const d = off(points[i], points[from], points[to])
      if (d > far) [far, at] = [d, i]
    }
    if (at === -1) continue
    keep[at] = 1
    parts.push([from, at], [at, to])
  }
  return points.filter((_, i) => keep[i])
}

// How far a point is from the line between two.
function off([x, y], [ax, ay], [bx, by]) {
  const [dx, dy] = [bx - ax, by - ay]
  const long = dx * dx + dy * dy
  const t = long === 0 ? 0 : Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / long))
  return Math.hypot(x - ax - t * dx, y - ay - t * dy)
}

// Each country's name goes in the middle of the longest run of its biggest
// part, so it's on land whatever its shape.
const FULL = {
  Macedonia: 'North Macedonia',
  'United States of America': 'United States',
  'Dem. Rep. Congo': 'DR Congo',
  'Central African Rep.': 'Central African Republic',
  'S. Sudan': 'South Sudan',
  'W. Sahara': 'Western Sahara',
  'Eq. Guinea': 'Equatorial Guinea',
  'Dominican Rep.': 'Dominican Republic',
  'Bosnia and Herz.': 'Bosnia and Herzegovina',
  'N. Cyprus': 'Northern Cyprus',
  'Fr. S. Antarctic Lands': 'Kerguelen',
  'S. Geo. and the Is.': 'South Georgia',
  'Falkland Is.': 'Falkland Islands',
  'Solomon Is.': 'Solomon Islands',
  'Fr. Polynesia': 'French Polynesia',
  'U.S. Virgin Is.': 'US Virgin Islands',
  'Heard I. and McDonald Is.': 'Heard Island'
}
const names = []
for (const { name, polygons } of coarse.countries) {
  let best = null
  for (const [outer] of polygons) {
    const ring = whole(
      outer.flatMap((i) => (i < 0 ? [...coarse.arcs[~i]].reverse() : coarse.arcs[i]))
    )
    const size = area(ring)
    if (best === null || size > best.size) best = { size, ring }
  }
  if (best === null) continue
  const { ring } = best
  const [south, north] = [Math.min(...ring.map((p) => p[1])), Math.max(...ring.map((p) => p[1]))]
  let widest = { wide: 0, lat: 0, lon: 0 }
  for (let i = 3; i <= 13; i++) {
    const lat = south + ((north - south) * i) / 16
    const cuts = []
    for (let j = 1; j < ring.length; j++) {
      const [[ax, ay], [bx, by]] = [ring[j - 1], ring[j]]
      if (ay > lat !== by > lat) cuts.push(ax + ((lat - ay) / (by - ay)) * (bx - ax))
    }
    cuts.sort((a, b) => a - b)
    for (let j = 1; j < cuts.length; j += 2) {
      const wide = cuts[j] - cuts[j - 1]
      // The middle rows win unless another is a good deal wider.
      const worth = wide * (1 - Math.abs(i - 8) / 20)
      if (worth > widest.wide) widest = { wide: worth, lat, lon: (cuts[j] + cuts[j - 1]) / 2 }
    }
  }
  // An island group too small to write over is left to its towns.
  if (widest.wide < 0.3) continue
  names.push([FULL[name] ?? name, widest.lat, ((widest.lon + 540) % 360) - 180, widest.wide])
}
names.sort((a, b) => b[3] - a[3])

// In one piece across the date line, past 180 degrees if need be; but the
// foot of Antarctica, which goes all the way round, is left as it is.
function whole(ring) {
  let by = 0
  return ring.map(([x, y], i) => {
    const step = i === 0 || y < -89 ? 0 : x - ring[i - 1][0]
    if (step > 180) by -= 360
    if (step < -180) by += 360
    return [x + by, y]
  })
}

function area(ring) {
  let sum = 0
  for (let i = 1; i < ring.length; i++) {
    sum += ring[i - 1][0] * ring[i][1] - ring[i][0] * ring[i - 1][1]
  }
  return Math.abs(sum / 2)
}

const quote = (s) => (s.includes("'") ? JSON.stringify(s) : "'" + s + "'")
const short = (n) => String(Math.round(n * 10) / 10)
fs.writeFileSync(
  path.join(__dirname, '..', 'lib', 'countries.ts'),
  `// Built by scripts/outlines.cjs from Natural Earth (public domain).

// Where each country's name goes, the widest first: its name, latitude and
// longitude, and how many degrees wide it is there.
export const COUNTRIES: [string, number, number, number][] = [
${names.map(([name, ...at]) => `  [${quote(name)}, ${at.map(short).join(', ')}]`).join(',\n')}
]
`
)
console.log(names.length + ' countries')
