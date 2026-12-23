#!/bin/sh
# Screenshots of the real Android app with demo data (scripts/demo-state.py),
# on a running emulator: what the Linux build draws isn't always what
# Android does (it once left the map blank). Each is printed to the log as
# base64 between markers, so it can be read back without artifact storage.
#
#   sh scripts/screens-android.sh build/ekho.apk
# Needs adb and an emulator image that allows `adb root` (google_apis). Run
# it from Actions > APK > Run workflow, with screens ticked.
set -e

apk=$1
app=casa.cassidy.ekho
files=/data/data/$app/files
shots=$(mktemp -d)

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
# A phone's shape, whatever the emulator's.
adb shell wm size 1080x2340
adb shell wm density 440
uid=$(adb shell stat -c %u "/data/data/$app" | tr -d '\r')

# start <demo-state args>: ekho, fresh, with that state.
start() {
  adb shell am force-stop $app
  sleep 2
  python3 scripts/demo-state.py "$@" > "$shots/state.json"
  adb shell rm -rf "$files"
  adb shell mkdir -p "$files"
  adb push "$shots/state.json" "$files/state.json" > /dev/null
  # What's shared in the private channel, and a profile.
  adb push scripts/demo-rooms.json "$files/rooms.json" > /dev/null
  adb push scripts/demo-profiles.json "$files/profiles.json" > /dev/null
  python3 scripts/demo-state.py "$@" --records > "$shots/files.json"
  adb shell mkdir -p "$files/files"
  adb push "$shots/files.json" "$files/files/files.json" > /dev/null
  adb shell chown -R "$uid:$uid" "$files"
  adb shell restorecon -R "$files" 2> /dev/null || true
  adb shell am start -W -f 0x10008000 -a android.intent.action.MAIN -c android.intent.category.LAUNCHER \
    "$(adb shell cmd package resolve-activity --brief -c android.intent.category.LAUNCHER $app | tail -1 | tr -d '\r')" > /dev/null
  sleep 25
}

# tap <x> <y>, in the phone's own points.
tap() {
  adb shell input tap $(($1 * 440 / 160)) $(($2 * 440 / 160))
  sleep 4
}

# press <words> [<x>]: what says exactly that, or starts with it; or `x`
# pixels to the left of it, for what says nothing itself.
press() {
  adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1 || true
  at=$(adb shell cat /sdcard/ui.xml | python3 -c '
import re, sys
for text, box in re.findall(r"text=\"([^\"]*)\"[^>]*bounds=\"([^\"]*)\"", sys.stdin.read()):
    if text.startswith(sys.argv[1]):
        a, b, c, d = map(int, re.findall(r"\d+", box))
        left = sys.argv[2:]
        print(a - int(left[0]) if left else (a + c) // 2, (b + d) // 2)
        break
' "$@")
  if [ -z "$at" ]; then
    echo "nothing says $1" && return
  fi
  adb shell input tap $at
  sleep 4
}

shot() {
  adb exec-out screencap -p > "$shots/$1.png"
  echo "-----BEGIN $1"
  base64 -w 200 "$shots/$1.png"
  echo "-----END $1"
}

start '#hiking'
press message
adb shell input text 'hi%s@'
sleep 3
shot offered
adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1 || true
adb shell cat /sdcard/ui.xml | grep -oE 'text="[^"]+"[^>]*bounds="[^"]*"' | sed -E 's/" .*bounds=/ /'
# The first row, just under the list's top edge.
name=$(adb shell cat /sdcard/ui.xml | python3 -c '
import re, sys
rows = [(t, list(map(int, re.findall(r"\d+", b)))) for t, b in re.findall(r"text=\"([^\"]*)\"[^>]*bounds=\"([^\"]*)\"", sys.stdin.read())]
box = next(b for t, b in rows if t.startswith("hi @"))
above = [r for r in rows if r[0] and r[1][3] < box[1]]
print((above[-1][1][0] + above[-1][1][2]) // 2, (above[-1][1][1] + above[-1][1][3]) // 2)
')
adb shell input tap $name
sleep 3
shot picked
# The keyboard's own keys, as a thumb does it.
key() { adb shell input tap $1 $2; sleep 0.4; }
adb shell input text 'and%s@'
sleep 1
key 931 1156; key 249 1156; key 440 1156; key 109 1366; key 343 1156
sleep 2
shot keys-name
key 540 1796
sleep 2
shot keys-space
key 440 1156; key 440 1156; key 540 1796; key 249 1156
sleep 2
shot keys-after
# Backspace held down.
adb shell input swipe 1022 1156 1022 1156 1500
sleep 2
shot held
adb shell input swipe 1022 1156 1022 1156 5000
sleep 2
shot held-long
adb logcat -d -b crash | tail -40
