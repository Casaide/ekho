// The Play listing's pictures (store/play/listing/): each shot from
// store/play/ in a frame, under a few words. Needs playwright, and the
// JetBrains Mono font. Run by scripts/screens-linux.sh.
const fs = require('fs')
const path = require('path')
const { chromium } = require('playwright')

const play = path.join(__dirname, '../../store/play')

const words = {
  '1-chats': ['Everyone in one list,', 'whichever way they reach you'],
  '2-thread': ['One conversation, and it says', 'when it’s private'],
  '3-settings': ['Radio, Bluetooth, Nostr, IRC:', 'use what you have'],
  '4-translate': ['Messages translated', 'on your phone'],
  '5-position': ['See where someone is,', 'even with no internet'],
  '6-channel': ['A private radio channel', 'for the people you choose']
}

async function main() {
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } })
  for (const [name, lines] of Object.entries(words)) {
    const shot = fs.readFileSync(path.join(play, name + '.png'), 'base64')
    await page.setContent(`<style>
      body { margin: 0; background: #0b0d0c; color: #dce6df; text-align: center }
      h1 { margin: 0; padding-top: 63px; font: 600 47px/62px 'JetBrains Mono' }
      img { display: block; margin: 63px auto 0; width: 804px; border: 3px solid #2b6049; border-radius: 40px }
    </style><h1>${lines.join('<br>')}</h1><img src="data:image/png;base64,${shot}">`)
    await page.screenshot({ path: path.join(play, 'listing', name + '.png') })
  }
  await browser.close()
}

main()
