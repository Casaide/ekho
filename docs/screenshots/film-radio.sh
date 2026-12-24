#!/bin/sh
# Films what Google Play asks to see for the foreground service that keeps the
# radio connected (FOREGROUND_SERVICE_CONNECTED_DEVICE): connecting it, the
# notification while it runs, and a message from the radio with ekho off
# screen. On a running emulator, with demo data and a made-up radio
# (radio-ble.py). The film is printed to the log as base64 between markers.
#
#   sh docs/screenshots/film-radio.sh build/android/ekho.apk
# Needs adb, python3 with bumble, and an emulator that allows `adb root`.
set -e

apk=$1
app=casa.cassidy.ekho
files=/data/data/$app/files

python3 docs/screenshots/radio-ble.py > /tmp/radio.log 2>&1 &
radio=$!
trap 'cat /tmp/radio.log; kill $radio 2> /dev/null || true' EXIT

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
adb shell svc bluetooth enable
adb shell wm size 1080x2340
adb shell wm density 440

# Nothing to film without it.
for _ in $(seq 20); do
  grep -q advertising /tmp/radio.log && break
  sleep 1
done
if ! grep -q advertising /tmp/radio.log; then
  echo "the made-up radio didn't start"
  find /tmp /run/user -name 'netsim*' 2> /dev/null | head || true
  exit 1
fi

state=$(mktemp)
python3 scripts/demo-state.py --no-places | python3 -c "
import json, sys
s = json.load(sys.stdin)
s['setup'].update({'irc': False, 'lora': True, 'nostr': False, 'relays': [], 'ntfy': [], 'places': [], 'bluetooth': False})
s['wanted'] = {'radio': False, 'irc': False}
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

# press <words>: whatever starts with them, on any screen.
press() {
  adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1 || true
  at=$(adb shell cat /sdcard/ui.xml | python3 -c '
import re, sys
seen = []
for text, box in re.findall(r"text=\"([^\"]*)\"[^>]*bounds=\"([^\"]*)\"", sys.stdin.read()):
    seen.append(text)
    if text.lower().startswith(sys.argv[1].lower()):
        a, b, c, d = map(int, re.findall(r"\d+", box))
        print((a + c) // 2, (b + d) // 2)
        break
else:
    print("there is:", seen, file=sys.stderr)
' "$1")
  if [ -z "$at" ]; then
    echo "nothing says $1" && return
  fi
  adb shell input tap $at
}

adb shell am start -W -f 0x10008000 -a android.intent.action.MAIN -c android.intent.category.LAUNCHER \
  "$(adb shell cmd package resolve-activity --brief -c android.intent.category.LAUNCHER $app | tail -1 | tr -d '\r')" > /dev/null || true
sleep 40

adb shell screenrecord --size 720x1560 --bit-rate 1500000 --time-limit 150 /sdcard/film.mp4 &
film=$!
sleep 3
# Settings, the last button at the top; then the radio, and connecting it.
adb shell input tap 1015 154
sleep 4
press radio
sleep 4
press 'connect radio'
sleep 25
adb shell input keyevent KEYCODE_HOME
sleep 3
# What Android shows while the service runs.
adb shell cmd statusbar expand-notifications
sleep 5
adb shell cmd statusbar collapse
sleep 4
kill -USR1 $radio
sleep 7
adb shell cmd statusbar expand-notifications
sleep 5
adb shell cmd statusbar collapse
sleep 2
adb shell pkill -INT screenrecord || true
wait $film || true
sleep 2

adb shell dumpsys activity services $app | grep -iE 'foreground|type' | head || true
adb shell cat $files/errors.log 2> /dev/null | tail -20 || true
adb pull /sdcard/film.mp4 /tmp/film.mp4 > /dev/null
ls -l /tmp/film.mp4
echo "-----BEGIN film"
base64 -w 200 /tmp/film.mp4
echo "-----END film"
