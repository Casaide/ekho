interface State {
  distributor: string | null
  endpoint: string | null
  p256dh?: string
  auth?: string
  status: string
  reason: string | null
}

interface Senders {
  p256dh: string | null
  auth: string | null
  senders: Record<
    string,
    { distributor: string; endpoint: string | null; status: string; reason: string | null }
  >
}

declare function parse(json: string): State

declare namespace parse {
  function senders(json: string): Senders
}

export = parse
