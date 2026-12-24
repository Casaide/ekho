#!/bin/sh
# Swiping chats and messages by touch, on a running emulator, as a thumb does
# it: never level. Android's lists take a finger that goes up or down, so
# nothing but the real thing says whether a swipe is lost to scrolling. Each
# step is checked by where things are on the screen, with pictures between
# lines that say which, as the log is what can be read back.
#
#   sh scripts/swipe-android.sh build/ekho.apk
# Needs adb and an emulator image that allows `adb root`.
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
  adb shell chown -R "$uid:$uid" "$files"
  adb shell restorecon -R "$files" 2> /dev/null || true
  adb shell am start -W -f 0x10008000 -a android.intent.action.MAIN -c android.intent.category.LAUNCHER \
    "$(adb shell cmd package resolve-activity --brief -c android.intent.category.LAUNCHER $app | tail -1 | tr -d '\r')" > /dev/null
  sleep 25
}

shot() {
  adb exec-out screencap -p > "$shots/$1.png"
  echo "-----BEGIN $1"
  base64 -w 200 "$shots/$1.png"
  echo "-----END $1"
}

# where <words>: the left and top of what starts with it, or nothing.
# Asked again while something still moves, when there's nothing to read.
where() {
  adb shell rm -f /sdcard/ui.xml
  for _ in 1 2 3 4 5; do
    adb shell uiautomator dump /sdcard/ui.xml 2>&1 | grep -q 'dumped to' && break
  done
  adb shell cat /sdcard/ui.xml | python3 -c '
import re, sys
for text, box in re.findall(r"text=\"([^\"]*)\"[^>]*bounds=\"([^\"]*)\"", sys.stdin.read()):
    if text.startswith(sys.argv[1]):
        print(*re.findall(r"\d+", box)[:2])
        break
' "$1"
}

# finger <x> <y> <dx> <dy> [<ms>], in pixels.
finger() {
  adb shell input swipe "$1" "$2" $(($1 + $3)) $(($2 + $4)) "${5:-250}"
  sleep 3
}

failed=0
# check <what> <there | gone> <words>
check() {
  at=$(where "$3")
  if { [ "$2" = there ] && [ -n "$at" ]; } || { [ "$2" = gone ] && [ -z "$at" ]; }; then
    echo "ok: $1"
  else
    echo "FAILED: $1"
    failed=1
  fi
}

# row <name>: the middle of a chat's row, by its name.
row() {
  set -- $(where "$1") 0 0
  if [ "$2" = 0 ]; then echo 700 1200; else echo 700 $(($2 + 40)); fi
}

start --look=calm

# Up the list, a little sideways: it scrolls, and no row opens.
before=$(where 'home server' | cut -d' ' -f2)
finger 600 1700 80 -400 400
after=$(where 'home server' | cut -d' ' -f2)
if [ -n "$before" ] && [ "$before" != "$after" ]; then echo 'ok: the list scrolls'; else
  echo "FAILED: the list scrolls ($before, $after)"
  failed=1
fi
check 'and no row opens' gone 'Remove'
finger 600 900 -60 900 400

# Left, drifting down and then up, quicker each time.
for way in '-300 200 400' '-300 -240 250' '-260 260 150'; do
  finger $(row 'home server') $way
  check "left by $way opens it" there 'Remove'
  # A tap on it shuts it.
  finger 250 "$(row 'home server' | cut -d' ' -f2)" 0 0 50
  check 'a tap shuts it' gone 'Remove'
done

finger $(row 'home server') -300 120
shot swipe-left
# Held half way, to see it: right, then far left.
at=$(row 'Lena')
finger 250 "$(row 'home server' | cut -d' ' -f2)" 0 0 50
adb shell input swipe 300 "${at#* }" 560 $((${at#* } + 60)) 6000 &
sleep 5
shot swipe-right-held
wait $!
sleep 3
shot swipe-right-after

# Open, its name is off the screen: where the row is, from before.
at=$(row 'Lena')
finger $at -300 150
finger 1000 "${at#* }" 0 0 50
check 'a tap on remove takes it off the list' there 'Undo'
shot swipe-removed

# A long one, all the way across.
start --look=signal
at=$(row 'Lena')
adb shell input swipe 1000 "${at#* }" 100 $((${at#* } + 200)) 6000 &
sleep 5
shot swipe-far-held
wait $!
sleep 2
check 'a long swipe takes it off by itself' there 'undo'

# A message, slanted, to reply.
start --look=calm '!a7c3e91f'
set -- $(where 'back in range')
finger $(($1 + 200)) $(($2 + 20)) -270 200
check 'a slanted swipe on a message replies to it' there 'Cancel'
shot swipe-reply

exit $failed
