// Builds lib/emoji.ts, the emoji behind the names ntfy's tags use (GitHub's),
// from gemoji's list. Not run by the app or CI:
//
//   npm pack gemoji && tar xf gemoji-*.tgz && node scripts/emoji.cjs package/index.js

const fs = require('fs')
const path = require('path')

// Its list is a module; read as text, as it holds nothing but the list.
const source = fs.readFileSync(process.argv[2], 'utf8')
const list = source.slice(
  source.indexOf('export const gemoji = ') + 22,
  source.lastIndexOf(']') + 1
)
const gemoji = new Function('return ' + list.split('\nexport')[0])()

const lines = gemoji.map(({ emoji, names }) => emoji + ' ' + names.join(' '))
fs.writeFileSync(
  path.join(__dirname, '..', 'lib', 'emoji.ts'),
  `// Built by scripts/emoji.cjs from gemoji (https://github.com/wooorm/gemoji,
// MIT): an emoji to a line, then its names.
export default \`${lines.join('\n')}\n\`
`
)
