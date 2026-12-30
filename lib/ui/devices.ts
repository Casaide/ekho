import type Ui from './index.ts'
import { colors, view, text, scroll, label, back, button, chip, primary, redraw } from './kit.ts'
import type { Content } from './kit.ts'
import { titleBar } from './radio.ts'
import style from './style.ts'

// `~/settings/devices`: linking a laptop or another device to this phone,
// the always-on device that keeps IRC while the phone sleeps, and its
// waking this phone when ekho is closed.
export default class Devices {
  ui: Ui
  root: any

  _back: any
  _body: any

  constructor(ui: Ui) {
    this.ui = ui
    this._back = back(() => this.ui.back())
    this._body = scroll({ padding: 18, gap: 10 })
    this.root = view({ flex: 1 }, [titleBar(this._back, 'devices'), this._body])
  }

  render(): void {
    this._back.style = { ...this._back.style, display: this.ui.compact ? 'flex' : 'none' }

    redraw(this._body.content, [this.ui.linkCard.root], (content) => this._draw(content))
  }

  _draw(content: Content): void {
    const { linking } = this.ui
    this.ui.linkCard.render()
    content.appendChild(this.ui.linkCard.root)

    if (linking.role === 'linked') return

    content.appendChild(label('always-on device'))
    content.appendChild(
      text(
        style.say(
          linking.keeper === null
            ? "stays on irc while this phone sleeps, so you don't miss messages. use a computer that's always on, such as a pi."
            : 'always-on ' +
                linking.keeper +
                ': stays on irc while this phone sleeps. whoever runs it can read your irc, including direct messages there, and no other chats.',
          [linking.keeper ?? '']
        ),
        {
          color: linking.keeper === null ? colors.muted : colors.soft,
          fontSize: 14,
          lineHeight: 20
        }
      )
    )
    if (linking.keeper === null && linking.code === null) {
      content.appendChild(
        button(
          'link an always-on device ›',
          () => this.ui.actions.openLink(true),
          chip(colors.accent)
        )
      )
    }
    if (linking.keeper !== null && this.ui.waking !== null) {
      this._notifications(content, linking.keeper)
    }
  }

  // Woken when ekho is closed: through a push app, which the always-on
  // device sends to.
  _notifications(content: Content, keeper: string): void {
    const waking = this.ui.waking!
    const actions = this.ui.actions
    const say = (value: string, color = colors.soft) =>
      content.appendChild(
        text(style.say(value, [app, keeper]), { color, fontSize: 14, lineHeight: 20 })
      )
    const row = (items: any[]) =>
      content.appendChild(view({ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }, items))

    content.appendChild(label('notifications when ekho is closed'))
    const app = waking.apps.find((a) => a.id === waking.app)?.name ?? 'your push app'
    const others = waking.apps.filter((a) => a.id !== waking.app)
    const use = others.map((a) =>
      button('use ' + a.name, () => actions.usePushApp(a.id), {
        ...chip(colors.accent),
        names: [a.name]
      })
    )
    switch (waking.status) {
      case 'app':
        say('install a push app, such as ntfy or sunup, and open it once.', colors.muted)
        row([button('find a push app', () => actions.openUrl(PUSH_APPS), primary())])
        break
      case 'choose':
        say('which push app should wake ekho?', colors.muted)
        row(
          waking.apps.map((a) =>
            button(a.name, () => actions.usePushApp(a.id), { ...chip(colors.accent), exact: true })
          )
        )
        break
      case 'starting':
        say(
          'waiting for ' +
            app +
            ' to answer… if it doesn’t, try another push app' +
            (others.length === 0 ? ', such as ntfy.' : '.'),
          colors.muted
        )
        row([
          ...(others.length === 0
            ? [button('find a push app', () => actions.openUrl(PUSH_APPS), chip(colors.accent))]
            : use),
          button('turn off', () => actions.pushOff(), chip(colors.muted))
        ])
        break
      case 'telling':
        say(
          'waiting for ' + keeper + ' to confirm… check it’s online and up to date.',
          colors.muted
        )
        row([button('turn off', () => actions.pushOff(), chip(colors.muted))])
        break
      case 'on':
        say('on · ' + keeper + ' wakes this phone through ' + app + ' when a message comes.')
        row([button('turn off', () => actions.pushOff(), chip(colors.muted))])
        break
      case 'refused':
        say(refusal(app, waking.reason ?? null), colors.failed)
        row([
          button('try again', () => actions.usePushApp(waking.app!), chip(colors.accent)),
          ...use,
          button('turn off', () => actions.pushOff(), chip(colors.muted))
        ])
        break
      case 'insecure':
        say(
          app +
            '’s server uses http, and ekho needs https. change it in ' +
            app +
            ', then try again.',
          colors.failed
        )
        row([
          button('try again', () => actions.usePushApp(waking.app!), chip(colors.accent)),
          button('turn off', () => actions.pushOff(), chip(colors.muted))
        ])
        break
      case 'stopped':
        say(
          'stopped: ' + app + ' or ' + keeper + ' can’t reach this phone. tap to set it up again.',
          colors.failed
        )
        row(
          waking.apps.length === 0
            ? [button('find a push app', () => actions.openUrl(PUSH_APPS), primary())]
            : waking.apps.map((a) =>
                button(a.name, () => actions.usePushApp(a.id), {
                  ...chip(colors.accent),
                  exact: true
                })
              )
        )
        break
      case 'off':
        say('get messages while ekho is closed, through a push app such as ntfy.', colors.muted)
        row([button('turn on', () => actions.pushOn(), primary())])
        break
      case 'broken':
        say('couldn’t set up notifications. messages still come while ekho is open.', colors.failed)
        row([
          button('try again', () => actions.pushOn(), chip(colors.accent)),
          button('turn off', () => actions.pushOff(), chip(colors.muted))
        ])
        break
      default:
        break
    }
  }
}

// Why the push app said no, and what to do: its reasons are UnifiedPush's.
export function refusal(app: string, reason: string | null): string {
  if (reason === 'ACTION_REQUIRED') {
    return app + ' isn’t ready. check unifiedpush is on in its settings, then try again.'
  }
  if (reason === 'NETWORK') {
    return app + ' is offline. check your connection, then try again.'
  }
  return app + ' couldn’t set this up. try again, or use another push app.'
}

// The push apps that work with ekho, on UnifiedPush's own page.
export const PUSH_APPS = 'https://unifiedpush.org/users/distributors/'
