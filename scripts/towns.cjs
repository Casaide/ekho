// Builds lib/towns.txt, the town list places are named from, out of
// GeoNames' towns of 1000 people or more (CC BY 4.0, geonames.org), as
// packaged on npm by all-the-cities (with population) and cities.json
// (province names). Not run by the app or CI:
//
//   npm i --no-save all-the-cities@3.1.0 cities.json@1.1.67
//   node scripts/towns.cjs
//
// The file is the provinces, one per line (`BG.38\tBlagoevgrad`), a blank
// line, then the towns sorted by geohash (`sx2wn7d\t8543\tBansko\tBG.38`),
// so a cell's towns are one run of lines found by binary search.

const fs = require('fs')
const path = require('path')
const cities = require('all-the-cities')
const admin1 = require('cities.json/admin1.json')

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

const provinces = new Map(admin1.map((a) => [a.code, clean(a.name)]))
const used = new Set()
const towns = []
for (const c of cities) {
  const [lon, lat] = c.loc.coordinates
  const name = clean(c.name)
  if (name === '') continue
  const code = c.country + '.' + c.adminCode
  const province = provinces.has(code) ? code : c.country
  used.add(province)
  towns.push(encode(lat, lon, 7) + '\t' + c.population + '\t' + name + '\t' + province)
}
towns.sort()

const head = [...used]
  .filter((code) => provinces.has(code))
  .sort()
  .map((code) => code + '\t' + provinces.get(code))

const out = path.join(__dirname, '..', 'lib', 'towns.txt')
fs.writeFileSync(out, head.join('\n') + '\n\n' + towns.join('\n') + '\n')
console.log(towns.length + ' towns, ' + head.length + ' provinces')
