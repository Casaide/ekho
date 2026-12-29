#!/bin/sh
# Films ekho opening on a running emulator with demo data (scripts/demo-state.py):
# from the launcher, as an installer's OPEN does it, and a chat opened from the
# list three times. What's seen for a frame or two (a plain opening screen, a
# page in the wrong colour) shows in no screenshot. Each film's frames, only
# those that differ, are printed to the log as one picture in base64 between
# markers, each with its time, so they can be read back without artifacts.
#
#   sh scripts/opening-android.sh build/ekho.apk
# Needs adb, ffmpeg, and an emulator image that allows `adb root`. Run it from
# Actions > APK > Run workflow, with opening ticked.
set -e

apk=$1
app=casa.cassidy.ekho.look
files=/data/data/$app/files
out=$(mktemp -d)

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
uid=$(adb shell stat -c %u "/data/data/$app" | tr -d '\r')
main=$(adb shell cmd package resolve-activity --brief -c android.intent.category.LAUNCHER $app | tail -1 | tr -d '\r')

python3 scripts/demo-state.py --theme=night > "$out/state.json"
adb shell mkdir -p "$files"
adb push "$out/state.json" "$files/state.json" > /dev/null
adb shell chown -R "$uid:$uid" "$files"
adb shell restorecon -R "$files" 2> /dev/null || true
adb shell cmd uimode night yes

film() {
  adb shell screenrecord --bugreport --size 540x1170 --bit-rate 8000000 --time-limit "$1" /sdcard/film.mp4 &
  film=$!
  sleep 2
}

# print <name>: once the film is done.
print() {
  wait $film || true
  sleep 1
  adb pull /sdcard/film.mp4 "$out/$1.mp4" > /dev/null
  ffmpeg -v error -y -i "$out/$1.mp4" -vf \
    "mpdecimate=hi=200:lo=100:frac=0.005,scale=180:-1,tile=12x6:padding=4:color=red" \
    -frames:v 1 -fps_mode vfr "$out/$1.png"
  echo "-----BEGIN $1"
  base64 -w 200 "$out/$1.png"
  echo "-----END $1"
}

# at <words>: where what starts with them is, on any screen.
at() {
  adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1 || true
  adb shell cat /sdcard/ui.xml | python3 -c '
import re, sys
for text, box in re.findall(r"text=\"([^\"]*)\"[^>]*bounds=\"([^\"]*)\"", sys.stdin.read()):
    if text.lower().startswith(sys.argv[1]):
        a, b, c, d = map(int, re.findall(r"\d+", box))
        print((a + c) // 2, (b + d) // 2)
        break
' "$1"
}

# As an installer opens it: Android shows no icon then unless it's asked to.
adb shell am force-stop $app
sleep 2
film 12
adb shell am start -n "$main" > /dev/null
print from-installer
sleep 20

# Its own icon, among all the apps.
adb shell am force-stop $app
adb shell input keyevent KEYCODE_HOME
sleep 3
adb shell input swipe 540 1900 540 500 300
sleep 4
icon=$(at ekho)
if [ -n "$icon" ]; then
  film 12
  adb shell input tap $icon
  print from-launcher
  sleep 20
else
  echo 'no icon found for ekho'
fi

# Lena's chat, from the list and back, then again.
lena=$(at lena)
for i in 1 2 3; do
  film 5
  adb shell input tap $lena
  print "chat-$i"
  adb shell input keyevent 4
  sleep 3
done
adb shell cat "$files/errors.log" 2> /dev/null | tail -20 || true
