#!/bin/sh
# Moving the map about a lot, on a running emulator, beside the last release:
# whether ekho is still there after, and how much memory it held on the way.
# Each line has what Android counts: all of it, what's native (pictures are),
# what graphics hold, its references, and what views drawn on their own first
# take.
#
#   sh scripts/map-android.sh build/ekho.apk [v0.104.1]
# Needs adb, gh, and an emulator image that allows `adb root`. Run it from
# Actions > APK > Run workflow, with map ticked.
set -e

apk=$1
before=${2:-$(gh release list --exclude-drafts --limit 40 --json tagName -q '[.[].tagName | select(startswith("v"))][0]')}
app=casa.cassidy.ekho
files=/data/data/$app/files
out=$(mktemp -d)
echo "beside $before"
gh release download "$before" -p '*.apk' -O "$out/before.apk"

adb root > /dev/null
for _ in $(seq 30); do
  [ "$(adb shell id -u 2> /dev/null | tr -d '\r')" = 0 ] && break
  sleep 1
done
# A phone's shape, whatever the emulator's.
adb shell wm size 1080x2340
adb shell wm density 440
python3 scripts/demo-state.py --map > "$out/state.json"

# Two fingers from the middle, apart or together, as the emulator's own screen
# hears them: `input` has only one.
screen=$(adb shell getevent -pl | tr -d '\r' | awk '/^add device/ { at = $NF } /virtio_input_multi_touch_1"/ { print at; exit }')
echo "screen: $screen"
cat > "$out/pinch.sh" << 'PINCH'
# pinch.sh <device> <from> <to>: how far each finger is from the middle.
d=$1
f() { sendevent $d 3 47 $1; sendevent $d 3 57 $2; [ $2 = -1 ] || { sendevent $d 3 58 1024; sendevent $d 3 53 16384; sendevent $d 3 54 $3; }; }
i=0
while [ $i -le 8 ]; do
  o=$(($2 + ($3 - $2) * i / 8))
  f 0 1 $((13000 - o)); f 1 2 $((13000 + o)); sendevent $d 0 0 0
  i=$((i + 1))
done
f 0 -1; f 1 -1; sendevent $d 0 0 0
PINCH
adb push "$out/pinch.sh" /data/local/tmp/pinch.sh > /dev/null

# at <words>: the middle of what starts with it. Asked again while something
# still moves, when there's nothing to read.
at() {
  adb shell rm -f /sdcard/ui.xml
  for _ in 1 2 3 4 5; do
    adb shell uiautomator dump /sdcard/ui.xml 2>&1 | grep -q 'dumped to' && break
  done
  adb shell cat /sdcard/ui.xml | python3 -c '
import re, sys
for text, box in re.findall(r"text=\"([^\"]*)\"[^>]*bounds=\"([^\"]*)\"", sys.stdin.read()):
    if text.startswith(sys.argv[1]):
        a, b, c, d = map(int, re.findall(r"\d+", box))
        print((a + c) // 2, (b + d) // 2)
        break
' "$1"
}

shot() {
  adb exec-out screencap -p > "$out/$1.png"
  echo "-----BEGIN $1"
  base64 -w 200 "$out/$1.png"
  echo "-----END $1"
}

# held <what>: what it holds now, in MB, or that it's gone.
held() {
  now=$(adb shell pidof $app | tr -d '\r')
  if [ -z "$now" ] || [ "$now" != "$pid" ]; then
    echo "$name $1: ekho is GONE"
    adb logcat -d -b crash | tail -40
    adb logcat -d | grep -E 'Abort message|lowmemorykiller|lmkd|FATAL|global reference|OpenGLRenderer|has died' | tail -20 || true
    return 1
  fi
  adb shell dumpsys meminfo $app | tr -d '\r' | awk -v said="$name $1:" '
    /^ *Native Heap:/ && NF >= 3 { native = $3 }
    /^ *Graphics:/ { graphics = $2 }
    /TOTAL PSS:/ { total = $3 }
    END { printf "%s all %d, native %d, graphics %d", said, total / 1024, native / 1024, graphics / 1024 }'
  # Android ends an app that holds 51,200 references from native code.
  adb shell "rm -f /data/anr/*; kill -3 $pid"
  sleep 2
  printf ', references %s' "$(adb shell 'cat /data/anr/*' | tr -d '\r' | grep -o 'globals=[0-9]*' | head -1)"
  adb shell dumpsys gfxinfo $app | tr -d '\r' | awk '/RenderTarget/ { layers = $2 " " $3 } END { print ", layers " (layers == "" ? "none" : layers) }'
}

# drags <how many>: this way and that, each on a different way.
drags() {
  adb shell "i=0; while [ \$i -lt $1 ]; do
    input swipe 900 1400 150 500 120; input swipe 200 600 950 700 120
    input swipe 500 1500 700 400 120; input swipe 900 500 150 1400 120
    i=\$((i + 4)); done"
}

# moves <name> <apk>
moves() {
  name=$1
  adb uninstall $app > /dev/null 2>&1 || true
  adb install -r "$2" > /dev/null
  for permission in BLUETOOTH_CONNECT BLUETOOTH_SCAN BLUETOOTH_ADVERTISE POST_NOTIFICATIONS; do
    adb shell pm grant $app android.permission.$permission
  done
  adb shell dumpsys deviceidle whitelist +$app > /dev/null
  uid=$(adb shell stat -c %u "/data/data/$app" | tr -d '\r')
  adb shell mkdir -p "$files"
  adb push "$out/state.json" "$files/state.json" > /dev/null
  adb shell chown -R "$uid:$uid" "$files"
  # As the app's own are: installed anew, it's another app to the system.
  adb shell chcon -R "$(adb shell stat -c %C "/data/data/$app" | tr -d '\r')" "$files"
  adb logcat -c
  adb logcat -b crash -c
  adb shell am start -W -n "$(adb shell cmd package resolve-activity --brief -c android.intent.category.LAUNCHER $app | tail -1 | tr -d '\r')" > /dev/null
  sleep 25
  pid=$(adb shell pidof $app | tr -d '\r')
  held chats || return 1
  # Its icon over chats, which says nothing.
  adb shell input tap 712 156
  sleep 8
  [ -n "$(at 'You')" ] || { echo "$name: the map didn't open"; shot "$name-lost"; exit 1; }
  held 'map opened' || return 1
  for round in 1 2 3 4 5; do
    drags 12
    held "dragged $((round * 12))" || return 1
  done
  shot "$name-dragged"
  # An area picked, then in on it, where it's many screens wide.
  adb shell input tap 540 900
  sleep 3
  held 'area picked' || return 1
  for round in 1 2 3; do
    adb shell sh /data/local/tmp/pinch.sh "$screen" 1500 6000
    sleep 3
    held "zoomed in $round" || return 1
    drags 4
    held "and dragged" || return 1
  done
  shot "$name-close"
  for round in 1 2 3 4 5 6; do
    adb shell sh /data/local/tmp/pinch.sh "$screen" 6000 1500
    drags 4
    held "zoomed out $round" || return 1
  done
  shot "$name-out"
  sleep 15
  held 'left alone' || return 1
}

moves before "$out/before.apk" || echo 'before: it ended'
moves now "$apk" || exit 1
