// Networks named at the start of a line, it seems for a bridge and not for
// whoever reads it: `!mc!mt! good day`. The names are the endings a bridge gives a
// nick (lib/networks.ts). What it does with them isn't known, so none is shown
// as where a line went or came from.
//
// Only two or more, or one closed with a `!`: `!mt status` may be asked of a
// bot. And only before other words: alone, they're all that was said.
const TAG = '!(?:mc|mt|bc|ns)(?![\\p{L}\\p{N}_])'
// All of them, never one given back to be read as a word: what a group in a
// lookahead took is settled.
const TAGS = new RegExp(
  '^\\s*(?:(?=(' + TAG + '(?:\\s*' + TAG + ')+))\\1(?:!\\s*|\\s+)|' + TAG + '!\\s+)(?=[^\\s!])',
  'iu'
)

export function withoutTags(text: string): string {
  return text.replace(TAGS, '')
}
