#!/bin/sh
# Picking photos as phones take them (scripts/test-pictures.py), on a running
# emulator: big ones, HEIC, a motion photo (a video inside), one with a
# brightness map. Each is picked in the system's picker as a machine's
# picture, cut and used, and ekho has to still be there after.
#
#   sh scripts/pictures-android.sh build/ekho.apk
# Needs adb, an emulator image that allows `adb root`, the Android SDK's build
# tools (ANDROID_HOME), and what test-pictures.py needs.
set -e

apk=$1
app=casa.cassidy.ekho
files=/data/data/$app/files
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# A just booted emulator can drop off while it restarts adb: asked again then.
for _ in $(seq 30); do
  [ "$(adb shell id -u 2> /dev/null | tr -d '\r')" = 0 ] && break
  adb root > /dev/null 2>&1 || true
  sleep 2
done
[ "$(adb shell id -u | tr -d '\r')" = 0 ] || { echo 'FAIL no root on the emulator'; exit 1; }

mkdir "$work/photos" "$work/classes"
python3 scripts/test-pictures.py "$work/photos"
tools=$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)
platform=$(ls -d "$ANDROID_HOME"/platforms/android-* | sort -V | tail -1)/android.jar
javac --release 17 -cp "$platform" -d "$work/classes" test/hdr-photo/HdrPhoto.java
"$tools/d8" --release --lib "$platform" --output "$work" "$work/classes/HdrPhoto.class"
adb push "$work/classes.dex" /data/local/tmp/hdr.dex > /dev/null
adb shell CLASSPATH=/data/local/tmp/hdr.dex app_process / HdrPhoto /data/local/tmp/hdr.jpg
adb pull /data/local/tmp/hdr.jpg "$work/photos/hdr.jpg" > /dev/null
ls -l "$work/photos"

adb install -r "$apk"
for permission in BLUETOOTH_CONNECT BLUETOOTH_SCAN BLUETOOTH_ADVERTISE POST_NOTIFICATIONS; do
  adb shell pm grant $app android.permission.$permission
done
adb shell dumpsys deviceidle whitelist +$app > /dev/null
adb shell wm size 1080x2340
adb shell wm density 440
uid=$(adb shell stat -c %u "/data/data/$app" | tr -d '\r')

failed=0

# middle <attribute> <start of it>: the middle of the first thing with that.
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
  return 1
}

# shows <pattern>: waits for that text, and leaves it alone.
shows() {
  for _ in $(seq 10); do
    [ -n "$(middle text "$1")" ] && return 0
    sleep 1
  done
  return 1
}

# photo: where the first photo in the system's picker is, on Android 14 or 16.
photo() {
  at=$(middle resource-id 'icon_thumbnail|media_item')
  [ -n "$at" ] || at=$(middle content-desc '^Photo taken')
  echo "$at"
}

# back: ekho's own screen shows, by its title: the picker has closed.
back() {
  for _ in 1 2 3 4; do
    [ -n "$(middle text '^~/contacts/')" ] && return 0
    sleep 1
  done
  return 1
}

# asked: how often ekho asked for the picker since the log was cleared.
asked() {
  adb logcat -d -s ActivityTaskManager:I | grep -c 'START.*PickActivity' || true
}

# tap_card: the picture on the machine's card, a tap on which changes it. It has
# no words, so by where it is.
tap_card() {
  size=$(adb shell wm size | tail -1 | tr -d '\r' | sed 's/.*: //')
  adb shell input tap $((${size%x*} * 23 / 100)) $((${size#*x} * 22 / 100))
}

# pick: opens the system's picker and picks what's in it. A slow emulator
# misses taps, so each is made again when nothing came of it. A picker that was
# asked for and closed with nothing picked is a failure, never tried again.
pick() {
  for _ in 1 2 3; do
    before=$(asked)
    tap_card
    sleep 5
    for _ in $(seq 6); do
      at=$(photo)
      if [ -n "$at" ]; then
        adb shell input tap $at
        back && return 0
      elif back; then
        break
      fi
    done
    if [ "$(asked)" != "$before" ]; then
      echo 'the picker was asked for, and nothing picked'
      return 1
    fi
    echo 'a tap on the picture was missed, again'
  done
  return 1
}

shot() {
  adb exec-out screencap -p > "$work/$1.png"
  echo "-----BEGIN $1"
  base64 -w 200 "$work/$1.png"
  echo "-----END $1"
}

python3 scripts/demo-state.py "machine:2f8bde4d1a07209355b4a7250a5c5128e88b84bddc619ab7cba8d569b240efe4" > "$work/state.json"

# The big PNG last: it's slow to read, for what comes after.
for photo in $(ls "$work"/photos/* | grep -v /big.png) "$work/photos/big.png"; do
  name=$(basename "$photo")
  adb shell am force-stop $app
  adb shell rm -rf "$files" /sdcard/Pictures/test
  adb shell mkdir -p "$files" /sdcard/Pictures/test
  adb push "$work/state.json" "$files/state.json" > /dev/null
  adb shell chown -R "$uid:$uid" "$files"
  adb shell restorecon -R "$files" 2> /dev/null || true
  # Only this one in the picker.
  adb shell content delete --uri content://media/external/images/media > /dev/null 2>&1 || true
  adb push "$photo" "/sdcard/Pictures/test/$name" > /dev/null
  adb shell content call --uri content://media --method scan_volume --arg external_primary > /dev/null
  sleep 3
  adb logcat -c
  adb logcat -b crash -c
  adb shell am start -W -f 0x10008000 -a android.intent.action.MAIN -c android.intent.category.LAUNCHER \
    "$(adb shell cmd package resolve-activity --brief -c android.intent.category.LAUNCHER $app | tail -1 | tr -d '\r')" > /dev/null
  sleep 15
  pid=$(adb shell pidof $app | tr -d '\r')
  step=open
  press text '^home server' &&
    step=pick && pick &&
    step=cut && press text "^use this|couldn't|picture couldn't" && sleep 2 &&
    step=used && shows '^edit' &&
    step=done || true
  now=$(adb shell pidof $app | tr -d '\r')
  crashes=$(adb logcat -d -b crash | grep -c "$app" || true)
  # Ten bits a colour: the emulator has nothing that reads those, so ekho says so.
  if [ "$name" = deep.heic ] && [ "$step" = used ] && [ -n "$(middle text "couldn't be read")" ]; then step=done; fi
  if [ "$step" = done ] && [ "$now" = "$pid" ] && [ "$crashes" = 0 ]; then
    echo "ok   $name"
  else
    echo "FAIL $name: got as far as '$step' (pid '$pid' then '$now')"
    adb logcat -d -b crash | tail -60
    adb logcat -d | grep -E 'ekho-pick|[Hh]eif|HEIC|hevc|FrameDecoder|MetadataRetriever|libstagefright|skia' | cut -c1-300 | head -80 || true
    adb logcat -d | grep -v AccessibilityNode | grep -E 'FATAL|Abort message|AndroidRuntime|ActivityManager|ImageDecoder|skia|ekho-pick|[Hh]eif|HEIC|StagefrightMeta|FrameDecoder|MediaMetadata|CCodec|libc  |lowmemorykiller|casa.cassidy|am_' | tail -60 || true
    adb shell cat "$files/errors.log" 2> /dev/null | tail -20 || true
    adb shell cat /sdcard/ui.xml | grep -o '\(text\|resource-id\|content-desc\)="[^"]\+"' | sort -u | head -60 || true
    shot "fail-$name"
    failed=1
  fi
done

# What reads the photo ending midway: only that is lost, and it's said. Ended
# at once, as a crash is written up first, which can be long enough for the
# picture to arrive.
pid=$(adb shell pidof $app | tr -d '\r')
# The last photo's may still be there; and only once it's reading, as one
# ended before that is started again by Android.
adb shell "kill -9 \$(pidof $app:pick)" || true
sleep 2
adb logcat -c
adb shell "timeout 400 logcat -m 1 -s ekho-pick:I | grep -q reading && kill -9 \$(pidof $app:pick) && echo 'ended the reader'" &
pick || adb shell pkill logcat || true
wait $! || true
# Its log says why, as any photo that can't be read is told the same way.
if shows "couldn't be read" && [ "$(adb shell pidof $app | tr -d '\r')" = "$pid" ] &&
  adb shell cat "$files/errors.log" | grep -q 'what reads photos stopped'; then
  echo 'ok   ekho outlives what reads photos'
else
  # With the picture on the screen, it was only ended too late.
  echo "FAIL ekho outlives what reads photos (pid '$pid' then '$(adb shell pidof $app | tr -d '\r')')"
  adb logcat -d | grep -E "ekho-pick|$app:pick" | tail -20 || true
  adb shell cat "$files/errors.log" 2> /dev/null | tail -10 || true
  adb shell cat /sdcard/ui.xml | grep -o 'text="[^"]\+"' | head -30 || true
  failed=1
fi

# What ended ekho is in its own log the next time, even a crash in native code.
adb shell kill -SEGV "$(adb shell pidof $app | tr -d '\r')" || true
sleep 5
adb shell am start -W -f 0x10008000 -a android.intent.action.MAIN -c android.intent.category.LAUNCHER \
  "$(adb shell cmd package resolve-activity --brief -c android.intent.category.LAUNCHER $app | tail -1 | tr -d '\r')" > /dev/null
sleep 20
said=$(adb shell cat "$files/errors.log" | tr -d '\r' | grep -A 12 "$app ended.*native crash" || true)
if printf '%s' "$said" | grep -q 'SIGSEGV'; then echo "ok   a crash is told" && printf '%s\n' "$said"; else
  echo 'FAIL a crash is not told'
  adb shell cat "$files/errors.log" | grep -v '    at ' | tail -20
  failed=1
fi
exit $failed
