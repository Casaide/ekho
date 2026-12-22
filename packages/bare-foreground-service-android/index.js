const binding = require('./binding')

// Keep the app running while it's off screen, with an ongoing notification
// saying so. Start it while the app is on screen: Android refuses otherwise.

exports.start = function start({
  title,
  body = '',
  channel = 'Running in the background',
  awake = false,
  stopped = null
}) {
  binding.start(channel, title, body, awake, stopped)
}

// Change the notification of a running service, the same way.
exports.update = exports.start

exports.stop = function stop() {
  binding.stop()
}

// Leave the app as the home button does, still running.
exports.background = function background() {
  binding.background()
}

// Whether battery optimisation leaves the app alone in the background.
exports.unrestricted = function unrestricted() {
  return binding.unrestricted()
}

// Ask, with the system's dialog, to let the app run unrestricted.
exports.askUnrestricted = function askUnrestricted() {
  binding.askUnrestricted()
}

// Wake the phone every `minutes` while running, for the app to check its
// connections: a sleeping phone runs no timers. 0 for never.
exports.check = function check(minutes) {
  binding.check(minutes)
}

// Why the app went the last time it was wanted to run: { reason, at, kills }
// (reason: killed, swiped, boot or update; kills: times the system ended it
// since last read), or null. Read once.
exports.lastStop = function lastStop() {
  const json = binding.lastStop()
  return json === '' ? null : JSON.parse(json)
}
