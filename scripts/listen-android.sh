#!/bin/sh
# Timing only, never merged.
apk=$1
app=casa.cassidy.ekho
files=/data/data/$app/files
port=7777
relay=http://127.0.0.1:$port
told_id=708150742
node scripts/fake-relay.cjs $port > /tmp/fake-relay.log 2>&1 &
relay_pid=$!
trap 'kill $relay_pid 2> /dev/null || true' EXIT
adb root > /dev/null; sleep 5
adb install -r "$apk"
for p in BLUETOOTH_CONNECT BLUETOOTH_SCAN BLUETOOTH_ADVERTISE POST_NOTIFICATIONS; do adb shell pm grant $app android.permission.$p; done
adb shell dumpsys deviceidle whitelist +$app > /dev/null
adb shell wm size 1080x2340
adb shell wm density 440
adb shell settings put system show_touches 1
friend=$(curl -s $relay/friend)
python3 scripts/demo-state.py --no-places --busy --look=calm | python3 -c "
import json, sys
s = json.load(sys.stdin)
s['setup'].update({'irc': False, 'lora': False, 'nostr': True, 'relays': ['ws://10.0.2.2:$port'], 'ntfy': [], 'places': []})
m = s['messenger']
f = dict(next(c for c in m['contacts'] if not c['channel']))
f.update({'id': 'friend', 'name': 'Friend', 'alias': None, 'nodes': [], 'nicks': [], 'nostr': ['$friend'], 'ble': [], 'conversations': [], 'channel': False, 'places': [], 'placeNames': {}, 'saved': True})
m['contacts'].append(f)
n = 5000
def more(like, to, via=None):
    global n
    out = []
    base = like[0]['time'] - 400 * 240000
    for i in range(to):
        x = dict(like[i % len(like)]); n += 1
        x.update({'id': n, 'time': base + i * 240000})
        if via: x.update({'contact': 'friend', 'via': 'nostr', 'address': 'nostr:$friend', 'state': 'received' if x['state'] == 'received' else 'sent', 'key': None})
        out.append(x)
    return out
t = m['threads']
old = t['#hiking']
t['#hiking'] = more([x for x in old], 400) + old
t['friend'] = more(t['!a7c3e91f'], 400, True)
json.dump(s, sys.stdout)
" > /tmp/state.json
uid=$(adb shell stat -c %u "/data/data/$app" | tr -d '\r')
fresh() {
  adb shell am force-stop $app
  sleep 2
  adb shell rm -rf "$files"
  adb shell mkdir -p "$files"
  adb push /tmp/state.json "$files/state.json" > /dev/null
  adb shell chown -R "$uid:$uid" "$files"
  adb shell restorecon -R "$files" 2> /dev/null || true
}
launch() {
  adb shell am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER "$(adb shell cmd package resolve-activity --brief -c android.intent.category.LAUNCHER $app | tail -1 | tr -d '\r')"
}
shows() {
  adb shell rm -f /sdcard/ui.xml
  for _ in 1 2 3 4 5; do adb shell uiautomator dump /sdcard/ui.xml 2>&1 | grep -q 'dumped to' && break; done
  adb shell cat /sdcard/ui.xml | python3 -c '
import re, sys
for text, box in re.findall(r"text=\"([^\"]*)\"[^>]*bounds=\"([^\"]*)\"", sys.stdin.read()):
    if text.startswith(sys.argv[1]):
        a, b, c, d = map(int, re.findall(r"\d+", box))
        print((a + c) // 2, (b + d) // 2)
        break
' "$1"
}
told() { adb shell dumpsys notification --noredact | grep "pkg=$app" | grep -c "id=$told_id" || true; }
wrap() {
  for _ in $(seq 12); do
    curl -s -X POST "$relay/wrap?text=See%20you%20at%20seven" > /dev/null
    sleep 5
    [ "$(told)" -gt 0 ] && break
  done
}
# film <name> <x y> [seconds]
film() {
  name=$1; at=$2; secs=${3:-5}
  [ -n "$at" ] || { echo "nothing to tap for $name"; adb shell cat /sdcard/ui.xml | grep -o 'text="[^"]\+"' | head -30; return; }
  adb shell screenrecord --bit-rate 8000000 --size 540x1170 --time-limit $secs /sdcard/$name.mp4 &
  rec=$!
  sleep 2
  adb shell input tap $at
  wait $rec
  sleep 1
  adb pull /sdcard/$name.mp4 /tmp/$name.mp4 > /dev/null
  echo "-----BEGIN $name"
  base64 -w 200 /tmp/$name.mp4
  echo "-----END $name"
}
notice() {
  wrap
  echo "NOTE $1 told $(told) relay $(kill -0 $relay_pid && echo up)"
  tail -5 /tmp/fake-relay.log | sed 's/^/NOTE /'
  adb shell tail -5 $files/errors.log | grep -v BENCH | sed 's/^/NOTE /'
  sleep 8
  adb shell cmd statusbar expand-notifications
  sleep 3
  film "$1" "$(shows Friend)" "$2"
  adb shell cmd statusbar collapse
}
fresh
launch
for _ in $(seq 20); do
  sleep 8
  adb shell cat "$files/errors.log" 2> /dev/null | grep -q 'BENCH done' && break
done
adb shell cat "$files/errors.log" | tr -d '\r' | grep BENCH
film tap-room "$(shows '#hiking')"
adb shell input keyevent KEYCODE_BACK
sleep 2
film tap-again "$(shows '#hiking')"
adb shell input keyevent KEYCODE_BACK
sleep 2
# In the background, left on the chats list.
adb shell input keyevent KEYCODE_HOME
sleep 5
notice note-from-list 9
echo "ICON before: $(adb shell pidof $app)"
adb shell input keyevent KEYCODE_HOME
sleep 3
adb shell am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -f 0x10200000 "$(adb shell cmd package resolve-activity --brief -c android.intent.category.LAUNCHER $app | tail -1 | tr -d '\r')" | sed 's/^/ICON /'
sleep 6
echo "ICON after: $(adb shell pidof $app)"
adb shell dumpsys activity activities | grep -E "Hist +#.*$app" | sed 's/^/ICON /'
echo "ICON shows friend: $(shows Friend)"
adb shell input keyevent KEYCODE_BACK
sleep 2
adb shell input tap $(shows '#hiking')
sleep 4
adb shell input keyevent KEYCODE_HOME
sleep 5
notice note-from-chat 6
# Closed: its process ended, the listener's kept.
adb shell input keyevent KEYCODE_HOME
sleep 3
adb shell input keyevent KEYCODE_APP_SWITCH
sleep 3
adb shell input swipe 540 1170 540 200 250
sleep 4
adb shell input keyevent KEYCODE_HOME
sleep 10
echo "running: $(adb shell pidof $app) listener $(adb shell pidof $app:listen)"
notice note-closed 14
