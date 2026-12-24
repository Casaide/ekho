#!/bin/sh
# Taking a photo from a chat, on a running emulator with its own camera app:
#
#   place   where a photo was taken is taken out of it, and nothing else is
#   sent    taken from the chat's options, it's offered and shows in the chat
#   left    nothing of it stays where the camera put it, nor in the gallery
#   back    gone back from, nothing is sent
#   ended   ekho ended behind the camera: it comes back, asking who it's for
#
#   sh scripts/take-android.sh build/ekho.apk
# Needs adb, an emulator image that allows `adb root`, the Android SDK's build
# tools (ANDROID_HOME), and pillow.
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

# Where it was taken, and the rest of what a camera writes.
python3 - "$work/placed.jpg" << 'PY'
import sys
from PIL import Image
exif = Image.Exif()
exif[0x0112] = 6
exif[0x010F] = 'a camera'
exif.get_ifd(0x8825).update({0: b'\2\3\0\0', 1: 'N', 2: (10.0, 20.0, 30.0), 3: 'E', 4: (40.0, 50.0, 6.0), 5: 0, 6: 900.0,
                             7: (1.0, 2.0, 3.0), 29: '2026:01:01'})
Image.linear_gradient('L').convert('RGB').resize((800, 600)).save(sys.argv[1], exif=exif)
PY
tools=$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)
platform=$(ls -d "$ANDROID_HOME"/platforms/android-* | sort -V | tail -1)/android.jar
mkdir "$work/classes"
javac --release 17 -cp "$platform" -d "$work/classes" test/take-app/TakeCheck.java packages/bare-files-android/android/*.java
"$tools/d8" --release --lib "$platform" --output "$work" "$work/classes/bare/files/android/TakeCheck.class" 2> /dev/null
adb push "$work/classes.dex" /data/local/tmp/take.dex > /dev/null
adb push "$apk" /data/local/tmp/ekho.apk > /dev/null
adb push "$work/placed.jpg" /data/local/tmp/placed.jpg > /dev/null
adb shell "cd /data/local/tmp && CLASSPATH=ekho.apk:take.dex app_process -Djava.io.tmpdir=/data/local/tmp / bare.files.android.TakeCheck /data/local/tmp/placed.jpg" || true
adb pull /data/local/tmp/placed.jpg "$work/unplaced.jpg" > /dev/null
check 'place: gone, and the rest is there' "$(python3 - "$work/placed.jpg" "$work/unplaced.jpg" << 'PY'
import sys
from PIL import Image
before, after = (Image.open(f) for f in sys.argv[1:])
exif = after.getexif()
print(dict(before.getexif().get_ifd(0x8825)), dict(exif.get_ifd(0x8825)), dict(exif), file=sys.stderr)
print(int(len(before.getexif().get_ifd(0x8825)) > 5 and not exif.get_ifd(0x8825) and exif.get(0x0112) == 6
          and exif.get(0x010F) == 'a camera' and before.tobytes() == after.tobytes()))
PY
)"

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

records() {
  adb shell cat "$files/files/files.json" 2> /dev/null | grep -o '"name":"photo-[0-9]*-[0-9]*.jpg"' | sort -u | wc -l
}

# The three dots have no words: at the left of the message box, beside SEND.
menu() {
  for _ in $(seq 5); do
    [ -n "$(middle text '^take a photo')" ] && return 0
    at=$(middle text '^SEND$')
    adb shell input tap 60 "${at#* }"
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

take() {
  press resource-id 'shutter_button$' || true
  press resource-id 'done_button$' || true
}

menu
shot take-menu
press text '^take a photo' || true
sleep 1
shot take-ask
camera
shot take-camera
check 'the camera opens' "$([ -n "$(middle resource-id 'shutter_button$')" ] && echo 1 || echo 0)"
take
sleep 15
check 'sent: offered' "$(records)"
check 'sent: how it stands' "$(shows 'waiting for|continues when|sending')"
check 'sent: shows in the chat' "$(adb shell ls "$files/photos" 2> /dev/null | grep -c 'out-.*x' || true)"
shot take-sent
check 'left: nothing in its folder' "$([ -z "$(adb shell ls $taken | tr -d '\r')" ] && echo 1 || echo 0)"
check 'left: nothing in the gallery' "$(adb shell content query --uri content://media/external/images/media --projection _id | grep -c 'No result' || true)"

before=$(records)
camera
for _ in 1 2 3; do
  [ -n "$(middle text '^SEND$')" ] && break
  adb shell input keyevent KEYCODE_BACK
  sleep 3
done
sleep 3
check 'back: nothing sent' "$([ "$(records)" = "$before" ] && echo 1 || echo 0)"
check 'back: in the chat' "$(shows '^SEND$')"

camera
pid=$(adb shell pidof $app | tr -d '\r')
adb shell kill -9 "$pid"
sleep 3
take
sleep 25
check 'ended: ekho is another run' "$([ "$(adb shell pidof $app | tr -d '\r')" != "$pid" ] && echo 1 || echo 0)"
check 'ended: asks who the photo is for' "$(shows '^photo-[0-9]+-[0-9]+.jpg')"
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
