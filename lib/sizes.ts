// Left free on the disk, for the rest of the phone and what a store needs.
export const SPARE = 200 * 1024 * 1024

const UNITS = ['bytes', 'KB', 'MB', 'GB', 'TB']

// How big a file is, in words, as phones count it (a KB is 1000 bytes):
// `812 bytes`, `3.4 MB`, `120 MB`.
export function size(bytes: number): string {
  let n = bytes
  let unit = 0
  while (n >= 999.5 && unit < UNITS.length - 1) {
    n /= 1000
    unit++
  }
  const short = unit === 0 || n >= 99.95 ? String(Math.round(n)) : n.toFixed(1)
  return short.replace(/\.0$/, '') + ' ' + UNITS[unit]
}
