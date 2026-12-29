const registry = require('bare-jni-registry')
const binding = require('./binding')

// Keep the touch now on `view`, a bare-ndk view, from the lists it's in, or
// let them have it again. Android forgets it as the next touch begins.
module.exports = function hold(view, on) {
  binding.hold(registry.adopt(binding, view), on)
}

// Keep the system's own swipe from the edge of the screen, which goes back, off
// `view`: `width` by `height` dp of it from its top left.
module.exports.edge = function edge(view, width, height) {
  binding.edge(registry.adopt(binding, view), width, height)
}
