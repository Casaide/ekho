import type Ui from './index.ts'
import {
  colors,
  view,
  text,
  scroll,
  clear,
  detach,
  label,
  back,
  button,
  chip,
  primary
} from './kit.ts'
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
    const { linking } = this.ui
    const content = this._body.content
    this._back.style = { ...this._back.style, display: this.ui.compact ? 'flex' : 'none' }

    // Built once and kept: out before the rest is cleared away.
    detach(this.ui.linkCard.root)
    clear(content)

    this.ui.linkCard.render()
    content.appendChild(this.ui.linkCard.root)

    if (linking.role === 'linked') return

    content.appendChild(label('always-on device'))
    content.appendChild(
      text(
        style.say(
          linking.keeper === null
            ? 'none yet: a computer that stays on, such as a pi, keeps irc while this phone sleeps, so no message is missed.'
            : 'always-on ' +
                linking.keeper +
                ': keeps irc while this phone sleeps, so no message is missed. whoever runs it can read your irc, direct messages there too. no other chat goes to it.',
          [linking.keeper ?? '']
        ),
        {
          color: linking.keeper === null ? colors.muted : colors.soft,
          fontSize: 12,
          lineHeight: 18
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
    if (linking.keeper !== null && this.ui.waking !== null) this._notifications(linking.keeper)
  }

  // Woken when ekho is closed: through a push app, which the always-on
  // device sends to.
  _notifications(keeper: string): void {
    const content = this._body.content
    const waking = this.ui.waking!
    const actions = this.ui.actions
    const say = (value: string, color = colors.soft) =>
      content.appendChild(
        text(style.say(value, [app, keeper]), { color, fontSize: 12, lineHeight: 18 })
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
        say(
          'get notified even when ekho is closed: install a push app, such as ntfy or sunup, open it once, then come back.',
          colors.muted
        )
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
            ' to answer… if it doesn’t, use another push app' +
            (others.length === 0
              ? ', such as ntfy: install it, open it once, then come back.'
              : '.'),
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
          'waiting for ' +
            keeper +
            ' to confirm… if it doesn’t, check that it’s on and online, and has the newest ekho.',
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
            '’s server address starts with http, and ekho needs https. change the server in ' +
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
        say(
          'off: messages wait until you open ekho. turn on to get them even when it’s closed, through a push app such as ntfy.',
          colors.muted
        )
        row([button('turn on', () => actions.pushOn(), primary())])
        break
      case 'broken':
        say(
          'couldn’t set up notifications for when ekho is closed. messages still come while it’s open. try again, or turn it off for now.',
          colors.failed
        )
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
    return (
      app + ' isn’t ready: open it, check that unifiedpush is on in its settings, then try again.'
    )
  }
  if (reason === 'NETWORK') {
    return app + ' couldn’t get online. check your connection, then try again.'
  }
  return app + ' couldn’t set this up. try again, or use another push app.'
}

// The push apps that work with ekho, on UnifiedPush's own page.
export const PUSH_APPS = 'https://unifiedpush.org/users/distributors/'
