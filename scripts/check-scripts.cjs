// Every file in the packed app that Android's Bare reads as a script must be
// one. Its Bare goes by the package.json beside a file alone; a newer one goes
// by what the packing found the file to be. So a package that ships modules
// without saying so passes every test there and ends ekho on start on a phone.
//
//   node scripts/check-scripts.cjs android-arm64
// Needs what the APK build needs (scripts/qvac-hosts.sh).
const path = require('path')
const vm = require('vm')
const pack = require('../node_modules/bare-build/lib/pack-bundle')

const root = path.join(__dirname, '..')
// As the APK build defers them.
const defer = [
  'bare-notifications-darwin',
  'bare-open-url-darwin',
  'bare-pick-image-darwin',
  'bare-pick-file-darwin',
  'bare-voice-darwin'
]

check(process.argv[2])

async function check(host) {
  const app = path.join(root, 'app.ts')
  const bundle = await pack(app, { hosts: [host], linked: true, defer }, root)
  let scripts = 0
  let wrong = 0
  for (const [name] of bundle) {
    if (!isScript(bundle, name)) continue
    scripts++
    try {
      new vm.Script('(function () {' + bundle.read(name) + '\n})', { filename: name })
    } catch (err) {
      wrong++
      console.log('FAIL ' + name + ': ' + err.message)
    }
  }
  console.log(scripts + ' scripts, ' + wrong + " that can't be read as one")
  if (scripts === 0 || wrong > 0) process.exitCode = 1
}

function isScript(bundle, name) {
  if (name.endsWith('.cjs')) return true
  if (!name.endsWith('.js')) return false
  for (let dir = path.posix.dirname(name); ; dir = path.posix.dirname(dir)) {
    const manifest = path.posix.join(dir, 'package.json')
    if (bundle.exists(manifest)) return JSON.parse(bundle.read(manifest)).type !== 'module'
    if (dir === '/') return true
  }
}
