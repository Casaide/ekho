import tap from 'bare-tap'
import RadioSetup from '../lib/radio-setup.ts'
import { fakeTimers, settle } from './helpers.ts'

const { test } = tap

const SET = { region: 3, preset: 6 }
const RESTART = 12_000

function setup(change: () => Promise<boolean>) {
  const timers = fakeTimers()
  const steps: string[] = []
  const radioSetup = new RadioSetup({ timers })
  radioSetup.on('change', () => steps.push(radioSetup.state))
  const radio = { id: '!e2f4a910', session: 'a', settings: { region: 0, preset: 0 }, change }
  return { timers, steps, radioSetup, radio: radio as never }
}

// A radio connected to again: another session once it restarted.
function back(settings: object, own: { id?: string; session?: string } = {}) {
  const { id = '!e2f4a910', session = 'b' } = own
  const said: string[] = []
  const radio = {
    id,
    settings,
    said,
    asks: async () => session,
    finish: async () => void said.push('finish'),
    destroy: () => void said.push('destroy')
  }
  return radio as any
}

test('a change the radio takes at once is done', async (t) => {
  const { radioSetup, radio, steps } = setup(async () => false)
  await radioSetup.start(radio, SET)
  t.deepStrictEqual(steps, ['changing', 'done'])
  t.notOk(radioSetup.busy)
})

test('one it restarts for is done once it is back and says so', async (t) => {
  const { radioSetup, radio, steps, timers } = setup(async () => true)
  await radioSetup.start(radio, SET)
  t.ok(radioSetup.busy)
  radioSetup.clear()
  t.equal(radioSetup.state, 'restarting', 'leaving the screen stops nothing')
  timers.tick(RESTART)
  radioSetup.connected(back(SET))
  await settle()
  t.deepStrictEqual(steps, ['changing', 'restarting', 'done'])
})

test('back before it restarted, it is asked only after', async (t) => {
  const { radioSetup, radio, timers } = setup(async () => true)
  await radioSetup.start(radio, SET)
  timers.tick(5_000)
  const early = back(SET)
  // It restarts under the connection, and answers nothing.
  Object.assign(early, { asks: async () => Promise.reject(new Error('NO_ANSWER')) })
  radioSetup.connected(early)
  await settle()
  t.equal(radioSetup.state, 'restarting')
  timers.tick(7_000)
  await settle()
  t.equal(radioSetup.state, 'restarting')
  t.deepStrictEqual(early.said, ['destroy'], 'another connection is made')
  radioSetup.connected(back({ region: 3, preset: 0 }))
  await settle()
  t.equal(radioSetup.error, 'REFUSED', 'put right by the radio as it started')
})

test('a radio that never restarted was cut off, and is told to keep it', async (t) => {
  const { radioSetup, radio, timers } = setup(async () => true)
  await radioSetup.start(radio, SET)
  timers.tick(RESTART)
  const same = back(SET, { session: 'a' })
  radioSetup.connected(same)
  await settle()
  t.deepStrictEqual(same.said, ['finish'])
  t.equal(radioSetup.state, 'restarting', 'not done: it would forget it all when turned off')
  timers.tick(RESTART)
  radioSetup.connected(back(SET))
  await settle()
  t.equal(radioSetup.state, 'done')
})

test('a radio back with other settings than asked for did not keep them', async (t) => {
  const { radioSetup, radio, timers } = setup(async () => true)
  await radioSetup.start(radio, SET)
  timers.tick(RESTART)
  radioSetup.connected(back({ region: 3, preset: 0 }))
  await settle()
  t.equal(radioSetup.state, 'failed')
  t.equal(radioSetup.error, 'REFUSED')
})

test('another radio, or none, is said', async (t) => {
  const { radioSetup, radio, timers } = setup(async () => true)
  await radioSetup.start(radio, SET)
  radioSetup.connected(back(SET, { id: '!00000001' }))
  t.equal(radioSetup.error, 'OTHER')

  await radioSetup.start(radio, SET)
  timers.tick(120_000)
  t.equal(radioSetup.error, 'AWAY')
  radioSetup.connected(back(SET))
  await settle()
  t.equal(radioSetup.state, 'done', 'it only took its time')
})

test('a radio that answers nothing says why', async (t) => {
  const { radioSetup, radio } = setup(async () => {
    throw new Error('NO_ANSWER')
  })
  await radioSetup.start(radio, SET)
  t.equal(radioSetup.state, 'failed')
  t.equal(radioSetup.error, 'NO_ANSWER')
  radioSetup.connected(back(SET))
  await settle()
  t.equal(radioSetup.state, 'failed')
})
