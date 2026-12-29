// Radio packets posted as text: someone's gateway or script writes down each
// one it hears and says it in a public chat, as
// "Echo !7b53a9d3>!ffffffff p67: 0dcf02f46a". Who sent it, to whom, which kind,
// then its bytes: nothing in it for anyone reading.
//
// Read only when the whole line is that, so nothing anyone typed is ever taken
// for one: with a word about it, it's someone talking.
const PACKET =
  /^(?:Echo:? )?![0-9a-f]{8} ?(?:>|->|→) ?![0-9a-f]{8} p(?:ort)?\d{1,3}: ?[0-9a-f]*(?:…|\.\.\.)?$/i

// Whether every line of a message is one: several come as one when they're
// pasted.
export function isPacketText(text: string): boolean {
  // By plain newlines: a pattern that takes the spaces round them too reads a
  // long run of spaces over and over, and anyone can post one.
  return text
    .trim()
    .split('\n')
    .every((line) => PACKET.test(line.trim()))
}
