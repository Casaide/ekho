// A room for trying ekho's controls, all on this computer: a real Master
// Control with a fleet made up on the spot, two real subsystems (./puzzle.cjs and
// ./attic.cjs), and an admin at another console, on a DHT of their own. Nothing reaches the network.
//
//   bare room.cjs <master-control's full path, installed> <empty folder> [port] [public]
//
// With `public` it's on the public DHT instead, to reach it from another network.
// It prints the DHT's port and the key to add in ekho. The puzzle's own screen
// is on `port` (9080), and one above it is the admin's console:
//
//   POST /approve    whoever is waiting may run commands
//   POST /remove     and not any more
//   POST /run/NAME   the admin runs one of the puzzle's commands
//   POST /unplug     the puzzle goes off, or comes back
//   POST /fill       the attic's disk fills up
//   POST /turn/NAME  something in the attic stops, or starts: wifi, photos
const [, , folder, dir, given = '9080', where] = Bare.argv
const port = Number(given)
// Everything it needs is installed in Master Control's folder.
const from = (name) => require(folder + '/' + name)
const path = from('node_modules/bare-path')
const fs = from('node_modules/bare-fs')
const http = from('node_modules/bare-http1')
const createTestnet = from('node_modules/hyperdht/testnet.js')
const { UIHost, IPC, Link, identity, attest } = from('node_modules/@subsystemio/runtime')
const { MCP } = from('lib/mcp.js')
const { Client } = from('lib/client.js')

const at = (name) => {
  const made = path.join(path.resolve(dir), name)
  fs.mkdirSync(made, { recursive: true })
  return made
}

async function main() {
  const bootstrap = where === 'public' ? undefined : (await createTestnet(3)).bootstrap

  // As its owner would: the fleet's words approve this Master Control's key.
  const words = attest.generateMnemonic()
  const own = identity.loadOrCreateKeyPair(path.join(at('mcp'), '.identity'))
  fs.writeFileSync(path.join(at('mcp'), '.proof'), await attest.attest(words, own.publicKey))
  const mcp = new MCP({
    dir: at('mcp'),
    bootstrap,
    lockPort: 0,
    onLog: (line) => console.log('[mcp]', line)
  })
  await mcp.start()

  // The first there is the admin; ekho comes after, and waits to be let in.
  const admin = new Client({ dir: at('admin'), mcpKey: mcp.pubkey, bootstrap })
  await admin.start()

  const ui = new UIHost({ port, log() {} })
  const ipc = new IPC(ui)
  await require('./puzzle.cjs')(ipc)
  await ui.start()
  const fleet = await attest.identityKeyOf(words)
  const plug = () => {
    const link = new Link(ipc, {
      identityKey: fleet,
      storeDir: path.join(at('puzzle'), '.identity'),
      receiptFile: path.join(at('puzzle'), '.receipt'),
      bootstrap,
      log() {}
    })
    link.open()
    return link
  }
  let link = plug()
  const puzzle = link.identity()
  await until(() => admin.admin && admin.subsystems.has(puzzle))
  admin.adopt(puzzle)

  const loft = new IPC(new UIHost({ port: port + 2, log() {} }))
  const attic = await require('./attic.cjs')(loft)
  const second = new Link(loft, {
    identityKey: fleet,
    storeDir: path.join(at('attic'), '.identity'),
    receiptFile: path.join(at('attic'), '.receipt'),
    bootstrap,
    log() {}
  })
  second.open()
  await until(() => admin.subsystems.has(second.identity()))
  admin.adopt(second.identity())

  const others = () => [...admin.operators.values()].filter((o) => o.role !== 'admin')
  const does = {
    approve: () => others().forEach((o) => admin.setRole(o.key, 'user')),
    remove: () => others().forEach((o) => admin.setRole(o.key, 'pending')),
    unplug: async () => {
      if (link === null) return void (link = plug())
      const old = link
      link = null
      await old.close()
    },
    fill: () => attic.fill(),
    turn: (name) => attic.turn(name),
    run: (name) => admin.command(puzzle, name, {})
  }
  const server = http.createServer(async (req, res) => {
    const [, what, name] = req.url.split('/')
    if (req.method === 'POST' && Object.hasOwn(does, what)) await does[what](name)
    res.end('ok\n')
  })
  server.listen(port + 1, '127.0.0.1')

  if (bootstrap !== undefined) console.log('dht ' + bootstrap[0].port)
  console.log('key ' + mcp.pubkey)
  console.log('ready')
}

async function until(done) {
  while (!done()) await new Promise((resolve) => setTimeout(resolve, 50))
}

main().catch((err) => {
  console.error(err)
  Bare.exit(1)
})
