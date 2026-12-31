import type { Whois } from '../irc.ts'
import { keyIn } from '../public-profile.ts'

// A whois answer, a line per thing known. `answered`: false when none came.
export function whoisText(nick: string, info: Whois | null, answered = true): string {
  if (!answered) return 'No answer from IRC. Try again.'
  if (info === null) return nick + " isn't on IRC now"
  // The key to a public profile is for ekho to read, not anyone.
  const real = info.realname && keyIn(info.realname) !== null ? 'on ekho' : info.realname
  const lines = [info.nick + (real ? ' (' + real + ')' : '')]
  if (info.user !== null) lines.push(info.user + '@' + info.host)
  if (info.account !== null) lines.push('logged in as ' + info.account)
  if (info.channels.length > 0) lines.push('in ' + info.channels.join(' '))
  if (info.idle !== null) lines.push('idle ' + idle(info.idle))
  if (info.away !== null) lines.push('away: ' + info.away)
  if (info.server !== null) lines.push('on ' + info.server)
  lines.push(...(info.more ?? []))
  return lines.join('\n')
}

function idle(seconds: number): string {
  if (seconds < 60) return seconds + 's'
  if (seconds < 3600) return Math.floor(seconds / 60) + 'm'
  return Math.floor(seconds / 3600) + 'h ' + Math.floor((seconds % 3600) / 60) + 'm'
}
