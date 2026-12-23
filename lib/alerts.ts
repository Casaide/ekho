import type { Alert } from 'anypath'
import names from './emoji.ts'

// An ntfy alert as it's shown (anypath's `Alert`). Anyone who can post to a
// topic wrote it, so nothing in it is opened or fetched for being there.

// Emoji by the names ntfy's tags use, made when first asked for.
let emoji: Map<string, string> | null = null

function known(): Map<string, string> {
  if (emoji !== null) return emoji
  emoji = new Map()
  for (const line of names.trim().split('\n')) {
    const [sign, ...called] = line.split(' ')
    for (const name of called) emoji.set(name, sign)
  }
  return emoji
}

// The emoji before its title, as ntfy's own apps show them: '' for none.
export function signs(alert: Alert): string {
  const found = (alert.tags ?? []).map((tag) => known().get(tag))
  return found.filter((sign) => sign !== undefined).join(' ')
}

// Its tags that are words.
export function words(alert: Alert): string[] {
  return (alert.tags ?? []).filter((tag) => !known().has(tag))
}

// Its title with its emoji, or null when it has only words.
export function heading(alert: Alert): string | null {
  if (alert.title === undefined) return null
  return [signs(alert), alert.title].filter((part) => part !== '').join(' ')
}

// Its words, with its emoji when there's no title to carry them.
export function saying(alert: Alert): string {
  if (alert.title !== undefined) return alert.body
  return [signs(alert), alert.body].filter((part) => part !== '').join(' ')
}

export type Level = 'urgent' | 'high' | 'usual' | 'low'

export function level(alert: Alert | undefined): Level {
  const priority = alert?.priority ?? 3
  if (priority === 5) return 'urgent'
  if (priority === 4) return 'high'
  return priority < 3 ? 'low' : 'usual'
}

// Whether an address is one a browser opens: a sender can name any other app.
// None has spaces or characters that don't show: they'd hide where it goes.
export function opens(url: string): boolean {
  return /^https?:\/\/[^\s\p{C}]+$/iu.test(url)
}

// Its picture's address, if it's a file kept on the topic's own server, which
// we're connected to anyway: fetching one from anywhere else would tell a
// stranger's site where we are. Only a name under `/file/`, as ntfy keeps them:
// getting other addresses there does things, such as posting to a topic, and
// some servers read `..%2f` as a way to those.
export function pictureOf(topic: string, alert: Alert | undefined): string | null {
  const file = alert?.file
  if (file === undefined || !(file.type ?? '').startsWith('image/') || !opens(file.url)) return null
  let url: URL
  try {
    url = new URL(file.url)
  } catch {
    return null
  }
  const own = new URL(topic)
  if (url.protocol !== own.protocol || url.host !== own.host) return null
  return /^\/file\/[\w-]+(\.\w+)?$/.test(url.pathname + url.search) ? file.url : null
}
