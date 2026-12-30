// Holepunch modules without types of their own, as ekho uses them.
declare module 'corestore'
declare module 'hyperswarm'
declare module 'protomux'
declare module 'ble-swarm'
declare module 'blind-pairing'
declare module 'hypercore-crypto'
declare module 'hyperdht/testnet'
declare module 'hyperdht/lib/constants.js'
declare module 'hyperdht/lib/noise-wrap.js'
declare module 'keet-identity-key'
declare module 'bare-fetch'
declare module 'bare-jpeg'
declare module 'sodium-universal'
declare module 'tt-native'

// Files imported whole, as bytes (`with { type: 'binary' }`).
declare module '*.txt' {
  const data: Uint8Array
  export default data
}

declare module '*.bin' {
  const data: Uint8Array
  export default data
}
