const binding = require('./binding')

const STATES = ['none', 'available', 'downloading', 'ready']

// Which app installed this one, by package name: null if nothing says.
exports.installer = function installer() {
  return binding.installer()
}

// Ask Play whether there's an update, now and at each `check`, and hear how
// one on its way is going. `fn` gets { state, code, percent }: `code` is the
// new version's code, `percent` how much of it is here. One function, for as
// long as the app runs.
exports.watch = function watch(fn) {
  binding.init((state, code, percent) => fn({ state: STATES[state], code, percent }))
  binding.check()
}

exports.check = binding.check

// Play's own prompt, over the app. Saying yes downloads it while the app
// goes on; it's put in place by `finish`.
exports.start = binding.start

// Put a downloaded one in place: Play closes the app and opens it again.
exports.finish = binding.finish
