import type { Contact, RadioChannel } from './types.ts'

// The conversation each of the radio's channels has: ids only, so a channel
// finds its conversation again whatever slot it's in.

// The mesh channel's id when no IRC channel is paired with it: the radio's
// first channel.
export const MESH = 'mesh'
const RADIO = 'radio:'
const PRIVATE = 'radio:private:'

// A channel's own conversation, with no IRC channel in it. One with a key
// of its own never shares an id with a public one of the same name, nor do
// two alike on one radio.
export function roomId(channel: RadioChannel, all: RadioChannel[]): string {
  const base = (c: RadioChannel) =>
    (c.private === false ? RADIO : PRIVATE) + (c.name ? c.name.toLowerCase() : c.index)
  const id = base(channel)
  const first = all.find((c) => c.role !== 0 && base(c) === id)
  return first === undefined || first.index === channel.index ? id : id + ':' + channel.index
}

export function roomName(channel: RadioChannel): string {
  return channel.name || (channel.index === 0 ? 'primary' : 'channel ' + channel.index)
}

// A conversation that's only ever on the radio.
export function isRadioRoom(contact: Contact): boolean {
  return contact.channel && (contact.id === MESH || contact.id.startsWith(RADIO))
}

// One whose channel has its own key.
export function isPrivateRoom(contact: Contact): boolean {
  return contact.channel && contact.id.startsWith(PRIVATE)
}

// One that's sure to be: a slot with no name also gets such an id when its
// key isn't known, so its id says nothing.
export function saysPrivate(contact: Contact): boolean {
  return isPrivateRoom(contact) && !/^\d+$/.test(contact.id.slice(PRIVATE.length))
}
