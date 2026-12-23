// Said in full this many times a run: whatever goes wrong may go wrong again
// and again, and the log is kept on disk.
const MAX = 20

let said = 0

// The libraries under ekho call this with an error they've caught and are
// about to recover from, by dropping the connection it came from, say. The
// one on npm throws again whatever looks like a bug, where nothing can catch
// it, which ends the process. ekho has to stay up (AGENTS.md, decision 14), so
// here it's logged and they carry on.
module.exports = function safetyCatch(err) {
  if (!isFault(err) || said === MAX) return
  said++
  console.warn('a library recovered from:', err)
  if (said === MAX) console.warn('more like it are not logged until ekho starts again')
}

// What the one on npm throws again. The rest is ordinary, as a peer hanging up.
function isFault(err) {
  if (!err) return false
  return (
    err instanceof TypeError ||
    err instanceof SyntaxError ||
    err instanceof ReferenceError ||
    err instanceof EvalError ||
    err instanceof RangeError ||
    err instanceof URIError ||
    err.code === 'ERR_ASSERTION' ||
    err.name === 'AssertionError'
  )
}

// Tells this one from the one on npm (keeper.ts).
module.exports.logs = true
