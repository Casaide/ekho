interface State {
  distributor: string | null
  endpoint: string | null
  p256dh?: string
  auth?: string
  status: string
  reason: string | null
}

declare function parse(json: string): State

export = parse
