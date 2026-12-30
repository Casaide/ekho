// The app's code joined (join.cjs) still means what it did in files of its own.
//   node --test scripts/join.test.cjs
const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { pathToFileURL } = require('url')
const Bundle = require('bare-bundle')
const join = require('./join.cjs')

const MODULE = JSON.stringify({ type: 'module' })
const LONG = JSON.stringify({ words: Array(20_000).fill('word') })

test('what’s shared is one thing, imported or required', async (t) => {
  const { default: app } = await run(t, {
    '/app.ts': [
      `import counter from 'counter'
       import other from './other.ts'
       export default [counter.next(), other(), counter.next()] as number[]`,
      { counter: '/node_modules/counter/index.js', './other.ts': '/other.ts' }
    ],
    '/other.ts': [
      `import user from 'user'
       export default (): number => user()`,
      { user: '/node_modules/user/index.js' }
    ],
    '/node_modules/counter/index.js': ['let n = 0\nexports.next = () => ++n'],
    '/node_modules/user/index.js': [
      `const counter = require('counter')\nmodule.exports = () => counter.next()`,
      { counter: '/node_modules/counter/index.js' }
    ]
  })
  assert.deepStrictEqual(app, [1, 2, 3])
})

test('a CommonJS default is its default, and its names are there too', async (t) => {
  const { default: app } = await run(t, {
    '/app.ts': [
      `import named, { extra } from 'named'
       import plain from 'plain'
       import whole from 'whole'
       export default [named, extra, plain, whole.default]`,
      {
        named: '/node_modules/named/index.js',
        plain: '/node_modules/plain/index.js',
        whole: '/node_modules/whole/index.js'
      }
    ],
    '/node_modules/named/index.js': ['exports.default = "named"\nexports.extra = "extra"'],
    '/node_modules/plain/index.js': ['module.exports = "plain"'],
    // Bare looks for one only in an object.
    '/node_modules/whole/index.js': ['module.exports = () => {}\nmodule.exports.default = "own"']
  })
  assert.deepStrictEqual(app, ['named', 'extra', 'plain', 'own'])
})

test('what’s loaded when it’s asked for runs only then', async (t) => {
  globalThis.ran = []
  const { load } = await run(t, {
    '/app.ts': [
      `export const load = async () => [(await import('./late.ts')).default, (await import('old')).default]`,
      { './late.ts': '/late.ts', old: '/node_modules/old/index.js' }
    ],
    '/late.ts': ['globalThis.ran.push("late")\nexport default "late"'],
    '/node_modules/old/index.js': ['globalThis.ran.push("old")\nmodule.exports = "old"']
  })
  assert.deepStrictEqual(globalThis.ran, [])
  assert.deepStrictEqual(await load(), ['late', 'old'])
  assert.deepStrictEqual(globalThis.ran, ['late', 'old'])
})

test('what asks where it is stays a file, with all it loads, and so does data', async (t) => {
  const files = {
    '/app.ts': [
      `import where from 'where'
       import short from './short.json' with { type: 'json' }
       import long from './long.json' with { type: 'json' }
       export default [where, short.a, long.words.length]`,
      {
        where: '/node_modules/where/index.js',
        './short.json': '/short.json',
        './long.json': '/long.json'
      }
    ],
    '/short.json': ['{ "a": 1 }'],
    '/long.json': [LONG],
    '/node_modules/where/index.js': [
      `const name = require('./name')\nmodule.exports = name(__filename)`,
      { './name': '/node_modules/where/name.js' }
    ],
    '/node_modules/where/name.js': ['module.exports = (file) => require("path").basename(file)']
  }
  const joined = await join(pack(files))
  assert.deepStrictEqual([...joined.keys()].sort(), [
    '/app.mjs',
    '/common.cjs',
    '/long.json',
    '/node_modules/where/index.js',
    '/node_modules/where/name.js',
    '/node_modules/where/package.json',
    '/package.json'
  ])
  const { default: app } = await run(t, files)
  assert.deepStrictEqual(app, ['index.js', 1, 20_000])
})

test('what this platform doesn’t have is asked for as before', async () => {
  const joined = await join(
    pack({
      '/app.ts': [
        'export const load = () => import("elsewhere")',
        { elsewhere: 'deferred:elsewhere' }
      ]
    })
  )
  assert.match(joined.read('/app.mjs').toString(), /import\("elsewhere"\)/)
  assert.strictEqual(joined.resolutions['/app.mjs'].elsewhere, 'deferred:elsewhere')
})

test('a module that would be there twice stops the build', async () => {
  const files = {
    '/app.ts': [
      `import state from './state.ts'\nimport user from 'user'\nexport default [state, user]`,
      { './state.ts': '/state.ts', user: '/node_modules/user/index.js' }
    ],
    '/state.ts': ['export default {}'],
    '/node_modules/user/index.js': [
      'module.exports = require("../../state.ts")',
      { '../../state.ts': '/state.ts' }
    ]
  }
  await assert.rejects(join(pack(files)), /joined twice: \/state\.ts/)
})

test('a name two files have is still each one’s own', async (t) => {
  const { default: app } = await run(t, {
    '/app.ts': [
      `import One from './one.ts'\nimport Two from './two.ts'\nexport default [One.name, Two.name]`,
      { './one.ts': '/one.ts', './two.ts': '/two.ts' }
    ],
    '/one.ts': ['class Link {}\nexport default Link'],
    '/two.ts': ['class Link {}\nexport default Link']
  })
  assert.deepStrictEqual(app, ['Link', 'Link'])
})

// A bundle as bare-pack makes one: each file with what its imports mean.
function pack(files) {
  const bundle = new Bundle()
  bundle.write('/package.json', MODULE)
  for (const [key, [source, imports = {}]] of Object.entries(files)) {
    const home = /^\/node_modules\/[^/]+/.exec(key)
    const manifest = (home === null ? '' : home[0]) + '/package.json'
    if (home !== null) bundle.write(manifest, '{}')
    bundle.write(key, source, {
      main: key === '/app.ts',
      imports: { '#package': manifest, ...imports }
    })
  }
  return bundle
}

// Joined, written out and run: by Node, which finds a file by where it is.
async function run(t, files) {
  const joined = await join(pack(files))
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'join-'))
  t.after(() => fs.rmSync(dir, { recursive: true }))
  for (const key of joined.keys()) {
    const file = path.join(dir, key)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    let source = joined.read(key).toString()
    if (key === '/app.mjs' || key === '/common.cjs') {
      for (const [name, target] of Object.entries(joined.resolutions[key])) {
        if (name.startsWith('#') || !joined.exists(target)) continue
        // Where it's loaded, not where common.cjs is asked for it by name.
        for (const loads of ['from ', 'import(', 'require(']) {
          source = source.replaceAll(
            loads + JSON.stringify(name),
            loads + JSON.stringify(path.join(dir, target))
          )
        }
      }
    }
    fs.writeFileSync(file, source)
  }
  return import(pathToFileURL(path.join(dir, '/app.mjs')))
}
