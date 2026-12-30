// The packed app's thousand files of code, joined into two: app.mjs, ours and
// every module, and common.cjs, every CommonJS file. Bare reads, lexes and
// links each file on its own as it starts, before a line of ekho runs, which
// was over half the time ekho took to open. No name is shortened and no line
// folded, so a stack in errors.log can still be read: a comment before each
// file's code says which it's from.
//
// A file that asks where it is (an addon's binding) stays a file, with all it
// loads, and so do data and long lists. What's only loaded when it's asked for
// still runs only then.
const Bundle = require('bare-bundle')
const id = require('bare-bundle-id')
const esbuild = require('esbuild')

const PLACED = /\b(__filename|__dirname|require\.(addon|asset|resolve|main|cache)|import\.meta)\b/
const CODE = /\.[cm]?[jt]s$/
// A list longer than this is quicker read by itself than as code.
const LONG = 50_000

const APP = '/app.mjs'
const COMMON = '/common.cjs'
const COMMON_SPECIFIER = 'ekho:common'

module.exports = async function join(bundle) {
  const graph = new Graph(bundle)

  const app = await graph.build(new Side(graph, APP, 'esm'), bundle.main)
  const common = await graph.build(new Side(graph, COMMON, 'cjs'), COMMON)

  // One copy each, or an app would have two of what should be shared.
  const twice = [...app.joined].filter((key) => common.joined.has(key) && !key.endsWith('.json'))
  if (twice.length > 0) throw new Error('joined twice: ' + twice.join(', '))

  const joined = new Bundle()
  joined.imports = bundle.imports
  joined.write(APP, app.code, { main: true, imports: app.imports })
  joined.write(COMMON, common.code, { imports: common.imports })
  for (const key of graph.reached([app.imports, common.imports])) {
    joined.write(key, bundle.read(key), {
      mode: bundle.mode(key),
      asset: bundle.assets.includes(key),
      imports: bundle.resolutions[key]
    })
  }
  joined.addons = bundle.addons
  joined.id = id(joined).toString('hex')
  return joined
}

// The packed files, what each one's imports resolved to, and which stay files.
class Graph {
  constructor(bundle) {
    this.bundle = bundle
    // CommonJS files a module imports, which common.cjs hands over by name.
    this.shared = new Set()
    this.kept = new Set()
    this._types = new Map()

    const placed = [...bundle.keys()].filter((key) => CODE.test(key) && PLACED.test(this.text(key)))
    this.kept = new Set(this.reached(placed))
  }

  text(key) {
    return this.bundle.read(key).toString()
  }

  // Whether it stays a file of its own.
  stays(key) {
    if (this.kept.has(key)) return !key.endsWith('.json') || this._long(key)
    return key.endsWith('.json') ? this._long(key) : !CODE.test(key)
  }

  _long(key) {
    return this.bundle.read(key).byteLength > LONG
  }

  isModule(key) {
    if (/\.m[jt]s$/.test(key)) return true
    if (/\.c[jt]s$/.test(key)) return false
    const manifest = this.bundle.resolutions[key]['#package']
    if (manifest === undefined) return false
    if (!this._types.has(manifest)) {
      this._types.set(manifest, JSON.parse(this.text(manifest)).type === 'module')
    }
    return this._types.get(manifest)
  }

  // What `importer` means by `specifier`: a file's key, or how Bare finds an
  // addon or what this platform doesn't have.
  resolve(importer, specifier, condition) {
    const found = this.bundle.resolutions[importer][specifier]
    if (found === undefined) {
      throw new Error("can't tell what " + importer + ' means by ' + specifier)
    }
    if (typeof found === 'string') return found
    // How it's packed for one platform leaves only the way it's loaded.
    const target = found[condition] ?? found.default
    if (typeof target !== 'string') {
      throw new Error("can't tell what " + importer + ' means by ' + specifier)
    }
    return target
  }

  // Every file reached from these: keys, or tables of imports.
  reached(from) {
    const seen = new Set()
    const next = [...from]
    while (next.length > 0) {
      const at = next.pop()
      if (at === null || at === undefined) continue
      if (typeof at === 'object') {
        next.push(...Object.values(at))
      } else if (this.bundle.exists(at) && !seen.has(at)) {
        seen.add(at)
        next.push(this.bundle.resolutions[at])
      }
    }
    return [...seen]
  }

  // Bare gives a module that imports CommonJS its `default` where it has one;
  // everything else as it is.
  common() {
    const cases = [...this.shared].map((key) => {
      const name = JSON.stringify(key)
      return 'case ' + name + ': return shared(require(' + name + '))'
    })
    return `
      module.exports = (key) => {
        switch (key) {
          ${cases.join('\n')}
        }
      }
      function shared(exports) {
        if (typeof exports !== 'object' || exports === null || !('default' in exports)) return exports
        const named = Object.defineProperty({}, '__esModule', { value: true })
        for (const name of Object.keys(exports)) {
          Object.defineProperty(named, name, { enumerable: true, get: () => exports[name] })
        }
        return named
      }`
  }

  async build(side, entry) {
    const { outputFiles } = await esbuild.build({
      entryPoints: [entry],
      outfile: side.name.slice(1),
      bundle: true,
      write: false,
      format: side.format,
      platform: 'neutral',
      target: 'esnext',
      charset: 'utf8',
      keepNames: true,
      legalComments: 'none',
      logLevel: 'warning',
      tsconfigRaw: { compilerOptions: { verbatimModuleSyntax: true } },
      banner:
        side.format === 'esm' ? { js: 'import __common from "' + COMMON_SPECIFIER + '"' } : {},
      plugins: [side.plugin()]
    })
    return {
      code: Buffer.from(outputFiles[0].contents),
      joined: side.joined,
      imports: side.imports
    }
  }
}

// One of the two files: what's joined into it, and what it still loads.
class Side {
  constructor(graph, name, format) {
    this.graph = graph
    this.name = name
    this.format = format
    this.joined = new Set()
    this.imports = { '#package': '/package.json' }
    if (format === 'esm') this.imports[COMMON_SPECIFIER] = COMMON
  }

  plugin() {
    return {
      name: 'join',
      setup: (build) => {
        build.onResolve({ filter: /.*/ }, (args) => this._resolve(args))
        build.onLoad({ filter: /.*/, namespace: 'packed' }, (args) => this._load(args.path))
        build.onLoad({ filter: /.*/, namespace: 'common' }, (args) => ({
          contents: 'module.exports = __common(' + JSON.stringify(args.path) + ')',
          loader: 'js'
        }))
      }
    }
  }

  _resolve({ kind, path, importer }) {
    if (kind === 'entry-point') return { path, namespace: 'packed' }
    if (path === COMMON_SPECIFIER) return { path, external: true }

    const { graph } = this
    const required = kind === 'require-call'
    // common.cjs asks for files by key.
    const target =
      importer === COMMON ? path : graph.resolve(importer, path, required ? 'require' : 'import')

    if (!graph.bundle.exists(target)) return this._outside(path, target)
    if (this.format === 'esm' && CODE.test(target) && !graph.isModule(target)) {
      graph.shared.add(target)
      return { path: target, namespace: 'common' }
    }
    if (graph.stays(target)) return this._outside(target, target)
    return { path: target, namespace: 'packed' }
  }

  _outside(path, target) {
    this.imports[path] = target
    return { path, external: true }
  }

  _load(key) {
    if (key === COMMON) return { contents: this.graph.common(), loader: 'js' }
    this.joined.add(key)
    const loader = /ts$/.test(key) ? 'ts' : key.endsWith('.json') ? 'json' : 'js'
    return { contents: this.graph.text(key), loader }
  }
}
