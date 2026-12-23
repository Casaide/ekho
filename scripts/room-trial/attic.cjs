// A made-up computer in an attic, as a real subsystem: what runs on it, each
// with how it stands, and some that can be restarted.
//
// Beyond what the runtime documents, it marks: a state field's `ok`, the value
// it should have (or a list), and `busy`, those that pass by themselves; and a
// command's `on`, the field it's for. And two fields hold readings, found by
// their `display`: `stats`, a list of what it measures of itself, and
// `details`, such a list for each other field by name. A reading is its
// `label`, `value`, `unit` (`bytes`, `since` for a moment in seconds since
// 1970, or what to write after it), `of`, the whole, and `high`, from which
// on it's worth looking at. Consoles that don't know them pass them by.
const RUNS = [
  { name: 'photos', restart: 'uploads stop for a moment.' },
  { name: 'music', restart: 'what is playing stops.' },
  { name: 'web-pages', label: 'web pages', restart: 'the pages stop for a moment.' },
  { name: 'backups' },
  { name: 'wifi' },
  { name: 'name-lookups', label: 'name lookups' },
  { name: 'printer' },
  { name: 'doorbell' },
  { name: 'heating' },
  { name: 'ssh' }
]

module.exports = async function start(ipc, ready) {
  const state = Object.fromEntries(RUNS.map((r) => [r.name, 'up']))
  const labelOf = (r) => r.label || r.name

  ipc.serveUI('<!doctype html><title>attic</title>')
  ipc.describe({
    id: 'attic',
    version: '1.0.0',
    label: 'attic computer',
    commands: RUNS.filter((r) => r.restart).map((r) => ({
      name: 'restart-' + r.name,
      label: 'restart ' + labelOf(r),
      ask: r.restart,
      on: r.name
    })),
    events: RUNS.flatMap((r) => [
      { name: 'down-' + r.name, label: labelOf(r) + ' stopped' },
      { name: 'up-' + r.name, label: labelOf(r) + ' is back' }
    ]),
    state: [
      ...RUNS.map((r) => ({
        name: r.name,
        label: labelOf(r),
        type: 'string',
        display: 'text',
        ok: 'up',
        busy: ['starting', 'restarting']
      })),
      { name: 'stats', display: 'stats' },
      { name: 'details', display: 'details' }
    ]
  })

  const GB = 1e9
  const began = Math.floor(Date.now() / 1000) - 12 * 86_400
  const stats = [
    { label: 'temperature', value: 48, unit: '°C', high: 75 },
    { label: 'started', value: began, unit: 'since' },
    { label: 'memory', value: 1.3 * GB, unit: 'bytes', of: 4 * GB, high: 3.6 * GB },
    { label: 'disk', value: 21 * GB, unit: 'bytes', of: 64 * GB, high: 58 * GB }
  ]
  // When each started, or stopped.
  const moments = Object.fromEntries(RUNS.map((r, i) => [r.name, began + (i % 4) * 2.7 * 86_400]))
  const detailsOf = (r, i) => {
    const back = i % 3 === 0 ? [] : [{ label: 'brought back', value: i % 3, unit: 'times' }]
    const moment = { value: moments[r.name], unit: 'since' }
    if (state[r.name] === 'stopped') {
      return [{ label: 'exit code', value: 1 }, { label: 'went off', ...moment }, ...back]
    }
    const memory = { label: 'memory', value: (i + 2) * 13e6, unit: 'bytes' }
    return [{ label: 'started', ...moment }, memory, ...back]
  }

  const set = (name, value) => {
    if (value !== state[name]) moments[name] = Math.floor(Date.now() / 1000)
    state[name] = value
    const details = Object.fromEntries(RUNS.map((r, i) => [r.name, detailsOf(r, i)]))
    ipc.reportState({ ...state, stats, details })
  }
  ipc.onCommand(async (command) => {
    const name = command.replace(/^restart-/, '')
    if (!Object.hasOwn(state, name)) throw new Error('unknown command: ' + command)
    set(name, 'restarting')
    await new Promise((resolve) => setTimeout(resolve, 3000))
    set(name, 'up')
    return 'ok'
  })

  set('photos', 'up')
  if (ready) ready()
  return {
    // The disk fills up.
    fill() {
      stats[3].value = 61 * GB
      set('photos', state.photos)
    },
    // Stops what's up, and starts what isn't.
    turn(name) {
      const up = state[name] === 'up'
      set(name, up ? 'stopped' : 'up')
      ipc.emit((up ? 'down-' : 'up-') + name, {})
    }
  }
}
