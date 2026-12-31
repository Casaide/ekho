import type Messenger from './messenger.ts'
import type { Whois } from './irc.ts'
import { isWhois } from './irc.ts'

// How long the server has to answer. A linked device waits longer, as the
// phone may have to ask a Pi in turn.
const TIMEOUT = 30_000
export const LINKED_TIMEOUT = 45_000

// Who a nick is, null for nobody. `answered`: false when that's only because
// no answer came.
export type Told = (info: Whois | null, answered: boolean) => void

interface Source {
  on(event: 'whois', fn: (...args: any[]) => void): unknown
  off(event: 'whois', fn: (...args: any[]) => void): unknown
}

// Asked of this device's own IRC, or of the device holding the nick for it (a
// Pi). False when there's no IRC to ask.
export function askWhois(messenger: Messenger, nick: string, then: Told): boolean {
  const irc = messenger.irc
  if (irc !== null && irc.ready) {
    answerTo(irc, nick, TIMEOUT, then)
    irc.whois(nick)
    return true
  }
  const remote: any = messenger.paths.carriers.find(
    (c) => c.name !== 'irc' && (c as { network?: string }).network === 'irc' && c.live()
  )
  if (remote === undefined) return false
  remote.query('whois', nick).then((answer: { ok: boolean; value?: unknown }) => {
    const known = answer.ok && isWhois(answer.value)
    then(known ? (answer.value as Whois) : null, known || (answer.ok && answer.value === null))
  })
  return true
}

// The next `whois` event about `nick`, or that none came.
export function answerTo(from: Source, nick: string, timeout: number, then: Told): void {
  const wanted = nick.toLowerCase()
  const done = (info: Whois | null, answered: boolean) => {
    clearTimeout(timer)
    from.off('whois', answer)
    then(info, answered)
  }
  const answer = (got: string, info: Whois | null, answered = true) => {
    if (got.toLowerCase() === wanted) done(info, answered)
  }
  const timer: any = setTimeout(() => done(null, false), timeout)
  timer.unref()
  from.on('whois', answer)
}
