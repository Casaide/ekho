import tap from 'bare-tap'
import {
  parsePosition,
  positionLink,
  positionText,
  rough,
  saysShared,
  withoutPositions
} from '../lib/position.ts'
import { links } from '../lib/links.ts'
import { brief } from '../lib/brief.ts'

const { test } = tap

const HUT = { lat: 46.361234, lon: 14.110001, about: 0 }
const near = (a: number, b: number) => Math.abs(a - b) < 1e-5

test('a position goes as a map link that anyone can open, and reads back', (t) => {
  const text = positionText(HUT)
  t.equal(text, '📍 https://www.openstreetmap.org/?mlat=46.36123&mlon=14.11000')
  const back = parsePosition(links(text)[0])!
  t.ok(near(back.lat, HUT.lat) && near(back.lon, HUT.lon))
  t.equal(back.about, 0)
})

test('a rough one gives nothing finer away, and says how rough it is', (t) => {
  const area = rough(HUT)
  t.equal(positionLink(area), 'https://www.openstreetmap.org/?mlat=46.36&mlon=14.11')
  t.equal(area.about, 557)
  t.deepStrictEqual(parsePosition(positionLink(area)), area)
  const south = rough({ lat: -33.9, lon: -70.001, about: 0 })
  t.deepStrictEqual(parsePosition(positionLink(south)), south)
})

test('one passed on stays as exact as it came, and no more', (t) => {
  for (const at of ['mlat=46&mlon=14', 'mlat=46.5&mlon=14.1', 'mlat=46.364&mlon=14.114']) {
    const url = 'https://www.openstreetmap.org/?' + at
    t.equal(positionLink(parsePosition(url)!), url)
  }
  const known = rough({ lat: 46.361234, lon: 14.110001, about: 2918 })
  t.equal(positionLink(known), 'https://www.openstreetmap.org/?mlat=46.4&mlon=14.1')
  t.ok(known.about >= 2918, 'never said to be nearer than the radio knows')
})

test('points from other maps are read too, and other links left alone', (t) => {
  for (const url of [
    'https://osm.org/?mlat=46.3612&mlon=14.1100',
    'https://www.openstreetmap.org/?mlon=14.1100&mlat=46.3612#map=15/46.3612/14.1100',
    'https://maps.google.com/?q=46.3612,14.1100',
    'https://maps.google.com/maps?z=12&q=46.3612%2C14.1100',
    'https://www.google.com/maps/search/?api=1&query=46.3612,14.1100',
    'https://maps.apple.com/?ll=46.3612,14.1100&q=Hut',
    'https://maps.apple.com/place?coordinate=46.3612,14.1100&name=Hut',
    'https://www.google.com/maps/place/46.3612,14.1100'
  ]) {
    const position = parsePosition(url)
    t.ok(position !== null && near(position.lat, 46.3612) && near(position.lon, 14.11), url)
  }
  for (const url of [
    'https://www.openstreetmap.org/#map=15/46.36/14.11',
    'https://www.openstreetmap.org/?mlat=96.3612&mlon=14.1100',
    'https://www.openstreetmap.org/?mlat=0.0&mlon=0.0',
    'https://maps.google.com/?q=Bled',
    'https://www.google.com/maps/@46.3612,14.1100,15z',
    'https://www.google.com/maps/@46.3612,14.1100,3a,75y,90h,90t/data=x',
    'https://example.org/?mlat=46.3612&mlon=14.1100',
    'https://example.org/maps.google.com/?q=46.3612,14.1100'
  ]) {
    t.equal(parsePosition(url), null, url)
  }
})

test('where it is read, not opened, the link is left out', (t) => {
  const link = positionLink(HUT)
  t.equal(brief('📍 ' + link), '📍 a position')
  t.equal(brief(link), 'a position')
  t.equal(brief('I am at ' + link + ' until 5'), 'I am at a position until 5')
  t.equal(withoutPositions('no link 📍'), 'no link 📍')
})

test("an iPhone's line about a position sent beside it is known", (t) => {
  t.ok(saysShared('📍 Ridge relay has shared their position with you.'))
  t.ok(saysShared('📍 Ana has shared their position and requested a response with your position.'))
  t.notOk(saysShared('Ana has shared their position with you.'))
  t.notOk(saysShared('📍 meet at the hut'))
})
