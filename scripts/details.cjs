// Builds lib/details.bin, what the map shows once it's closer than a country:
// rivers, lakes, roads and where towns are built up. From Natural Earth
// (public domain); not run by the app or CI:
//
//   get https://github.com/nvkelso/natural-earth-vector, its geojson folder
//   node scripts/details.cjs <that folder>
//
// In tiles, so only those looked at are read: how many steps to a degree, how
// many degrees a tile is, how many tiles there are, then each one's number and
// length, then the tiles. A tile is a run of things, each with its kind, how
// many rings or lines it has, and their points from the tile's corner.

const fs = require('fs')
const path = require('path')

const from = process.argv[2]
const UNIT = 1000
const TILE = 5
const COLUMNS = 360 / TILE
// As in lib/details.ts.
const [RIVER, STREAM, ROAD, LANE, BUILT, LAKE] = [0, 1, 2, 3, 4, 5]
const MAIN = ['Major Highway', 'Beltway', 'Bypass']

const tiles = new Map()

for (const { properties, geometry } of features('ne_10m_rivers_lake_centerlines')) {
  // Inside a lake there's no river to see.
  if (properties.featurecla !== 'River') continue
  for (const line of lines(geometry)) add(properties.scalerank <= 7 ? RIVER : STREAM, line, 0.002)
}
for (const { properties, geometry } of features('ne_10m_rivers_europe')) {
  if (properties.featurecla !== 'River') continue
  for (const line of lines(geometry)) add(STREAM, line, 0.002)
}
for (const { properties, geometry } of features('ne_10m_roads')) {
  const { type, scalerank, expressway } = properties
  if (type.startsWith('Ferry') || type === 'Track') continue
  const main = MAIN.includes(type) || expressway === 1 || scalerank <= 4
  for (const line of lines(geometry)) add(main ? ROAD : LANE, line, 0.003)
}
for (const { geometry } of features('ne_10m_urban_areas')) {
  for (const rings of polygons(geometry)) area(BUILT, rings, 0.004, 0.02)
}
for (const { geometry } of features('ne_10m_lakes')) {
  for (const rings of polygons(geometry)) area(LAKE, rings, 0.003, 0.02)
}

const bytes = []
varint(UNIT)
varint(TILE)
varint(tiles.size)
const sorted = [...tiles].sort((a, b) => a[0] - b[0])
for (const [at, { data }] of sorted) {
  varint(at)
  varint(data.length)
}
const file = Buffer.concat([Buffer.from(bytes), ...sorted.map(([, { data }]) => Buffer.from(data))])
fs.writeFileSync(path.join(__dirname, '..', 'lib', 'details.bin'), file)
console.log(tiles.size + ' tiles, ' + file.length + ' bytes')

function features(name) {
  const { features } = JSON.parse(fs.readFileSync(path.join(from, name + '.geojson')))
  return features.filter((f) => f.geometry !== null)
}

function lines({ type, coordinates }) {
  return type === 'LineString' ? [coordinates] : coordinates
}

function polygons({ type, coordinates }) {
  return type === 'Polygon' ? [coordinates] : coordinates
}

function tileAt(x, y) {
  const column = Math.min(COLUMNS - 1, Math.max(0, Math.floor((x + 180) / TILE)))
  const row = Math.min(180 / TILE - 1, Math.max(0, Math.floor((y + 90) / TILE)))
  return row * COLUMNS + column
}

// A line cut where it goes from one tile to the next.
function add(kind, line, slack) {
  const cut = [line[0]]
  for (let i = 1; i < line.length; i++) {
    const [[ax, ay], [bx, by]] = [line[i - 1], line[i]]
    const at = [...crossings(ax, bx), ...crossings(ay, by)].sort((a, b) => a - b)
    for (const f of at) cut.push([ax + (bx - ax) * f, ay + (by - ay) * f])
    cut.push(line[i])
  }
  let part = [cut[0]]
  let tile = null
  for (let i = 1; i < cut.length; i++) {
    const [[ax, ay], [bx, by]] = [cut[i - 1], cut[i]]
    const now = tileAt((ax + bx) / 2, (ay + by) / 2)
    if (tile !== null && now !== tile) {
      put(tile, kind, [simple(part, slack)])
      part = [cut[i - 1]]
    }
    tile = now
    part.push(cut[i])
  }
  if (tile !== null) put(tile, kind, [simple(part, slack)])
}

function crossings(a, b) {
  const found = []
  const [low, high] = a < b ? [a, b] : [b, a]
  for (let at = Math.ceil(low / TILE) * TILE; at < high; at += TILE) {
    if (at > low) found.push((at - a) / (b - a))
  }
  return found
}

// An area whole in every tile it's in: drawn twice is drawn the same.
function area(kind, rings, slack, least) {
  const xs = rings[0].map((p) => p[0])
  const ys = rings[0].map((p) => p[1])
  const [west, east, south, north] = [min(xs), max(xs), min(ys), max(ys)]
  if (Math.max(east - west, north - south) < least) return
  const kept = rings.map((ring) => simple(ring, slack)).filter((ring) => ring.length > 3)
  if (kept.length === 0) return
  for (let y = Math.floor(south / TILE) * TILE; y <= north; y += TILE) {
    for (let x = Math.floor(west / TILE) * TILE; x <= east; x += TILE) {
      put(tileAt(x, y), kind, kept)
    }
  }
}

function min(values) {
  return values.reduce((a, b) => Math.min(a, b))
}

function max(values) {
  return values.reduce((a, b) => Math.max(a, b))
}

function put(at, kind, parts) {
  if (!tiles.has(at)) tiles.set(at, { data: [] })
  const { data } = tiles.get(at)
  const left = (at % COLUMNS) * TILE - 180
  const bottom = Math.floor(at / COLUMNS) * TILE - 90
  varint(kind, data)
  varint(parts.length, data)
  for (const points of parts) {
    let [x, y] = [0, 0]
    const steps = []
    for (const point of points) {
      const nx = Math.round((point[0] - left) * UNIT)
      const ny = Math.round((point[1] - bottom) * UNIT)
      if (steps.length > 0 && nx === x && ny === y) continue
      steps.push([nx - x, ny - y])
      ;[x, y] = [nx, ny]
    }
    varint(steps.length, data)
    for (const [dx, dy] of steps) {
      signed(dx, data)
      signed(dy, data)
    }
  }
}

function varint(n, to = bytes) {
  while (n > 127) {
    to.push((n & 127) | 128)
    n >>>= 7
  }
  to.push(n)
}

function signed(n, to) {
  varint(n < 0 ? -n * 2 - 1 : n * 2, to)
}

// Without the points that are within `slack` of a line between those kept.
function simple(points, slack) {
  const keep = new Uint8Array(points.length)
  keep[0] = keep[points.length - 1] = 1
  const parts = [[0, points.length - 1]]
  while (parts.length > 0) {
    const [first, last] = parts.pop()
    let far = slack
    let at = -1
    for (let i = first + 1; i < last; i++) {
      const d = off(points[i], points[first], points[last])
      if (d > far) [far, at] = [d, i]
    }
    if (at === -1) continue
    keep[at] = 1
    parts.push([first, at], [at, last])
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
