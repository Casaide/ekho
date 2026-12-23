import tap from 'bare-tap'
import createTestnet from 'hyperdht/testnet'
import unreachable from '../lib/unreachable.ts'

const { test } = tap

async function net(t: any) {
  const testnet = await createTestnet(1)
  t.teardown(() => testnet.destroy())
  const dht: any = testnet.createNode()
  await dht.fullyBootstrapped()
  unreachable(dht)
  return { dht, here: dht.socket, port: testnet.nodes[0].address().port }
}

test('a stream that can go nowhere is destroyed, and says why', async (t) => {
  const { dht, here } = await net(t)
  const stream: any = dht.createRawStream()
  const failed = new Promise<Error>((resolve) => stream.on('error', resolve))
  const closed = new Promise((resolve) => stream.on('close', resolve))
  stream.connect(here, 2, 1234, 'nowhere')
  t.ok((await failed) instanceof Error)
  await closed
})

test('any other goes where it is sent, and stays there if it can not move', async (t) => {
  const { dht, here, port } = await net(t)
  const stream: any = dht.createRawStream()
  stream.on('error', () => {})
  stream.connect(here, 2, port, '127.0.0.1')
  t.equal(stream.remotePort, port)
  await t.rejects(stream.changeRemote(here, 2, port, 'nowhere'))
  t.equal(stream.remotePort, port)
  t.notOk(stream.destroying)
  const closed = new Promise((resolve) => stream.on('close', resolve))
  stream.destroy()
  await closed
})
