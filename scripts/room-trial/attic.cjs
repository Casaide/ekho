// A made-up computer in an attic, as a real subsystem: what runs on it, each
// with how it stands, and some that can be restarted.
//
// Beyond what the runtime documents, it marks: a state field's `ok`, the value
// it should have (or a list), and `busy`, those that pass by themselves; and a
// command's `on`, the field it's for. Consoles that don't know them pass them
// by.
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
    state: RUNS.map((r) => ({
      name: r.name,
      label: labelOf(r),
      type: 'string',
      display: 'text',
      ok: 'up',
      busy: ['starting', 'restarting']
    }))
  })

  const set = (name, value) => {
    state[name] = value
    ipc.reportState({ ...state })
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
    // Stops what's up, and starts what isn't.
    turn(name) {
      const up = state[name] === 'up'
      set(name, up ? 'stopped' : 'up')
      ipc.emit((up ? 'down-' : 'up-') + name, {})
    }
  }
}
