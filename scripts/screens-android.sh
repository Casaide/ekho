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

# at <words> [<x>]: where it is on the screen, for `press` and `swipe`.
# press <words> [<x>]: what says exactly that, or starts with it; or `x`
# pixels to the left of it, for what says nothing itself.
at() {
  adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1 || true
  adb shell cat /sdcard/ui.xml | python3 -c '
import re, sys
for text, box in re.findall(r"text=\"([^\"]*)\"[^>]*bounds=\"([^\"]*)\"", sys.stdin.read()):
    if text.startswith(sys.argv[1]):
        a, b, c, d = map(int, re.findall(r"\d+", box))
        left = sys.argv[2:]
        print(a - int(left[0]) if left else (a + c) // 2, (b + d) // 2)
        break
' "$@"
}

press() {
  at=$(at "$@")
  if [ -z "$at" ]; then
    echo "nothing says $1" && return
  fi
  adb shell input tap $at
  sleep 4
}

# swipe <words> <shot>: what says that, to the left, slowly enough for a
# picture half way.
swipe() {
  at=$(at "$1")
  if [ -z "$at" ]; then
    echo "nothing says $1" && return
  fi
  adb shell input swipe $at $((${at% *} - 300)) "${at#* }" 6000 &
  sleep 3
  shot "$2"
  wait $!
  sleep 3
}

shot() {
  adb exec-out screencap -p > "$shots/$1.png"
  echo "-----BEGIN $1"
  base64 -w 200 "$shots/$1.png"
  echo "-----END $1"
}

# By their icon at the right, over chats.
settings() {
  tap 365 60
}

# How each way stands, behind the icons at the left; the same tap shuts it.
connections() {
  tap 28 60
}

# Every page by day and by night: the bars of the phone's own, letters, cards.
for theme in day night; do
  start --theme=$theme
  shot "chats-$theme"
  connections
  shot "connections-$theme"
  connections
  press 'Find people'
  shot "find-$theme"
  press Cancel
  press Map
  sleep 3
  shot "map-$theme"
  adb shell input keyevent 4
  press Notes
  shot "notes-$theme"
  adb shell input keyevent 4
  settings
  shot "settings-$theme"
  start --theme=$theme '!a7c3e91f'
  shot "person-$theme"
  press Lena
  shot "card-$theme"
  start --theme=$theme '#hiking'
  shot "room-$theme"
  press '#hiking'
  shot "room-card-$theme"
  start --empty --theme=$theme
  shot "start-$theme"
done
start --first-run
shot welcome
press 'Get started'
sleep 2
shot first-card

# Long last messages, one line of each in the list: as it opens, after a
# search, and back from a chat, with the keyboard up in both. Its coming and
# going measures the rows of a list that fits the screen again without placing
# them. An emulator has keys of its own, so it's asked for the keyboard too.
adb shell settings put secure show_ime_with_hard_keyboard 1
start --long
shot chats-long
press 'Find people'
sleep 2
shot chats-long-searching
press Cancel
shot chats-long-searched
press Tomas
press Message
sleep 2
tap 24 60
shot chats-long-back
adb shell settings put secure show_ime_with_hard_keyboard 0

# Long messages open: every line to the last, however tall Android draws them.
machine=machine:$(sed -n "s/^BOX = '\(.*\)'/\1/p" scripts/demo-state.py)
aiko=nostr:$(sed -n "s/^AIKO = '\(.*\)'/\1/p" scripts/demo-state.py)
start --long "$machine"
shot long-link
start --long "$aiko"
shot long-words

# A message tapped, its details, every reaction, and one swiped to reply.
start '!a7c3e91f'
press 'on the train now'
shot message
press +
shot message-reactions
adb shell input keyevent 4
sleep 2
press 'back in range'
press Details
shot message-details
adb shell input keyevent 4
sleep 2
swipe 'back in range' message-swiping
shot message-swiped

# One that failed, tapped while the keyboard's up, which goes; and answered,
# which brings it back.
adb shell settings put secure show_ime_with_hard_keyboard 1
start --failed '!a7c3e91f'
press Message
shot message-typing
press 'leaving at 9'
shot message-failed
press Reply
shot message-answering
adb shell settings put secure show_ime_with_hard_keyboard 0

start --no-places
press Map
sleep 3
shot map-world
tap 215 270
shot map-closer
# In to provinces, then one of them.
for i in 1 2 3 4 5; do tap 358 139; done
tap 200 230
shot map-close

start --map
press Map
sleep 3
shot map-radios
# Out, until they're one mark.
tap 358 191
tap 358 191
shot map-grouped

# Before anything is typed: a key press leaves touch mode, and Android then
# greys whatever has the focus.
start '!a7c3e91f'
shot person

# Private, and where that changes; then someone with no private way, with
# who can read it, on tapping the lock.
start "nostr:$(printf 'c3%.0s' $(seq 32))"
shot changes
press Message
adb shell input text see%syou%stonight
sleep 2
shot private-typed
start 'irc:jules'
tap 100 60
press Message
adb shell input text thanks
sleep 2
shot not-private-typed

start --asked 'irc:jules'
shot asked
start --direct 'irc:jules'
shot direct
press Allow
press jules
shot direct-details
start 'irc:jules'
press jules
shot ask
# A file to get, one waiting to be got, and sending one.
start --files 'irc:jules'
shot files
press Message 30
press 'Send a file'
shot file-send

start 'radio:private:trail crew'
shot private
press 'trail crew'
shot private-details

start '#hiking'
shot thread
# The options, left of the text.
press Message 30
shot options
press 'Translate to'
shot menu
# Down the list to it.
adb shell input swipe 400 1300 400 1050 600
sleep 2
shot menu-scrolled
press Bulgarian
press Message
adb shell input text see%syou%sat%sthe%shut%stomorrow
sleep 5
# The keyboard away, for the whole box to show.
adb shell input keyevent 4
sleep 60
shot menu-translated

adb shell cat "$files/errors.log" 2> /dev/null | tail -20 || true
