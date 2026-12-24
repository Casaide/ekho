#!/bin/sh
# Films what Google Play asks to see for the foreground service that listens
# for messages (FOREGROUND_SERVICE_REMOTE_MESSAGING): the setting that turns it
# on, the notification while it runs, and a message told of while ekho is
# closed. On a running emulator, with demo data and a fake relay on the host
# (scripts/fake-relay.cjs, reached as 10.0.2.2). The film is printed to the
# log as base64 between markers, so it can be read back without artifacts.
#
#   sh scripts/film-android.sh build/android/ekho.apk
# Needs adb, node, and an emulator image that allows `adb root`. Run it from
# Actions > APK > Run workflow, with film ticked.
set -e

apk=$1
app=casa.cassidy.ekho
files=/data/data/$app/files
port=7777
relay=http://127.0.0.1:$port

node scripts/fake-relay.cjs $port > /tmp/fake-relay.log 2>&1 &
relay_pid=$!
trap 'kill $relay_pid 2> /dev/null || true' EXIT

adb root > /dev/null
for _ in $(seq 30); do
  [ "$(adb shell id -u 2> /dev/null | tr -d '\r')" = 0 ] && break
  sleep 1
done
adb install -r "$apk"
for permission in BLUETOOTH_CONNECT BLUETOOTH_SCAN BLUETOOTH_ADVERTISE POST_NOTIFICATIONS; do
  adb shell pm grant $app android.permission.$permission
done
adb shell dumpsys deviceidle whitelist +$app > /dev/null
adb shell wm size 1080x2340
adb shell wm density 440

for _ in $(seq 10); do
  friend=$(curl -s $relay/friend || true)
  [ -n "$friend" ] && break
  sleep 1
done
state=$(mktemp)
python3 scripts/demo-state.py --no-places | python3 -c "
import json, sys
s = json.load(sys.stdin)
s['setup'].update({'irc': False, 'lora': False, 'nostr': True, 'relays': ['ws://10.0.2.2:$port'], 'ntfy': [], 'places': []})
friend = dict(next(c for c in s['messenger']['contacts'] if not c['channel']))
friend.update({'id': 'friend', 'name': 'Sam', 'alias': None, 'nodes': [], 'nicks': [], 'nostr': ['$friend'], 'ble': [], 'conversations': [], 'channel': False, 'places': [], 'placeNames': {}, 'saved': True})
s['messenger']['contacts'].append(friend)
s['messenger']['threads']['friend'] = []
json.dump(s, sys.stdout)
" > "$state"
adb shell am force-stop $app
adb shell rm -rf "$files"
adb shell mkdir -p "$files"
adb push "$state" "$files/state.json" > /dev/null
uid=$(adb shell stat -c %u "/data/data/$app" | tr -d '\r')
adb shell chown -R "$uid:$uid" "$files"
adb shell restorecon -R "$files" 2> /dev/null || true
rm "$state"

launch() {
  adb shell am start -W -f 0x10008000 -a android.intent.action.MAIN -c android.intent.category.LAUNCHER \
    "$(adb shell cmd package resolve-activity --brief -c android.intent.category.LAUNCHER $app | tail -1 | tr -d '\r')" > /dev/null || true
}

# press <words>: whatever starts with them, on any screen.
press() {
  adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1 || true
  at=$(adb shell cat /sdcard/ui.xml | python3 -c '
import re, sys
for text, box in re.findall(r"text=\"([^\"]*)\"[^>]*bounds=\"([^\"]*)\"", sys.stdin.read()):
    if text.startswith(sys.argv[1]):
        a, b, c, d = map(int, re.findall(r"\d+", box))
        print((a + c) // 2, (b + d) // 2)
        break
' "$1")
  if [ -z "$at" ]; then
    echo "nothing says $1" && return
  fi
  adb shell input tap $at
}

# Once before filming, so the first run's own work is done.
launch
sleep 40

adb shell screenrecord --size 720x1560 --bit-rate 1500000 --time-limit 150 /sdcard/film.mp4 &
film=$!
sleep 3
# Settings, the last button at the top; then the path that sends and hears.
adb shell input tap 1015 154
sleep 4
press nostr
sleep 6
adb shell input keyevent KEYCODE_HOME
sleep 3
# Closed for good: swiped out of recents.
adb shell input keyevent KEYCODE_APP_SWITCH
sleep 3
adb shell input swipe 540 1170 540 200 250
sleep 4
adb shell input keyevent KEYCODE_HOME
sleep 2
# What Android shows while the service runs.
adb shell cmd statusbar expand-notifications
sleep 5
adb shell cmd statusbar collapse
sleep 4
curl -s -X POST "$relay/wrap?text=Hey%2C%20are%20you%20coming%20tonight%3F" > /dev/null
sleep 7
adb shell cmd statusbar expand-notifications
sleep 5
press Sam
sleep 12
adb shell pkill -INT screenrecord || true
wait $film || true
sleep 2

adb pull /sdcard/film.mp4 /tmp/film.mp4 > /dev/null
ls -l /tmp/film.mp4
echo "-----BEGIN film"
base64 -w 200 /tmp/film.mp4
echo "-----END film"
