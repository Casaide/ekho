const registry = require('bare-jni-registry')
const binding = require('./binding')

// Keep the touch now on `view`, a bare-ndk view, from the lists it's in, or
// let them have it again. Android forgets it as the next touch begins.
module.exports = function hold(view, on) {
  binding.hold(registry.adopt(binding, view), on)
}
