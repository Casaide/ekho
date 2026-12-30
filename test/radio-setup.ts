import tap from 'bare-tap'
import b4a from 'b4a'
import RadioSetup from '../lib/radio-setup.ts'
import { fakeTimers } from './helpers.ts'

const { test } = tap

const SET = { region: 3, preset: 6 }

function setup(change: () => Promise<boolean>) {
  const timers = fakeTimers()
  const steps: string[] = []
  const radioSetup = new RadioSetup({ timers })
  radioSetup.on('change', () => steps.push(radioSetup.state))
  const radio = { id: '!e2f4a910', settings: { region: 0, preset: 0 }, change } as never
  return { timers, steps, radioSetup, radio }
}

const back = (settings: object, id = '!e2f4a910') => ({ id, settings }) as never

test('a change the radio takes at once is done', async (t) => {
  const { radioSetup, radio, steps } = setup(async () => false)
  await radioSetup.start(radio, SET)
  t.deepStrictEqual(steps, ['changing', 'done'])
  t.notOk(radioSetup.busy)
})

test('one it restarts for is done once it is back and says so', async (t) => {
  const { radioSetup, radio, steps } = setup(async () => true)
  await radioSetup.start(radio, SET)
  t.ok(radioSetup.busy)
  radioSetup.clear()
  t.equal(radioSetup.state, 'restarting', 'leaving the screen stops nothing')
  radioSetup.connected(back(SET))
  t.deepStrictEqual(steps, ['changing', 'restarting', 'done'])
})

test('a radio back with other settings than asked for did not keep them', async (t) => {
  const { radioSetup, radio } = setup(async () => true)
  await radioSetup.start(radio, SET)
  radioSetup.connected(back({ region: 3, preset: 0 }))
  t.equal(radioSetup.state, 'failed')
  t.equal(radioSetup.error, 'REFUSED')
})

test('another radio, or none, is said', async (t) => {
  const { radioSetup, radio, timers } = setup(async () => true)
  await radioSetup.start(radio, SET)
  radioSetup.connected(back(SET, '!00000001'))
  t.equal(radioSetup.error, 'OTHER')

  await radioSetup.start(radio, SET)
  timers.tick(120_000)
  t.equal(radioSetup.error, 'AWAY')
  radioSetup.connected(back(SET))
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
  t.equal(radioSetup.state, 'failed')
})
