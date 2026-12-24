// Whatever a touch, a key or a scroll sets a timer for runs on time. Android's
// events come in between ekho's own turns, and bare-ndk 0.4 no longer looks at
// the timers after one: a tap's action, left for just after it, waited until
// something else woke ekho, seconds later when all was quiet. So each event is
// followed by a `poke`, which must wake it and then call `done`; those that
// come before that share it.
export default function prompt(Class: { prototype: any }, poke: (done: () => void) => void): void {
  const dispatch = Class.prototype._dispatch
  let poked = false
  Class.prototype._dispatch = function (...args: unknown[]) {
    try {
      dispatch.apply(this, args)
    } finally {
      if (!poked) {
        poked = true
        poke(() => (poked = false))
      }
    }
  }
}
