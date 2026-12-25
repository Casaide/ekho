import type Ui from './index.ts'
import type { Parted } from '../messenger.ts'
import { PARTED } from '../messenger.ts'
import { colors, link, text, view } from './kit.ts'
import style from './style.ts'

const DAY = 24 * 60 * 60 * 1000

export type Left = Parted & { id: string }

// When the messages of a chat you left go.
export function goes(left: Parted, now: number): string {
  const days = Math.ceil((left.at + PARTED - now) / DAY)
  if (days >= 7) return 'in a week'
  return days > 1 ? 'in ' + days + ' days' : 'today'
}

export function leftWords(left: Parted, now: number): string {
  return 'you left ' + calledLeft(left) + '. its messages go ' + goes(left, now) + '.'
}

export function calledLeft(left: Parted): string {
  return left.alias ?? left.name
}

// In a list of what you follow, where it was: said, and undone at a tap.
export function leftRow(ui: Ui, left: Left): any {
  const words = style.say(leftWords(left, ui.messenger.now()), [calledLeft(left)])
  return view({ flexDirection: 'row', alignItems: 'center', gap: 10 }, [
    text(words, { color: colors.muted, fontSize: 12, flex: 1 }),
    link('undo', () => ui.rejoin(left.id))
  ])
}

// The followed and the just left in one list, each where it was before.
export function inPlace(before: string[], now: string[]): string[] {
  const stays = before.filter((id) => now.includes(id))
  return [...stays, ...now.filter((id) => !stays.includes(id))]
}
