import cenc from 'compact-encoding'

// The messages between Master Control and whoever controls its fleet, as
// github.com/subsystemio/runtime writes them (lib/protocol.js): the channel
// `mcp/fleet`, each message by the order it's added in, so never reorder these.

export interface Fields {
  [name: string]: any
}

function fields(types: Record<string, any>) {
  const all = Object.entries(types)
  return {
    preencode(state: any, m: Fields) {
      for (const [name, type] of all) type.preencode(state, m[name])
    },
    encode(state: any, m: Fields) {
      for (const [name, type] of all) type.encode(state, m[name])
    },
    decode(state: any): Fields {
      const m: Fields = {}
      for (const [name, type] of all) m[name] = type.decode(state)
      return m
    }
  }
}

const { buffer, string, bool, uint, fixed32: key } = cenc

export const PROTOCOL = 'mcp/fleet'

// Beside it, on a Master Control that keeps what happened and who did it: each
// message a JSON object. An older one refuses the channel, and says events on
// the other instead.
//
//   follow { epoch, since }     what we last had, or "" and 0
//   followed { epoch, last }    another epoch is another record, read anew
//   happened { seq, key, kind: event | run, name, payload, ts, by, during }
//                              by: who ran it; during: what was running as an
//                              event came, and by whom
export const RECORD = 'mcp/messages'

export const messages: [string, ReturnType<typeof fields>][] = [
  ['attestation', fields({ proof: buffer })],
  ['hello', fields({ role: string })],
  [
    'subsystem',
    fields({
      key,
      adopted: bool,
      online: bool,
      appId: string,
      appVersion: string,
      caps: string
    })
  ],
  ['state', fields({ key, state: string, ts: uint })],
  ['event', fields({ key, name: string, payload: string, ts: uint })],
  ['invoke', fields({ id: uint, key, name: string, args: string })],
  ['result', fields({ id: uint, ok: bool, result: string })]
]
