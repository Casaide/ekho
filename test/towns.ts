import tap from 'bare-tap'
import b4a from 'b4a'
import Towns from '../lib/towns.ts'
import Messenger from '../lib/messenger.ts'
import { FakeGeo } from './helpers.ts'
import data from '../lib/towns.txt' with { type: 'binary' }

const { test } = tap

// The real file's lines for a few towns, in the same shape.
const DATA = [
  'BG.38\tBlagoevgrad\ttown',
  'BG.42\tSofia-Capital',
  'AD.06\tSant Julià de Loria',
  'GB.ENG\tEngland',
  'GB.ENG.D4\tDevon',
  'GB.ENG.PL\tPlymouth\ttown',
  '',
  'gbvn900\t260000\tPlymouth\tGB.ENG.PL',
  'gcj1500\t5000\tGreat Torrington\tGB.ENG.D4',
  'gcj1600\t3000\tSouth Molton\tGB.ENG.D4',
  'gcj1700\t6000\tElsewhere\tGB.ENG.PL',
  'sp91f8u\t9000\tSant Julià de Lòria\tAD.06',
  'sx2rj8u\t71306\tBlagoevgrad\tBG.38',
  'sx2wn2r\t9232\tBansko\tBG.38',
  'sx2wq10\t12486\tRazlog\tBG.38',
  'sx2wq4k\t1200\tBanya\tBG.38',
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

test('a bigger place is named for the province or county most people in it live in', (t) => {
  t.equal(towns().name('gcj1'), 'Devon', 'not that of its biggest town')
  t.equal(towns().name('sx2w'), 'Blagoevgrad region', 'not taken for the town')
  t.equal(towns().name('sx2'), 'Blagoevgrad region')
  t.equal(towns().name('gbvn'), 'Plymouth region')
  t.equal(towns().name('zzzz'), 'Nowhere area', 'with no province known, its biggest town')
  t.equal(towns().name('sx2t'), 'near Bansko', 'with no town in it, the nearest')
})

test('the biggest places are named for their countries, or a big country its provinces', (t) => {
  t.equal(towns().name('gc'), 'UK and Ireland')
  t.equal(towns().name('ez'), 'Spain')
  t.equal(towns().name('9q'), 'California')
  t.equal(towns().where('gc'), null, 'which says where it is')
  t.equal(towns().name('dg'), null, 'open sea with no town known in it has none')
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
  t.equal(towns().where('gcj15'), 'England region, GB', 'its county left to its name')
  t.equal(towns().where('gcj1'), 'GB', 'a bigger one, whose name says the rest')
})

test('the first and last towns in the file are found', (t) => {
  t.equal(towns().name('sp91f'), 'Sant Julià de Lòria')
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
  t.equal(real.name('gcj1'), 'Devon')
  t.equal(real.name('sx2w'), 'Blagoevgrad region')
  t.equal(real.name('w3gv'), 'Ho Chi Minh City region', 'by the province as it is now')
  t.equal(real.name('w7er'), 'Hanoi region')
  t.equal(real.name('w3fs'), 'An Giang')
  t.equal(real.name('9q9h'), 'Santa Clara County')
})

test('a town is found by the start of its name, the biggest first', (t) => {
  const found = towns().find('ban')
  t.deepStrictEqual(
    found.map((f) => f.name),
    ['Bansko', 'Banya']
  )
  t.equal(found[0].cell, 'sx2wn', 'its city-sized place')
  t.equal(found[0].where, 'Blagoevgrad region, BG')
})

test('a town is found whatever the case and accents, and by a later word', (t) => {
  t.deepStrictEqual(
    towns()
      .find('SANT JULIA')
      .map((f) => f.name),
    ['Sant Julià de Lòria']
  )
  t.deepStrictEqual(
    towns()
      .find('loria')
      .map((f) => f.name),
    ['Sant Julià de Lòria']
  )
})

test('a whole name comes before towns it only starts', (t) => {
  t.deepStrictEqual(
    towns()
      .find('sofia')
      .map((f) => f.name),
    ['Sofia']
  )
  t.equal(towns().find('x').length, 0, 'one letter finds nothing yet')
  t.equal(towns().find('qqq').length, 0)
})

test('finding in the town list built into ekho', (t) => {
  const real = new Towns(data)
  const found = real.find('bansko')
  t.equal(found[0].name, 'Bansko')
  t.equal(found[0].cell, 'sx2wn')
  t.ok(real.find('lon').length <= 8, 'a few at most')
  t.equal(real.find('london')[0].name, 'London', 'the biggest London first')
})

test('a town is found in Cyrillic, and by the Latin spelling Bulgarians use', (t) => {
  const real = new Towns(data)
  t.equal(real.find('Русе')[0].name, 'Ruse')
  t.equal(real.find('велико търново')[0].name, 'Veliko Tŭrnovo')
  t.equal(real.find('tarnovo')[0].name, 'Veliko Tŭrnovo')
  t.equal(real.find('sofia,')[0].name, 'Sofia', 'punctuation typed after is ignored')
})

test('a region already called one is not called a region again', (t) => {
  const real = new Towns(data)
  t.notOk(real.find('bursa')[0].where.includes('Province region'))
})
