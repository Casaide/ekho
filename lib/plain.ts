// An error in a line people can read: the first line of its message, cut
// short, never its stack (that goes to errors.log). Failures only the user
// can fix say how.
const MAX = 140

export default function plain(err: unknown): string {
  const message = err instanceof Error ? err.message : err === undefined ? '' : String(err)
  if (/SecurityException.*BLUETOOTH|BLUETOOTH_\w+ permission/i.test(message)) {
    return "bluetooth isn't allowed: allow nearby devices in android settings, apps, ekho, permissions"
  }
  const first = message.split('\n')[0].trim()
  if (first === '') return 'something went wrong'
  const line = 'something went wrong: ' + first
  return line.length > MAX ? line.slice(0, MAX - 1) + '…' : line
}
