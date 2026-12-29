#!/bin/sh
# Voice notes on a running emulator, whose microphone hears nothing:
#
#   asked    the microphone is asked for on the first press, not before
#   sent     held for three seconds and let go, it's in the chat as a file
#   away     slid away, nothing is left of it: from the edge of the screen, where
#            Android's own swipe back begins, from further in, and after a while
#   tapped   a short tap keeps recording, and SEND ends it
#   left     ekho gone from the screen, it stops and waits by the box
#   played   one plays, and ekho is still there after
#
#   sh scripts/voice-android.sh build/ekho.apk
# Needs adb and an emulator image that allows `adb root`. The emulator can't
# lock files, so what's sent there ends "couldn't read the file".
set -e

apk=$1
app=casa.cassidy.ekho.look
files=/data/data/$app/files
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

# With a direct connection agreed to, or what that means is said first.
python3 scripts/demo-state.py --files irc:jules | python3 -c '
import json, sys
state = json.load(sys.stdin)
for contact in state["messenger"]["contacts"]:
    if contact["id"] == "irc:jules":
        contact["direct"] = {
            "on": True, "no": 0, "sent": 0, "seen": 0, "owed": False, "has": None, "theirs": None,
            "said": {"on": True, "key": None, "by": None, "at": 1, "wish": 1},
        }
json.dump(state, sys.stdout)
' > "$work/state.json"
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

# How many recordings there are, whole or not.
notes() {
  adb shell ls "$files/voice" 2> /dev/null | tr -d '\r' | grep -c m4a || true
}

granted() {
  adb shell dumpsys package $app | grep -c 'RECORD_AUDIO: granted=true' || true
}

# The microphone has no words: it's right of the message box's own.
find_mic() {
  for _ in $(seq 10); do
    at=$(middle text '^message$')
    [ -n "$at" ] && y=${at#* } && return 0
    sleep 1
  done
  echo "no message box"
}

# hold <milliseconds> [to where, across]
hold() {
  adb shell input swipe 998 "$y" "${2:-998}" "$y" "$1"
}

find_mic
shot voice-before
if [ "$(granted)" = 0 ]; then echo 'ok   asked: not before'; else echo 'FAIL asked: before'; failed=1; fi
hold 600
sleep 3
shot voice-asked
press text '^(While using the app|WHILE USING THE APP|Only this time)$' || failed=1
sleep 3
check 'asked: and given' "$(granted)"
if [ "$(notes)" = 0 ]; then echo 'ok   asked: nothing recorded meanwhile'; else echo 'FAIL asked: recorded'; failed=1; fi

find_mic
hold 3500 &
sleep 2
shot voice-holding
wait $!
sleep 4
shot voice-sent
check 'sent: a recording' "$(notes)"
check 'sent: in the chat' "$(shows '^0:0[2-4]$')"
adb shell ls -l "$files/voice" || true
note=$(adb shell ls "$files/voice" | tr -d '\r' | head -1)
adb exec-out cat "$files/voice/$note" > "$work/note.m4a"
if command -v ffprobe > /dev/null; then ffprobe -v error -show_entries stream=codec_name,sample_rate,channels,duration -of csv "$work/note.m4a" || true; fi
check 'sent: as mp4' "$(head -c 12 "$work/note.m4a" | grep -ac ftyp || true)"

# How many are being recorded, or wait to be sent.
fresh() {
  adb shell ls "$files/voice" 2> /dev/null | tr -d '\r' | grep -c '\.new' || true
}

before=$(notes)
# gone <what>: nothing recorded is left, and the next starts from nothing.
gone() {
  sleep 2
  if [ "$(notes)" = "$before" ] && [ "$(fresh)" = 0 ]; then echo "ok   away: $1"; else
    echo "FAIL away: $1"
    shot "voice-away-$1"
    failed=1
    # Out of the way of what comes next.
    adb shell input tap 998 "$y"
    sleep 3
    before=$(notes)
  fi
}

# With no swipe back, there's nothing to take the finger.
check 'away: with swipes to go back' "$([ "$(adb shell settings get secure navigation_mode | tr -d '\r')" = 2 ] && echo 1 || echo 0)"
find_mic
hold 2500 300 &
sleep 1
shot voice-sliding
wait $!
gone edge
find_mic
adb shell input swipe 955 "$y" 300 "$y" 1500
gone inside
find_mic
adb shell "input motionevent DOWN 998 $y; sleep 2; for x in 950 900 800 700 600 500 400; do input motionevent MOVE \$x $y; done; input motionevent UP 400 $y"
gone later

find_mic
adb shell input tap 998 "$y"
sleep 3
shot voice-tapped
# What's on screen can't be read while it counts: SEND is where the microphone was.
check 'tapped: recording' "$(fresh)"
adb shell input tap 998 "$y"
sleep 3
check 'tapped: one more' "$([ "$(notes)" -gt "$before" ] && echo 1 || echo 0)"

find_mic
adb shell input tap 998 "$y"
sleep 2
adb shell input keyevent KEYCODE_HOME
sleep 3
recording=$(adb shell dumpsys audio | grep -c "pack:$app.*active" || true)
echo "still recording, by Android: $recording"
adb shell am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER \
  "$(adb shell cmd package resolve-activity --brief -c android.intent.category.LAUNCHER $app | tail -1 | tr -d '\r')" > /dev/null
sleep 4
shot voice-left
check 'left: it waits, not sent' "$(shows '^SEND|^Send$')"

# Play is left of a note's length.
at=$(middle text '^0:0[2-4]$')
echo "a note's length is at $at"
if [ -n "$at" ]; then
  adb shell input tap $((${at%% *} - 110)) $((${at#* } - 25))
  sleep 1
  shot voice-played
  sleep 4
fi
check 'played: ekho is up' "$(adb shell pidof $app | grep -c . || true)"
adb logcat -d | grep -iE 'ekho|MediaPlayer|MediaCodec' | grep -iE 'error|exception|voice' | tail -20 || true

if [ "$(adb logcat -d -b crash | grep -c "$app" || true)" != 0 ]; then
  adb logcat -d -b crash | tail -40
  failed=1
fi
errors=$(adb shell cat "$files/errors.log" 2> /dev/null | tr -d '\r' || true)
printf '%s\n' "$errors" | tail -20
if printf '%s\n' "$errors" | grep -iE 'voice'; then failed=1; fi
exit $failed
