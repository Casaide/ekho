import tap from 'bare-tap'
import { brief } from '../lib/brief.ts'
import { withoutTags } from '../lib/bridge-tags.ts'

const { test } = tap

test('networks named for a bridge are left out before what was said', (t) => {
  t.equal(withoutTags('!mc!mt! добър ден!'), 'добър ден!')
  t.equal(withoutTags('!mc !mt good day'), 'good day')
  t.equal(withoutTags('!MC!MT!good day'), 'good day')
  t.equal(withoutTags('!mt! good day'), 'good day')
  t.equal(withoutTags('!bc!ns! 👋'), '👋')
})

test('anything else someone wrote stays whole', (t) => {
  const whole = [
    '!mc!mt!',
    '!mc!mt',
    '!mc!mt!!',
    '!mc!mt! !help',
    '!mc!mt !help',
    '!mc!mtr sofia',
    '!mc!help',
    '!mt',
    '!mt!',
    '!mt !help',
    '!mt status',
    '!mtr sofia',
    '!help mt',
    'try !mc!mt! first',
    'mc mt good day',
    '!a7c3e91f is my node'
  ]
  for (const text of whole) t.equal(withoutTags(text), text)
})

test('lists and notifications leave them out too', (t) => {
  t.equal(brief('!mc!mt! good day'), 'good day')
})
