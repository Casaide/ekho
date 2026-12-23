// Signal reports: how well someone was heard, sent in reply to a "do you hear
// me?". MeshCore apps and test bots write them, and a bridge brings them here
// as text full of numbers. Shown as one quiet line, the rest on a tap.
//
// Read only when every word of a line is part of a report, so nothing anyone
// said is ever left out: with one word more, it stays as it was written.

export interface Report {
  // Who was heard, as the report names them, or null where it doesn't.
  who: string | null
  // How many radios passed it on, 0 for none, or null where it doesn't say.
  hops: number | null
  // How strong and how clear it was, from the last radio it came through:
  // the only one the reporter's own radio hears.
  rssi: number | null
  snr: number | null
}

// As a MeshCore app writes it: "@[Ana], ack: SNR -1.0 dB, RSSI -113 dBm, 2
// hops via F878, CD36". A name only in its brackets (lib/mentions.ts): bare, it
// can't be told from words someone typed.
const APP = /^(?:@\[([^\]]{1,40})\],? |, ?)?ack: (.+)$/i
// As test bots do: "ack @[Ana] | 01,5f (2 hops) | SNR: 15 dB | RSSI: -120 dBm
// | Received at: 21:25:45", or "@[Ana] | 2 hops | snr 6.5 | heard 2x".
const BOT = /^(?:ack )?@\[([^\]]{1,40})\] \| (.+)$/i

// The radios it came through, in capitals, which a bridge may cut short.
const VIA = / via(?: ?| (?:[0-9A-F]{2}){1,3}(?:, (?:[0-9A-F]{2}){1,3})*(?:, ?[0-9A-F]{0,5})?)$/

const RSSI = /^RSSI:? ?(-\d{1,3}) ?dBm$/i
const SNR = /^SNR:? ?(-?\d{1,2}(?:\.\d{1,2})?)(?: ?dB)?$/i
const HOPS = /^(?:(\d{1,2}) hops?|[0-9a-f,]+ \((\d{1,2}) hops?\)|direct)$/i
// Says nothing of the signal, and nothing anyone typed.
const REST = /^(?:received at: [\d:]+|heard \d+x)$/i

export function parseReport(text: string): Report | null {
  const line = text.trim()
  const app = APP.exec(line)
  const said = app ?? BOT.exec(line)
  if (said === null) return null
  const parts = app !== null ? said[2].replace(VIA, '').split(', ') : said[2].split(' | ')

  const report: Report = { who: said[1] ?? null, hops: null, rssi: null, snr: null }
  for (const part of parts) {
    const rssi = RSSI.exec(part)
    const snr = SNR.exec(part)
    const hops = HOPS.exec(part)
    if (rssi !== null && report.rssi === null) report.rssi = Number(rssi[1])
    else if (snr !== null && report.snr === null) report.snr = Number(snr[1])
    else if (hops !== null && report.hops === null) report.hops = Number(hops[1] ?? hops[2] ?? 0)
    else if (!REST.test(part)) return null
  }
  // Without a signal it's short already.
  return report.rssi === null && report.snr === null ? null : report
}

// In one line: "heard Ana · 10 hops · -113 dBm".
export function reportLine({ who, hops, rssi, snr }: Report): string {
  const said = [who === null ? 'signal report' : 'heard ' + who]
  if (hops !== null) said.push(hops === 0 ? 'directly' : hops + (hops === 1 ? ' hop' : ' hops'))
  said.push(rssi !== null ? rssi + ' dBm' : 'SNR ' + snr + ' dB')
  return said.join(' · ')
}

// Its numbers, for the details.
export function reportSignal({ hops, rssi, snr }: Report): string {
  const said = []
  if (rssi !== null) said.push(rssi + ' dBm')
  if (snr !== null) said.push('SNR ' + snr + ' dB')
  const from = hops === 0 ? '' : ', from the last radio it came through'
  return said.join(', ') + from
}

// A message in its short form if it's a report, or as it is.
export function withoutReport(text: string): string {
  const report = parseReport(text)
  return report === null ? text : reportLine(report)
}
