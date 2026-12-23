import tap from 'bare-tap'
import { parseReport, reportLine, reportSignal, withoutReport } from '../lib/signal-report.ts'
import { brief } from '../lib/brief.ts'

const { test } = tap

test("a MeshCore app's signal report, as a bridge writes it, in one line", (t) => {
  const text = '@Ana, ack: SNR -1.0 dB, RSSI -113 dBm, 10 hops via AA01, BB02, CC03'
  const report = parseReport(text)!
  t.deepStrictEqual(report, { who: 'Ana', hops: 10, rssi: -113, snr: -1 })
  t.equal(reportLine(report), 'heard Ana · 10 hops · -113 dBm')
  t.equal(reportSignal(report), '-113 dBm, SNR -1 dB, from the last radio it came through')
  t.equal(brief(text), 'heard Ana · 10 hops · -113 dBm', 'in lists and notifications too')
})

test('its other forms: names with spaces or emoji, brackets, nobody named, heard directly', (t) => {
  const says = (text: string, line: string) => t.equal(withoutReport(text), line)
  says('@[Ana Hill 📟] ack: SNR 4.5 dB, RSSI -90 dBm, 1 hop', 'heard Ana Hill 📟 · 1 hop · -90 dBm')
  says(
    '@Ana Hill|mc, ack: SNR 12.0 dB, RSSI -4 dBm, 0 hops',
    'heard Ana Hill|mc · directly · -4 dBm'
  )
  says(', ack: SNR 9.0 dB, 7 hops', 'signal report · 7 hops · SNR 9 dB')
  says('ack: RSSI -80 dBm', 'signal report · -80 dBm')
  t.equal(reportSignal(parseReport('ack: SNR 5.0 dB, 0 hops')!), 'SNR 5 dB')
})

test("a list of radios cut short on its way doesn't matter", (t) => {
  for (const cut of [' via AA01, BB02, C', ' via AA01, BB02,', ' via AA01, ', ' via']) {
    const report = parseReport('@Ana, ack: SNR 2.0 dB, RSSI -99 dBm, 3 hops' + cut)
    t.equal(report?.hops, 3, cut)
  }
})

test("test bots' reports", (t) => {
  t.deepStrictEqual(
    parseReport(
      'ack @[Ana] | 01,5f (2 hops) | SNR: 15 dB | RSSI: -120 dBm | Received at: 21:25:45'
    ),
    { who: 'Ana', hops: 2, rssi: -120, snr: 15 }
  )
  t.deepStrictEqual(parseReport('@[Ana] | 2 hops | snr 6.5 | heard 2x'), {
    who: 'Ana',
    hops: 2,
    rssi: null,
    snr: 6.5
  })
  t.equal(parseReport('ack @Ana | direct | SNR: 9 dB | RSSI: -40 dBm')?.hops, 0)
})

test('anything someone said besides leaves the message as it is', (t) => {
  for (const text of [
    '@Ana Ack',
    '@Ana, ack: 3 hops',
    '@Ana: yes',
    'ack: see you at six',
    '@Ana, ack: SNR 2.0 dB, RSSI -99 dBm, 3 hops, nice antenna!',
    '@Ana, ack: SNR 2.0 dB, RSSI -99 dBm, 3 hops via the hill',
    '@Ana hello, ack: SNR 2.0 dB, RSSI -99 dBm\nand good night',
    'ack @[Ana] | 01,5f (2 hops) | SNR: 15 dB | thanks | RSSI: -120 dBm',
    '@Ana, ack: SNR 2.0 dB, SNR 3.0 dB',
    'heard you at -109 dBm, SNR 4 dB, 3 hops',
    '👍'
  ]) {
    t.equal(parseReport(text), null, text)
    t.equal(withoutReport(text), text)
  }
})
