// A made-up tile puzzle, as a real subsystem: three by three tiles to slide
// into place. It says what it can do and how it stands (`describe`), and
// ekho's controls are drawn from that alone.
//
// Beyond what the runtime documents, it marks: a command's `label`, what it
// asks first (`ask`, only while the field `askWhen` is set; false for never),
// the field a yes or no switches (`field`, with `labels` for on and off); an
// event's `label`, which says it in the chat, and `role: 'change'`, which
// draws the line. Consoles that don't know them pass them by.
const SIZE = 3
const HOLE = SIZE * SIZE - 1
const SOLVED = [...Array(SIZE * SIZE).keys()]
// Five moves from done, so a trial is short.
const START = [5, 4, 3, 6, 7]

module.exports = async function start(ipc, ready) {
  let board, moves, signedIn, solved, hints
  let picture = 0
  let loading = null

  ipc.serveUI(require('./puzzle-ui.cjs'))
  ipc.describe({
    id: 'tile-puzzle',
    version: '1.0.0',
    label: 'tile puzzle',
    commands: [
      { name: 'signIn', label: 'sign in', ask: false },
      {
        name: 'showHints',
        args: { on: 'bool' },
        field: 'hints',
        labels: { on: 'hide hints', off: 'show hints' },
        ask: false
      },
      { name: 'solve', ask: 'this skips the game and shows the reward.' },
      { name: 'reset', ask: 'a team is playing. they lose their progress.', askWhen: 'playing' },
      { name: 'setImage', label: 'new picture', args: { link: 'string' }, ask: false }
    ],
    events: [
      { name: 'signedIn', label: 'a team signed in' },
      { name: 'moved' },
      { name: 'solved', label: 'solved' },
      { name: 'reset', label: 'reset for the next team', role: 'change' }
    ],
    state: [
      { name: 'solved', type: 'bool', display: 'tick', role: 'terminal' },
      { name: 'playing', type: 'bool', display: 'badge' },
      { name: 'moves', type: 'uint', display: 'count' },
      { name: 'hints', type: 'bool', display: 'tick', label: 'hints showing' },
      { name: 'download', display: 'progress', label: 'new picture' }
    ]
  })

  const show = () => {
    ipc.sendUI({ t: 'show', board, moves, signedIn, solved, hints, picture })
    const state = { solved, playing: signedIn && !solved, moves, hints }
    if (loading !== null) state.download = { what: 'picture', received: loading, total: 100 }
    ipc.reportState(state)
  }
  const slide = (tile) => {
    const hole = board.indexOf(HOLE)
    const far =
      Math.abs((tile % SIZE) - (hole % SIZE)) + Math.abs(((tile / SIZE) | 0) - ((hole / SIZE) | 0))
    if (far !== 1) return false
    board[hole] = board[tile]
    board[tile] = HOLE
    return true
  }
  const fresh = () => {
    board = [...SOLVED]
    for (const tile of START) slide(tile)
    moves = 0
    signedIn = solved = hints = false
  }
  const signIn = () => {
    if (signedIn) return
    signedIn = true
    ipc.emit('signedIn', {})
  }
  const finish = () => {
    board = [...SOLVED]
    solved = true
    hints = false
    ipc.emit('solved', { moves })
  }

  ipc.onUIMessage((m) => {
    if (m.t === 'signIn') signIn()
    if (m.t === 'move' && signedIn && !solved && slide(m.tile)) {
      moves++
      ipc.emit('moved', { moves })
      if (board.every((tile, i) => tile === i)) finish()
    }
    show()
  })

  const commands = {
    signIn,
    showHints: ({ on }) => {
      hints = on === true
    },
    solve: () => {
      signedIn = true
      if (!solved) finish()
    },
    reset: () => {
      fresh()
      ipc.emit('reset', {})
    },
    // Nothing is fetched: it only counts up, as a download would.
    setImage: ({ link }) => {
      if (!/^https?:\/\/\S+$/.test(link)) throw new Error('that is not a link to a picture')
      loading = 0
      const timer = setInterval(() => {
        loading += 10
        if (loading > 100) {
          clearInterval(timer)
          loading = null
          picture++
        }
        show()
      }, 300)
    }
  }
  ipc.onCommand((name, args) => {
    if (!Object.hasOwn(commands, name)) throw new Error('unknown command: ' + name)
    commands[name](args || {})
    show()
    return 'ok'
  })

  fresh()
  show()
  if (ready) ready()
  return async () => {}
}
