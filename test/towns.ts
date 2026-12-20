import tap from 'bare-tap'
import b4a from 'b4a'
import Towns from '../lib/towns.ts'
import Messenger from '../lib/messenger.ts'
import { FakeGeo } from './helpers.ts'
import data from '../lib/towns.txt' with { type: 'binary' }

const { test } = tap

// The real file's lines for a few towns, in the same shape.
const DATA = [
  'BG.38\tBlagoevgrad',
  'BG.42\tSofia-Capital',
  '',
  'sx2rj8u\t71306\tBlagoevgrad\tBG.38',
  'sx2wn2r\t9232\tBansko\tBG.38',
  'sx2wq10\t12486\tRazlog\tBG.38',
  'sx2y8qh\t3166\tBelitsa\tBG.38',
  'sx2z4fq\t6008\tYakoruda\tBG.38',
  'sx8dfub\t1152556\tSofia\tBG.42',
  'zzzzzzz\t1500\tNowhere\tXX',
  ''
].join('\n')

function towns() {
  return new Towns(b4a.from(DATA))
}

test('a city-sized place is named for the biggest town in it', (t) => {
  t.equal(towns().name('sx2wn'), 'Bansko')
  t.equal(towns().name('sx2wn2'), 'Bansko', 'and so is a smaller one')
})

test('a place with no town in it is named for the nearest one around it', (t) => {
  // sx2ty is the slopes south of Bansko: no town of its own.
  t.equal(towns().name('sx2ty'), 'near Bansko')
})

test('a bigger place is named for its biggest town, as an area', (t) => {
  t.equal(towns().name('sx2w'), 'Razlog area')
  t.equal(towns().name('sx2'), 'Blagoevgrad area')
  t.equal(towns().name('sx'), 'Sofia area')
})

test('a place smaller than a town is kept to is named for the town it is in', (t) => {
  t.equal(towns().name('sx2wn2r9'), 'Bansko')
})

test('a small place with no town in or around it is named from the place around it', (t) => {
  // sx2wzz: nothing in it or beside it; sx2wz, around it, has Belitsa beside.
  t.equal(towns().name('sx2wzz'), 'near Belitsa')
})

test('a place with no town in or around it has no name', (t) => {
  t.equal(towns().name('7zzzz'), null)
})

test('where a place is: the province and country of the town it is named for', (t) => {
  t.equal(towns().where('sx2ty'), 'Blagoevgrad region, BG')
  t.equal(towns().where('sx8df'), 'Sofia-Capital region, BG')
  t.equal(towns().where('zzzzz'), 'XX', 'a town with no province known: its country')
  t.equal(towns().where('7zzzz'), null)
})

test('the first and last towns in the file are found', (t) => {
  t.equal(towns().name('sx2rj'), 'Blagoevgrad')
  t.equal(towns().name('zzzzz'), 'Nowhere')
})

function setup(places: string[]) {
  return new Messenger({ geo: new FakeGeo() as never, places, towns: towns() })
}

test('a followed place is named for its town, and keeps its code', (t) => {
  const messenger = setup(['sx2ty'])
  const place = messenger.contacts.get('geo:sx2ty')!
  t.equal(place.name, 'near Bansko')
  t.equal(place.alias, null)
  t.equal(messenger.placeName('sx2ty'), 'near Bansko')

  messenger.followPlace('7zzzz')
  t.equal(messenger.contacts.get('geo:7zzzz')!.name, '#7zzzz', 'no town: its code')
})

test('the name the user gives a place wins over its town', (t) => {
  const messenger = setup([])
  messenger.followPlace('sx2ty', 'the slopes')
  t.equal(messenger.placeName('sx2ty'), 'the slopes')
})

test('a place saved by an older ekho under its code is named for its town', (t) => {
  const old = new Messenger({ geo: new FakeGeo() as never, places: ['sx2wn'] })
  t.equal(old.contacts.get('geo:sx2wn')!.name, '#sx2wn')

  const messenger = new Messenger({
    geo: new FakeGeo() as never,
    places: ['sx2wn'],
    towns: towns(),
    state: JSON.parse(JSON.stringify(old.toJSON()))
  })
  t.equal(messenger.contacts.get('geo:sx2wn')!.name, 'Bansko')
})

test('a place split off from a channel is named for its town again', (t) => {
  const messenger = setup(['sx2ty'])
  const channel = messenger.addChannel('#town')
  messenger.linkPlace(channel, 'sx2ty')
  t.equal(messenger.placeName('sx2ty'), 'near Bansko', 'linked, still by its town')

  messenger.unlinkPlace(channel, 'sx2ty')
  t.equal(messenger.contacts.get('geo:sx2ty')!.name, 'near Bansko')
})

test('the town list built into ekho names places around the world', (t) => {
  const real = new Towns(data)
  t.equal(real.name('sx2wn'), 'Bansko')
  t.equal(real.name('sx2ty'), 'near Bansko')
  t.equal(real.where('sx2ty'), 'Blagoevgrad region, BG')
  t.equal(real.name('gcpvj'), 'London')
  t.equal(real.name('9q8yy'), 'San Francisco')
})
