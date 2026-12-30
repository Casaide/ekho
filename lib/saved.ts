import { opens } from './backup.ts'

// The saved state's top-level parts, checked for their shape before anything
// reads them: a part of the wrong shape (a damaged or hand-edited file, or a
// bug in an older version) is dropped and named, so the feature it belongs
// to starts empty instead of the whole app failing. What each part holds
// inside is its feature's to load (and Starts catches it if it can't).

type Check = (value: any) => boolean

const object: Check = (v) => typeof v === 'object' && !Array.isArray(v)
const array: Check = (v) => Array.isArray(v)
const filled: Check = (v) => v !== null && object(v)
const string: Check = (v) => typeof v === 'string'
// What a machine was told (lib/machines.ts).
const told: Check = (t) =>
  t !== null &&
  object(t) &&
  string(t.address) &&
  Number.isInteger(t.at) &&
  boolean(t.heard) &&
  (t.knows === undefined || boolean(t.knows))
const boolean: Check = (v) => typeof v === 'boolean'
const flags: Check = (v) =>
  object(v) && Object.values(v).every((f) => f === undefined || typeof f === 'boolean')
// Seconds, or not known yet.
const time: Check = (v) => v === null || Number.isInteger(v)
// Message ids, each with when it was sent.
const seen: Check = (v) =>
  array(v) &&
  (v as unknown[]).every(
    (e) => Array.isArray(e) && e.length === 2 && string(e[0]) && Number.isInteger(e[1])
  )

const strings: Check = (v) => array(v) && (v as unknown[]).every(string)

const parts: Record<string, Check> = {
  setup: object,
  irc: object,
  channels: array,
  wanted: flags,
  onboarded: boolean,
  open: string,
  askedNotifications: boolean,
  askedUnrestricted: boolean,
  translate: boolean,
  originals: boolean,
  voiceSpeed: (v) => typeof v === 'number',
  loadLinks: boolean,
  networkIcons: boolean,
  nameColors: boolean,
  words: boolean,
  offered: boolean,
  reads: (v) => object(v) && boolean(v.on) && Number.isSafeInteger(v.at),
  arrivals: (v) =>
    object(v) && boolean(v.on) && object(v.owed) && Object.values(v.owed).every(strings),
  where: object,
  // What the screen showed as on, and the phone's status on a linked device.
  shown: (v) => array(v) && (v as unknown[]).every(string),
  phone: (v) =>
    object(v) &&
    array(v.near) &&
    v.near.every(string) &&
    (v.status === null ||
      (object(v.status) &&
        boolean(v.status.radio) &&
        boolean(v.status.irc) &&
        Number.isInteger(v.status.heard) &&
        string(v.status.route) &&
        (v.status.live === undefined || (array(v.status.live) && v.status.live.every(string))))),
  // Who that phone saw, by node and by IRC channel.
  seen: (v) =>
    object(v) &&
    v.self !== null &&
    object(v.self) &&
    array(v.nodes) &&
    v.nodes.every((n: any) => n !== null && object(n) && string(n.id)) &&
    v.irc !== null &&
    object(v.irc) &&
    Object.values(v.irc).every((nicks: any) => array(nicks) && nicks.every(string)),
  theme: string,
  look: string,
  // What it looked like before it was moved to calm, until they've been told.
  before: (v) => object(v) && string(v.look) && string(v.theme),
  developer: boolean,
  cleared: object,
  writesIn: (v) => object(v) && Object.values(v).every((c) => c === undefined || string(c)),
  // Before v0.63.1, chats sent in Bulgarian: read into `writesIn`.
  inBulgarian: flags,
  pinned: (v) => array(v) && (v as unknown[]).every(string),
  messenger: (v) =>
    object(v) && array(v.contacts) && (v.threads === undefined || object(v.threads)),
  link: (v) => object(v) && (v.hub === undefined || v.hub === null || object(v.hub)),
  nostr: string,
  // Links whose previews the user cleared (lib/previews.ts), and what ekho took
  // on the disk when last counted (lib/storage.ts).
  uncarded: (v) => array(v) && v.every(string),
  storage: (v) =>
    object(v) &&
    ['total', 'free', 'photos', 'pictured', 'previews', 'files'].every((k) =>
      Number.isFinite(v[k])
    ) &&
    (v.linked === undefined || Number.isFinite(v.linked)) &&
    object(v.languages) &&
    Object.values(v.languages as object).every(Number.isFinite) &&
    object(v.chats) &&
    Object.values(v.chats).every(object),
  nostrSeen: (v) =>
    object(v) &&
    (v.since === null || Number.isInteger(v.since)) &&
    seen(v.seen) &&
    (v.letters === undefined || seen(v.letters)) &&
    (v.waiting === undefined ||
      (array(v.waiting) &&
        v.waiting.every(
          (w: any) =>
            array(w) && w.length === 4 && string(w[0]) && string(w[1]) && time(w[2]) && array(w[3])
        ))) &&
    (v.again === undefined ||
      (object(v.again) &&
        Object.values(v.again as object).every(
          (all: any) =>
            array(all) &&
            all.every(
              (l: any) => filled(l) && strings(l.keys) && time(l.until) && Number.isFinite(l.at)
            )
        ))),
  // Your public profile as last published (lib/public-profiles.ts).
  public: (v) =>
    object(v) &&
    (v.event === null ||
      (object(v.event) &&
        ['id', 'pubkey', 'content', 'sig'].every((name) => string(v.event[name])) &&
        Number.isInteger(v.event.created_at) &&
        array(v.event.tags))),
  // The last release told of, and what was put away (lib/updates.ts).
  updates: (v) =>
    object(v) &&
    /^\d+\.\d+\.\d+$/.test(v.ran) &&
    (v.updated === null || Number.isInteger(v.updated)) &&
    (v.event === null || object(v.event)) &&
    (v.dismissed === null ||
      (object(v.dismissed) && string(v.dismissed.version) && Number.isInteger(v.dismissed.at))),
  ntfySeen: (v) =>
    object(v) &&
    Object.values(v as Record<string, any>).every(
      (s) =>
        s !== null &&
        object(s) &&
        time(s.since) &&
        s.topics !== null &&
        object(s.topics) &&
        Object.values(s.topics).every(time) &&
        seen(s.seen)
    ),
  geo: string,
  ble: string,
  bitchat: string,
  // What was taken from Bitchat's mesh, and who signs with what.
  bitchatSeen: (v) =>
    object(v) &&
    [v.taken, v.told].every((list) => list === undefined || seen(list)) &&
    (v.signers === undefined ||
      (array(v.signers) &&
        v.signers.every((s: any) => array(s) && s.length === 2 && s.every(string)))),
  // How long private chats are kept (lib/trimmer.ts).
  trimmer: (v) =>
    object(v) && [null, 'month', 'all'].includes(v.kept) && time(v.at) && time(v.wait),
  // Backups saved to a folder by themselves (lib/backup-folder.ts).
  backups: (v) =>
    object(v) &&
    (v.on === null ||
      (object(v.on) &&
        filled(v.on.folder) &&
        string(v.on.folder.uri) &&
        string(v.on.folder.name) &&
        filled(v.on.lock) &&
        /^[0-9a-f]{32}$/.test(v.on.lock.salt) &&
        /^[0-9a-f]{64}$/.test(v.on.lock.public) &&
        opens(v.on.lock) &&
        (v.on.secrets === null ||
          (filled(v.on.secrets) &&
            string(v.on.secrets.public) &&
            /^([0-9a-f]{2})+$/.test(v.on.secrets.locked))))) &&
    array(v.files) &&
    v.files.every(
      (f: any) =>
        filled(f) &&
        string(f.ref) &&
        Number.isInteger(f.at) &&
        (f.secrets === null || string(f.secrets))
    ) &&
    array(v.writing) &&
    v.writing.every(string) &&
    time(v.saved) &&
    time(v.byHand) &&
    (v.failed === null ||
      (filled(v.failed) && string(v.failed.why) && Number.isInteger(v.failed.at))),
  radio: (v) =>
    object(v) && [v.ble, v.node, v.usb].every((s) => s === null || string(s)) && string(v.name),
  logs: object,
  direct: (v) => Number.isSafeInteger(v) && v >= 0,
  waking: object,
  fleets: (v) =>
    object(v) &&
    string(v.words) &&
    (v.places === undefined ||
      (v.places !== null &&
        object(v.places) &&
        Object.values<any>(v.places).every(
          (p) =>
            p !== null &&
            object(p) &&
            string(p.epoch) &&
            Number.isInteger(p.since) &&
            (p.missing === undefined ||
              (p.missing !== null &&
                object(p.missing) &&
                Object.values(p.missing).every(Number.isInteger)))
        ))),
  machines: (v) =>
    object(v) &&
    (v.app === null || string(v.app)) &&
    (v.vapid === null ||
      (object(v.vapid) && string(v.vapid.publicKey) && string(v.vapid.privateKey))) &&
    v.told !== null &&
    object(v.told) &&
    Object.values(v.told).every(told) &&
    (v.relays === undefined ||
      (v.relays !== null && object(v.relays) && Object.values(v.relays).every(told))) &&
    v.seen !== null &&
    object(v.seen) &&
    v.seen.ntfy !== null &&
    object(v.seen.ntfy) &&
    array(v.seen.seen) &&
    v.seen.seen.every(string),
  wakeups: (v) =>
    object(v) &&
    boolean(v.on) &&
    (v.vapid === null ||
      (object(v.vapid) && string(v.vapid.publicKey) && string(v.vapid.privateKey)))
}

// A check that throws found it out of shape too.
function fits(check: (v: any) => boolean, value: unknown): boolean {
  try {
    return check(value)
  } catch {
    return false
  }
}

export function clean(saved: unknown): { state: any; dropped: string[] } {
  if (saved === null || saved === undefined) return { state: null, dropped: [] }
  if (!object(saved)) return { state: null, dropped: ['everything'] }
  const state: Record<string, unknown> = {}
  const dropped: string[] = []
  for (const [name, value] of Object.entries(saved as Record<string, unknown>)) {
    const check = parts[name]
    if (value === null || value === undefined || check === undefined || fits(check, value)) {
      state[name] = value
    } else {
      dropped.push(name)
    }
  }
  const bulgarian = state.inBulgarian as Record<string, boolean> | null | undefined
  delete state.inBulgarian
  if (bulgarian && !state.writesIn) {
    const on = Object.keys(bulgarian).filter((id) => bulgarian[id])
    state.writesIn = Object.fromEntries(on.map((id) => [id, 'bg']))
  }
  return { state, dropped }
}
