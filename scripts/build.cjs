// bare-build, with the app's code joined before it's put in the app
// (scripts/join.cjs), so ekho opens sooner. It takes what bare-build takes:
//
//   node scripts/build.cjs app.ts --host linux-x64 --runtime bare-native/runtime ...
const path = require('path')
const join = require('./join.cjs')

// bare-build has no option for a step between packing and building.
const root = path.dirname(require.resolve('bare-build'))
const packing = require.resolve(path.join(root, 'lib/pack-bundle'))
const pack = require(packing)
require.cache[packing].exports = async (...args) => join(await pack(...args))

require(path.join(root, 'bin.js'))
