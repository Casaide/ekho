// Release notes from pull requests, run by CI on Node.
//
//   node scripts/release-notes.ts check
//     Fails unless PR_BODY has a "What's new" section fit for testers.
//
//   node scripts/release-notes.ts release <prs.json> <notes.md> <play.txt>
//     prs.json is [{ number, body }] for each pull request the release ships.
//     Writes GitHub's notes and Play's "what's new". Fails if none of them
//     has the section, so a release never goes out saying nothing.

import fs from 'node:fs'
import { whatsNew, problems, releaseNotes, playNotes } from './notes.ts'

const [command, ...args] = process.argv.slice(2)

if (command === 'check') {
  const found = problems(whatsNew(process.env.PR_BODY || ''))
  for (const problem of found) console.error(problem)
  if (found.length > 0) process.exit(1)
  console.log("What's new: fine.")
} else if (command === 'release') {
  const [prs, notes, play] = args
  const sections = []
  let missing = 0

  for (const pr of JSON.parse(fs.readFileSync(prs, 'utf8'))) {
    const section = whatsNew(pr.body)
    if (section === '') {
      console.error(`#${pr.number} has no "What's new" section.`)
      missing++
    }
    sections.push(section)
  }

  if (sections.length === 0 || missing === sections.length) {
    console.error('Nothing to tell testers: add a "What\'s new" section to the PR and run again.')
    process.exit(1)
  }

  fs.writeFileSync(notes, releaseNotes(sections) + '\n')
  fs.writeFileSync(play, playNotes(sections) + '\n')
  console.log(fs.readFileSync(notes, 'utf8'))
  console.log('Play:\n' + fs.readFileSync(play, 'utf8'))
} else {
  console.error('Usage: release-notes.ts check | release <prs.json> <notes.md> <play.txt>')
  process.exit(2)
}
