import type { Overview } from '../overview.ts'
import { colors } from './kit.ts'
import { Echo } from './echo.ts'

// Each tone of the status line's colour key, read when drawn so a theme
// change shows.
const TONES = {
  lora: 'lora',
  irc: 'irc',
  other: 'soft',
  busy: 'muted',
  off: 'failed'
} as const

export function toneColor(line: Overview): string {
  return colors[TONES[line.tone]]
}

export function isLive(line: Overview): boolean {
  return line.tone === 'lora' || line.tone === 'irc' || line.tone === 'other'
}

// The logo as the status: its dot lit while something can send, an arc
// more for each other path up (`up` in all), red and unlit when nothing can.
export function paintStatus(echo: Echo, line: Overview, up: number): void {
  const live = isLive(line)
  echo.paint(toneColor(line), live ? Math.min(3, Math.max(0, up - 1)) : 0, {
    dim: line.tone === 'busy' ? 0.6 : 1,
    glow: live
  })
}

export function statusEcho(line: Overview, up: number, size: number): Echo {
  const echo = new Echo(size)
  paintStatus(echo, line, up)
  return echo
}
