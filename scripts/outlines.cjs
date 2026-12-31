// Builds lib/outlines.bin, the coastlines and borders the map is drawn from,
// lib/countries.ts, where each country's name goes, and lib/regions.ts, what
// each of Bitchat's biggest areas is called. From Natural Earth (public
// domain), as packed by world-atlas, and the provinces in lib/towns.txt; not
// run by the app or CI:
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
  'Heard I. and McDonald Is.': 'Heard Island',
  'Faeroe Is.': 'Faroe Islands',
  'N. Mariana Is.': 'Northern Mariana Islands',
  'Br. Indian Ocean Ter.': 'Chagos Islands',
  'Indian Ocean Ter.': 'Christmas Island'
}
const whose = (name) => FULL[name] ?? name.replace(/ Is\.$/, ' Islands')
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
  names.push([whose(name), widest.lat, ((widest.lon + 540) % 360) - 180, widest.wide])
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

// The two countries with most of each area of two letters, by its land and by
// who lives there alike, or one where that's nearly all of it. Areas a big country has to itself go
// by the two provinces its towns there are most spread over, or a dozen areas
// would have one name.
const BASE32 = '0123456789bcdefghjkmnpqrstuvwxyz'
const [WIDE, TALL] = [11.25, 5.625]
// Less than this of what the first has isn't said.
const SOME = 0.2
// But a big country has it to itself only with less of another than this.
const BIT = 0.12
const BIG = ['Russia', 'Canada', 'United States', 'Australia', 'Brazil', 'China', 'India']
// Said this way beside another, for room.
const SHORT = {
  'United Kingdom': 'UK',
  'United States': 'US',
  'United Arab Emirates': 'UAE',
  'Northern Territory': 'NT',
  'New South Wales': 'NSW',
  'Bosnia and Herzegovina': 'Bosnia',
  'Central African Republic': 'Central Africa',
  'Newfoundland and Labrador': 'Newfoundland',
  'Northwest Territories': 'NW Territories',
  Arkhangelskaya: 'Arkhangelsk'
}
const brief = (name) => SHORT[name] ?? name.replace(/(?<!Dominican) (Republic|Oblast|Krai)$/, '')
// Said the same way whoever holds what: as the UN has it.
const WITHIN = { Somaliland: 'Somalia', 'Northern Cyprus': 'Cyprus' }
// Where counting doesn't say it: France is a long way off, and Natural Earth
// has most of Western Sahara in Morocco.
const CALLED = {
  es: 'Western Sahara and Mauritania',
  mx: 'Maldives',
  ry: 'Tuvalu',
  ws: 'China and Taiwan',
  db: 'Brazil and French Guiana',
  dd: 'Guadeloupe and Martinique',
  y9: 'Transbaikal'
}

const shares = new Map()
for (const { name, polygons } of coarse.countries) {
  for (const [outer] of polygons) {
    const ring = closed(
      whole(outer.flatMap((i) => (i < 0 ? [...coarse.arcs[~i]].reverse() : coarse.arcs[i])))
    )
    const [west, east] = [Math.min(...ring.map((p) => p[0])), Math.max(...ring.map((p) => p[0]))]
    const [south, north] = [Math.min(...ring.map((p) => p[1])), Math.max(...ring.map((p) => p[1]))]
    for (let x = Math.floor((west + 180) / WIDE); x * WIDE - 180 < east; x++) {
      for (let y = Math.max(0, Math.floor((south + 90) / TALL)); y * TALL - 90 < north; y++) {
        const [left, bottom] = [x * WIDE - 180, y * TALL - 90]
        const has = area(inside(ring, left, bottom, left + WIDE, bottom + TALL))
        if (has === 0) continue
        const cell = letters(((x % 32) + 32) % 32, y)
        const share = shares.get(cell) ?? new Map()
        const full = WITHIN[whose(name)] ?? whose(name)
        shares.set(cell, share.set(full, (share.get(full) ?? 0) + has))
      }
    }
  }
}

// The names GeoNames' countries have here.
const SPOKEN = {
  CC: 'Cocos Islands',
  CD: 'DR Congo',
  CG: 'Congo',
  CI: "Côte d'Ivoire",
  CV: 'Cabo Verde',
  GS: 'South Georgia',
  HK: 'Hong Kong',
  MM: 'Myanmar',
  MO: 'Macao',
  PS: 'Palestine',
  SH: 'Saint Helena',
  SJ: 'Norway',
  SZ: 'eSwatini',
  TF: 'Kerguelen',
  TR: 'Turkey'
}
const regional = new Intl.DisplayNames('en', { type: 'region' })
const spoken = (code) => SPOKEN[code] ?? regional.of(code).replace(' & ', ' and ')

// How much of each area each province's towns are spread over, and how many
// live there in each country.
const lived = new Map()
const lines = fs.readFileSync(path.join(__dirname, '..', 'lib', 'towns.txt'), 'utf8').split('\n')
const gap = lines.indexOf('')
const provinces = new Map(lines.slice(0, gap).map((line) => line.split('\t')))
const spread = new Map()
for (const line of lines.slice(gap + 1)) {
  const [cell, people, , code] = line.split('\t')
  if (cell === '') continue
  const there = lived.get(cell.slice(0, 2)) ?? new Map()
  const of = spoken(code.slice(0, 2))
  lived.set(cell.slice(0, 2), there.set(of, (there.get(of) ?? 0) + Number(people)))
  if (!code.includes('.')) continue
  const [country, province] = code.split('.')
  const key = cell.slice(0, 2) + spoken(country)
  const within = spread.get(key) ?? new Map()
  const name = provinces.get(country + '.' + province)
  spread.set(key, within)
  within.set(name, (within.get(name) ?? new Set()).add(cell.slice(0, 4)))
}

const most = (shares) => {
  const [first, second] = [...shares].sort((a, b) => b[1] - a[1])
  return second !== undefined && second[1] >= first[1] * (BIG.includes(first[0]) ? BIT : SOME)
    ? [first[0], second[0]]
    : [first[0]]
}
const parts = (share = new Map()) => {
  const all = [...share.values()].reduce((sum, n) => sum + n, 0)
  return [...share].map(([name, n]) => [name, all === 0 ? 0 : n / all])
}
const cells = [...new Set([...shares.keys(), ...lived.keys()])].sort()
const found = cells.map((cell) => {
  const both = new Map(parts(shares.get(cell)))
  for (const [name, part] of parts(lived.get(cell))) both.set(name, (both.get(name) ?? 0) + part)
  return [cell, most(both)]
})
const regions = found.map(([cell, names]) => {
  const within = spread.get(cell + names[0])
  if (names.length === 1 && BIG.includes(names[0]) && within !== undefined) {
    names = most([...within].map(([name, cells]) => [name, cells.size]))
  }
  const name = names.length === 1 ? names[0] : names.map(brief).join(' and ')
  return [cell, CALLED[cell] ?? name]
})

// Two letters of geohash: five bits of longitude and five of latitude, in
// turn.
function letters(x, y) {
  let bits = 0
  for (let i = 4; i >= 0; i--) bits = bits * 4 + ((x >> i) & 1) * 2 + ((y >> i) & 1)
  return BASE32[bits >> 5] + BASE32[bits & 31]
}

// What of a ring is in a box, cut at each of its sides in turn.
function inside(ring, west, south, east, north) {
  for (const [axis, at, way] of [
    [0, west, 1],
    [0, east, -1],
    [1, south, 1],
    [1, north, -1]
  ]) {
    const kept = []
    for (let i = 0; i < ring.length; i++) {
      const [a, b] = [ring[(i || ring.length) - 1], ring[i]]
      const [from, to] = [(a[axis] - at) * way, (b[axis] - at) * way]
      if (from >= 0 !== to >= 0) {
        const t = from / (from - to)
        kept.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
      }
      if (to >= 0) kept.push(b)
    }
    ring = kept
    if (ring.length === 0) return ring
  }
  return [...ring, ring[0]]
}

fs.writeFileSync(
  path.join(__dirname, '..', 'lib', 'regions.ts'),
  `// Built by scripts/outlines.cjs from Natural Earth (public domain) and
// lib/towns.txt (GeoNames, CC BY 4.0).

// What each of Bitchat's biggest areas with any land in it is called: the
// countries most of it is in, or the provinces.
export const REGIONS: Record<string, string> = {
${regions.map(([cell, name]) => `  ${/^[a-z]/.test(cell) ? cell : quote(cell)}: ${quote(name)}`).join(',\n')}
}
`
)
console.log(regions.length + ' regions')
