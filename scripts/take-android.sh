#!/bin/sh
# Photos sent from a chat, on a running emulator with its own camera app:
#
#   chosen  two chosen in the phone's own photo picker are both offered
#   sent    taken from the chat's options, it's in the chat to be offered
#   left    nothing of it stays where the camera put it, nor in the gallery
#   back    gone back from, nothing is sent
#   ended   ekho ended behind the camera: it comes back, asking who it's for
#
#   sh scripts/take-android.sh build/ekho.apk
# Needs adb and an emulator image that allows `adb root`. The emulator can't
# lock files, so what's sent there ends "couldn't read the file". What's left
# of a photo is checked in packages/bare-files-android/test.
set -e

apk=$1
app=casa.cassidy.ekho
files=/data/data/$app/files
taken=/data/data/$app/cache/taken
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

for _ in $(seq 30); do
  [ "$(adb shell id -u 2> /dev/null | tr -d '\r')" = 0 ] && break
  adb root > /dev/null 2>&1 || true
  sleep 2
done

failed=0
check() {
  if [ "$2" -gt 0 ]; then echo "ok   $1"; else
    echo "FAIL $1"
    adb shell cat /sdcard/ui.xml | grep -o '\(text\|resource-id\|content-desc\)="[^"]\+"' | sort -u | head -40 || true
    failed=1
  fi
}

shot() {
  adb exec-out screencap -p > "$work/$1.png"
  echo "-----BEGIN $1"
  base64 -w 200 "$work/$1.png"
  echo "-----END $1"
}

# middle <attribute> <pattern>: the middle of the first thing with that.
middle() {
  adb shell rm -f /sdcard/ui.xml
  adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1 || true
  adb shell cat /sdcard/ui.xml 2> /dev/null | python3 -c '
import re, sys
for node in re.findall(r"<node [^>]*>", sys.stdin.read()):
    said = re.search(" " + sys.argv[1] + r"=\"([^\"]*)\"", node)
    if said and re.search(sys.argv[2], said.group(1)):
        a, b, c, d = map(int, re.findall(r"\d+", re.search(r"bounds=\"([^\"]*)\"", node).group(1)))
        print((a + c) // 2, (b + d) // 2)
        break
' "$1" "$2"
}

# press <attribute> <pattern>: waits for it to show, ten tries.
press() {
  for _ in $(seq 10); do
    at=$(middle "$1" "$2")
    [ -n "$at" ] && adb shell input tap $at && return 0
    sleep 1
  done
  echo "nothing with $1 $2"
  return 1
}

shows() {
  for _ in $(seq 15); do
    [ -n "$(middle text "$1")" ] && echo 1 && return
    sleep 1
  done
  echo 0
}

adb install -r "$apk"
for permission in BLUETOOTH_CONNECT BLUETOOTH_SCAN BLUETOOTH_ADVERTISE POST_NOTIFICATIONS; do
  adb shell pm grant $app android.permission.$permission
done
adb shell dumpsys deviceidle whitelist +$app > /dev/null
adb shell wm size 1080x2340
adb shell wm density 440
uid=$(adb shell stat -c %u "/data/data/$app" | tr -d '\r')

# The camera app's own questions, answered already.
camera=$(adb shell cmd package resolve-activity --brief -a android.media.action.IMAGE_CAPTURE | tail -1 | tr -d '\r')
echo "camera: $camera"
for permission in CAMERA RECORD_AUDIO ACCESS_FINE_LOCATION ACCESS_COARSE_LOCATION; do
  adb shell pm grant "${camera%%/*}" android.permission.$permission 2> /dev/null || true
done

python3 scripts/demo-state.py --files irc:jules > "$work/state.json"
adb shell am force-stop $app
adb shell rm -rf "$files"
adb shell mkdir -p "$files"
adb push "$work/state.json" "$files/state.json" > /dev/null
adb shell chown -R "$uid:$uid" "$files"
adb shell restorecon -R "$files" 2> /dev/null || true
adb logcat -c
adb logcat -b crash -c
adb shell am start -W -f 0x10008000 -a android.intent.action.MAIN -c android.intent.category.LAUNCHER \
  "$(adb shell cmd package resolve-activity --brief -c android.intent.category.LAUNCHER $app | tail -1 | tr -d '\r')" > /dev/null
sleep 20

# Photos in the chat, the last one taken last.
names() {
  adb shell cat "$files/files/files.json" 2> /dev/null | grep -o '"name":"photo-[0-9]*-[0-9]*\(-[0-9]*\)\?.jpg"' | cut -d'"' -f4 | sort -u
}

records() {
  names | wc -l
}

# The plus has no words: it's left of the message box's own.
menu() {
  for _ in $(seq 5); do
    [ -n "$(middle text '^take a photo')" ] && return 0
    at=$(middle text '^message$')
    [ -n "$at" ] && adb shell input tap 76 "${at#* }"
    sleep 2
  done
}

# To the camera, past anything it asks the first time.
camera() {
  menu
  press text '^take a photo' || true
  sleep 1
  # Only until they connect directly.
  at=$(middle text '^open the camera')
  [ -n "$at" ] && adb shell input tap $at
  for _ in $(seq 10); do
    sleep 3
    [ -n "$(middle resource-id 'shutter_button$')" ] && return 0
    at=$(middle text '^(NEXT|Next|OK|Got it|GOT IT|While using the app|No thanks)$')
    [ -n "$at" ] && adb shell input tap $at
  done
  return 0
}

opened() {
  if [ -n "$(middle resource-id 'shutter_button$')" ]; then echo 1; else echo 0; fi
}

take() {
  press resource-id 'shutter_button$' || true
  press resource-id 'done_button$' || true
}

menu
shot take-menu

# Two pictures in the gallery, to choose.
for n in 1 2; do
  adb push docs/screenshots/demo-hut.jpg "/sdcard/Pictures/hut-$n.jpg" > /dev/null
  adb shell content call --uri content://media --method scan_file --arg "/storage/emulated/0/Pictures/hut-$n.jpg" > /dev/null
done
sleep 5
press text '^send photos' || true
sleep 1
# Only until they connect directly.
at=$(middle text '^choose photos')
[ -n "$at" ] && adb shell input tap $at
sleep 8
shot photos-picker
python3 scripts/pick-photos.py 2 || true
sleep 12
shot photos-sent
check 'chosen: both offered' "$([ "$(records)" = 2 ] && echo 1 || echo 0)"
adb shell rm -f /sdcard/Pictures/hut-1.jpg /sdcard/Pictures/hut-2.jpg
adb shell content delete --uri content://media/external/images/media > /dev/null
chosen=$(records)
camera
shot take-camera
check 'the camera opens' "$(opened)"
take
sleep 15
check 'sent: offered' "$(($(records) - chosen))"
check 'sent: in the chat' "$(shows "^$(names | tail -1)")"
shot take-sent
check 'left: nothing in its folder' "$([ -z "$(adb shell ls $taken | tr -d '\r')" ] && echo 1 || echo 0)"
check 'left: nothing in the gallery' "$(adb shell content query --uri content://media/external/images/media --projection _id | grep -c 'No result' || true)"

before=$(records)
camera
check 'back: the camera opened' "$(opened)"
for _ in 1 2 3; do
  [ -n "$(middle text '^[Mm]essage$')" ] && break
  adb shell input keyevent KEYCODE_BACK
  sleep 3
done
sleep 3
check 'back: nothing sent' "$([ "$(records)" = "$before" ] && echo 1 || echo 0)"
check 'back: in the chat' "$(shows '^[Mm]essage$')"

camera
check 'ended: the camera opened' "$(opened)"
pid=$(adb shell pidof $app | tr -d '\r')
adb shell kill -9 "$pid"
sleep 3
take
sleep 25
check 'ended: ekho is another run' "$([ "$(adb shell pidof $app | tr -d '\r')" != "$pid" ] && echo 1 || echo 0)"
check 'ended: asks who the photo is for' "$(shows '^photo-[0-9]+-[0-9]+.jpg · ')"
shot take-ended
check 'ended: nothing sent by itself' "$([ "$(records)" = "$before" ] && echo 1 || echo 0)"
check 'ended: nothing in its folder' "$([ -z "$(adb shell ls $taken | tr -d '\r')" ] && echo 1 || echo 0)"

check 'nothing crashed' "$([ "$(adb logcat -d -b crash | grep -c "$app" || true)" = 0 ] && echo 1 || echo 0)"
if [ $failed = 1 ]; then
  adb logcat -d -b crash | tail -40
  adb logcat -d | grep -E 'FATAL|ActivityTaskManager|ActivityNotFound|photo taken|SecurityException' | cut -c1-250 | tail -60 || true
  adb shell cat "$files/errors.log" | tail -20 || true
fi
exit $failed
