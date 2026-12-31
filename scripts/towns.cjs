// Builds lib/towns.txt, the town list places are named from, out of
// GeoNames' towns of 1000 people or more (CC BY 4.0, geonames.org), as
// packaged on npm by all-the-cities (with population) and cities.json
// (province and county names). Not run by the app or CI:
//
//   npm i --no-save all-the-cities@3.1.0 cities.json@1.1.67
//   node scripts/towns.cjs
//
// The file is the provinces, one per line (`BG.38\tBlagoevgrad`), a blank
// line, then the towns sorted by geohash (`sx2wn7d\t8543\tBansko\tBG.38`),
// so a cell's towns are one run of lines found by binary search. A province
// with the name of a town in the same country says so after it (`\ttown`).
// Where provinces are too big to say much, a town has its county as well:
// `GB.ENG.D4`, Devon.

const fs = require('fs')
const path = require('path')
const cities = require('all-the-cities')
const admin1 = require('cities.json/admin1.json')
const admin2 = require('cities.json/admin2.json')
const placed = require('cities.json/cities.json')

// Countries people know by their counties, and where GeoNames has them tidy.
const COUNTIES = new Set(['GB', 'IE', 'FR', 'IT', 'ES', 'US'])
// What GeoNames puts round some of their names, but not others'.
const BEFORE =
  /^((provincia|prov[ií]ncia|province)( autonoma)?|citt[àa] metropolitana|metropolitan city|d[ée]partement|((metropolitan|royal|city and) )?borough|city and county|county|city|(urban )?municipality) (of|di|de|da|du) /i
const AFTER =
  / (county borough|city and county council|capitale|council|planning region|census area|divisional secretariat)$/i
const RENAMED = {
  'Provincia Verbano-Cusio-Ossola': 'Verbano-Cusio-Ossola',
  "Provincia dell' Aquila": "L'Aquila",
  'District of Rutland': 'Rutland',
  'Capitol Planning Region': 'Greater Hartford',
  'Sir Powys': 'Powys',
  México: 'State of Mexico',
  Takao: 'Kaohsiung',
  'Città metropolitana di Roma Capitale': 'Rome',
  'Città metropolitana di Milano': 'Milan',
  'Provincia di Venezia': 'Venice',
  'Provincia di Genova': 'Genoa',
  Napoli: 'Naples',
  'Ho Chi Minh City (HCMC)': 'Ho Chi Minh City',
  Torino: 'Turin',
  'Mayo County': 'County Mayo',
  'Uíbh Fhailí': 'Offaly',
  'An Longfort': 'Longford',
  'An Cabhán': 'Cavan'
}

const BASE32 = '0123456789bcdefghjkmnpqrstuvwxyz'

function encode(lat, lon, length) {
  let hash = ''
  let bits = 0
  let value = 0
  let even = true
  const la = [-90, 90]
  const lo = [-180, 180]
  while (hash.length < length) {
    const range = even ? lo : la
    const mid = (range[0] + range[1]) / 2
    const v = even ? lon : lat
    value <<= 1
    if (v >= mid) {
      value |= 1
      range[0] = mid
    } else {
      range[1] = mid
    }
    even = !even
    if (++bits === 5) {
      hash += BASE32[value]
      bits = 0
      value = 0
    }
  }
  return hash
}

const clean = (s) => s.replace(/[\t\n\r]/g, ' ').trim()

const provinces = new Map(admin1.map((a) => [a.code, plain(clean(a.name))]))
for (const { code, name } of admin2) {
  if (COUNTIES.has(code.slice(0, 2))) provinces.set(code, plain(clean(name)))
}

// `Provincia di Siena` is Siena.
function plain(name) {
  return RENAMED[name] ?? name.replace(BEFORE, '').replace(AFTER, '')
}

// The two lists have the same towns, under the same names, but only one has
// how many live there and only the other their county.
const at = (name, lat, lon) => [name, Number(lat).toFixed(2), Number(lon).toFixed(2)].join()
// The province's from there too: the other's are older, and some countries have
// since given those numbers to other provinces.
const known = new Map(
  placed.map((c) => [
    [c.country, at(c.name, c.lat, c.lng)].join(),
    [c.country + '.' + c.admin1, [c.country, c.admin1, c.admin2].join('.')]
  ])
)
// A town only the older list has is in the province of the nearest one the other
// has.
const near = new Map()
for (const c of placed) {
  if (!near.has(c.country)) near.set(c.country, [])
  near.get(c.country).push(c)
}
function nearest(country, lat, lon) {
  let [best, least] = [null, Infinity]
  const narrow = Math.cos((lat * Math.PI) / 180)
  for (const c of near.get(country) ?? []) {
    const away = Math.hypot(c.lat - lat, (c.lng - lon) * narrow)
    if (away < least) [best, least] = [c, away]
  }
  if (best === null) return null
  return [country + '.' + best.admin1, [country, best.admin1, best.admin2].join('.')]
}

const used = new Set()
const towns = []
const named = new Set()
for (const c of cities) {
  const [lon, lat] = c.loc.coordinates
  const name = clean(c.name)
  if (name === '') continue
  const older = c.country + '.' + c.adminCode
  const [code, county] = known.get([c.country, at(c.name, lat, lon)].join()) ??
    nearest(c.country, lat, lon) ?? [older, '']
  const province = [code, older].find((code) => provinces.has(code)) ?? c.country
  const full = COUNTIES.has(c.country) && provinces.has(county) ? county : province
  used.add(province)
  used.add(full)
  named.add(c.country + '.' + name)
  towns.push(encode(lat, lon, 7) + '\t' + c.population + '\t' + name + '\t' + full)
}
towns.sort()

const head = [...used]
  .filter((code) => provinces.has(code))
  .sort()
  .map((code) => {
    const name = provinces.get(code)
    return code + '\t' + name + (named.has(code.slice(0, 3) + name) ? '\ttown' : '')
  })

const out = path.join(__dirname, '..', 'lib', 'towns.txt')
fs.writeFileSync(out, head.join('\n') + '\n\n' + towns.join('\n') + '\n')
console.log(towns.length + ' towns, ' + head.length + ' provinces')
