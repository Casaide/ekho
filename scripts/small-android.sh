#!/bin/sh
# ekho on small phones, on a running emulator: a usual one with three buttons
# along the bottom, a short narrow one, and the first with the display and the
# text set bigger, each with the keyboard up too. Pictures between lines that
# say which, as the log is what can be read back.
#
#   sh scripts/small-android.sh build/ekho.apk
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
# An emulator says it has buttons of its own, so Android draws none: said
# otherwise, and Android's own part started again.
adb shell setprop qemu.hw.mainkeys 0
adb shell setprop sys.boot_completed 0
adb shell stop
adb shell start
until [ "$(adb shell getprop sys.boot_completed 2> /dev/null | tr -d '\r')" = 1 ]; do sleep 2; done
sleep 60
adb install -r "$apk"
for permission in BLUETOOTH_CONNECT BLUETOOTH_SCAN BLUETOOTH_ADVERTISE POST_NOTIFICATIONS; do
  adb shell pm grant $app android.permission.$permission
done
adb shell dumpsys deviceidle whitelist +$app > /dev/null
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

# press <words>: what starts with that.
press() {
  # Asked again while something still moves, when there's nothing to read.
  adb shell rm -f /sdcard/ui.xml
  for _ in 1 2 3 4 5; do
    adb shell uiautomator dump /sdcard/ui.xml 2>&1 | grep -q 'dumped to' && break
  done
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
  sleep 4
}

# The screen's bottom, as Android has it: the bar's height and where ekho ends.
adb_insets() {
  adb shell dumpsys window displays | grep -m 3 -iE 'navigationBars|mStable|cur=' || true
}

# A phone: <name> <pixels> <density> <text size>.
phone() {
  adb shell wm size "$2"
  adb shell wm density "$3"
  adb shell settings put system font_scale "$4"
  sleep 5
  adb_insets
  for look in calm signal; do
    start --look=$look
    shot "$1-chats-$look"
    press Lena
    shot "$1-chat-$look"
    press "$([ $look = calm ] && echo Message || echo message)"
    shot "$1-keyboard-$look"
    start --look=$look '!a7c3e91f'
    press Lena
    shot "$1-person-$look"
  done
  start --first-run
  shot "$1-first-run"
}

# An emulator has keys of its own, so it's asked for the keyboard too.
adb shell settings put secure show_ime_with_hard_keyboard 1
# Only that one: with the gesture bar's on too, Android says the bar is lower
# than it is.
adb shell cmd overlay enable-exclusive --category com.android.internal.systemui.navbar.threebutton
sleep 5

phone usual 720x1480 320 1.0
phone short 720x1280 360 1.0
phone bigger 720x1480 360 1.3
