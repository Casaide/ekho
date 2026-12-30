#!/bin/sh
# Messages while ekho is closed: on a running emulator, with a fake relay on
# the host (scripts/fake-relay.cjs, reached as 10.0.2.2), check that the
# listener tells of a direct message after each way ekho goes away, and
# keeps quiet while ekho runs:
#
#   open        ekho running: nothing told (ekho tells of its own)
#   data        ekho's own data while closed (a profile): no word
#   swiped      swiped from recents: ekho's process ends, the listener's not,
#               and a saved contact's message is told with their name
#   conversation  as ekho itself tells it: its channel, their conversation
#   file        a photo a contact offers is told, in their conversation
#   stranger    someone not added: nothing told
#   reopened    opening ekho clears it
#   replayed    a relay drops and sends its 70 stored again: nothing told
#   reconnected then a new one is
#   asleep      the phone idle (Doze, forced): still told
#   rebooted    after a restart of the phone
#   updated     after the APK is installed again
#   tapped-closed  the friend's notification from then, tapped, starts ekho
#               in their chat
#   tapped      ekho off screen, left on another chat: a tap on its message's
#               notification opens the one who wrote, as Android didn't fold
#               it with the lasting one (its tap would only open ekho)
#   back        ekho off screen, the phone without a network for a while: once
#               it's back, what was sent meanwhile is told soon after
#   force-stop  stopped from settings: Android starts nothing of it again,
#               so nothing is told (expected, said, not a failure)
#
#   sh scripts/listen-android.sh build/ekho.apk
# Needs adb, node, and an emulator image that allows `adb root`.
set -e

apk=$1
app=casa.cassidy.ekho
files=/data/data/$app/files
port=7777
relay=http://127.0.0.1:$port
# notificationId('friend') in lib/notifier.ts, and ListenService.STRANGER_ID
told_id=708150742
stranger_id=1701537908

node scripts/fake-relay.cjs $port > /tmp/fake-relay.log 2>&1 &
relay_pid=$!
trap 'kill $relay_pid 2> /dev/null || true' EXIT

rooted() {
  adb root > /dev/null
  for _ in $(seq 30); do
    [ "$(adb shell id -u 2> /dev/null | tr -d '\r')" = 0 ] && break
    sleep 1
  done
  return 0
}

booted() {
  adb wait-for-device
  for _ in $(seq 120); do
    [ "$(adb shell getprop sys.boot_completed 2> /dev/null | tr -d '\r')" = 1 ] && break
    sleep 2
  done
  rooted
}

launch() {
  adb shell am start -W -f 0x10008000 -a android.intent.action.MAIN -c android.intent.category.LAUNCHER \
    "$(adb shell cmd package resolve-activity --brief -c android.intent.category.LAUNCHER $app | tail -1 | tr -d '\r')" > /dev/null || true
}

main_pid() {
  adb shell pidof $app 2> /dev/null | tr -d '\r' || true
}

listener_pid() {
  adb shell pidof $app:listen 2> /dev/null | tr -d '\r' || true
}

told() {
  adb shell dumpsys notification --noredact | grep "pkg=$app" | grep -c "id=${1:-$told_id}" || true
}

# ekho's lasting notifications: its service's and the listener's share one,
# so exactly one whatever runs. Not counting what's told, or "ekho stopped".
lasting() {
  adb shell dumpsys notification --noredact | grep "NotificationRecord" | grep "pkg=$app " |
    grep -v -e "id=$told_id " -e "id=$stranger_id " -e "id=1701537904 " -e "tag=ranker_group" | grep -c . || true
}

one() {
  got=$(lasting)
  if [ "$got" = 1 ]; then
    echo "ok   one lasting notification ($1)"
  else
    echo "FAIL one lasting notification ($1): $got"
    adb shell dumpsys notification --noredact | grep "NotificationRecord" | grep "pkg=$app " || true
    failed=1
  fi
}

# The title of what's told: the friend's name.
titled() {
  adb shell dumpsys notification --noredact | grep -A60 "id=$told_id" |
    grep -c "android.title=String (Friend)" || true
}

# One wrap to every subscriber, again every 5 seconds until it's told, for
# up to a minute: a subscription from before a reboot may linger on the
# relay until its socket times out, and the listener takes a moment to
# connect again.
wrap() {
  for _ in $(seq 12); do
    curl -s -X POST $relay/wrap > /dev/null
    sleep 5
    [ "$(told)" -gt 0 ] && break
  done
  return 0
}

# Where on screen something starting with these words is.
shows() {
  adb shell rm -f /sdcard/ui.xml
  adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1 || true
  adb shell cat /sdcard/ui.xml | python3 -c '
import re, sys
for text, box in re.findall(r"text=\"([^\"]*)\"[^>]*bounds=\"([^\"]*)\"", sys.stdin.read()):
    if text.startswith(sys.argv[1]):
        a, b, c, d = map(int, re.findall(r"\d+", box))
        print((a + c) // 2, (b + d) // 2)
        break
' "$1"
}

# tapped <name> <words>: the friend's notification, tapped, opens their chat.
tapped() {
  if adb shell dumpsys notification --noredact | grep "pkg=$app " | grep -q "tag=ranker_group"; then
    echo "note $1: Android folded notifications together"
  fi
  # Not while it still drops down over the screen: it moves as that ends.
  sleep 10
  adb shell cmd statusbar expand-notifications
  sleep 4
  at=$(shows Friend)
  [ -z "$at" ] || adb shell input tap $at
  sleep 20
  # Only a page within ekho has the arrow back.
  if [ -n "$at" ] && [ -n "$(shows "$2")" ] && [ -n "$(shows ‹)" ]; then
    echo "ok   $1 (opened the chat)"
  else
    echo "FAIL $1: the chat isn't open (notification at '$at', ekho pid '$(main_pid)')"
    adb shell dumpsys notification --noredact | grep "NotificationRecord" | grep "pkg=$app " || true
    adb shell cat /sdcard/ui.xml | grep -o 'text="[^"]\+"' | head -40 || true
    failed=1
  fi
  adb shell cmd statusbar collapse
}

failed=0
check() {
  name=$1
  want=$2
  got=$(told "$3")
  [ "$got" -gt 0 ] && got=1
  if [ "$got" = "$want" ]; then
    echo "ok   $name (listener pid '$(listener_pid)', ekho pid '$(main_pid)')"
  else
    echo "FAIL $name: told $got, wanted $want (listener pid '$(listener_pid)', ekho pid '$(main_pid)')"
    adb logcat -d | grep -E 'ekho-listen|ListenService|ForegroundService|AndroidRuntime' | tail -30 || true
    failed=1
  fi
}

rooted
adb install -r "$apk"
for permission in BLUETOOTH_CONNECT BLUETOOTH_SCAN BLUETOOTH_ADVERTISE POST_NOTIFICATIONS; do
  adb shell pm grant $app android.permission.$permission
done
# Left out of battery saving, as ekho asks.
adb shell dumpsys deviceidle whitelist +$app > /dev/null

for _ in $(seq 10); do
  friend=$(curl -s $relay/friend || true)
  [ -n "$friend" ] && break
  sleep 1
done
state=$(mktemp)
python3 scripts/demo-state.py | python3 -c "
import json, sys
s = json.load(sys.stdin)
s['setup'].update({'irc': False, 'lora': False, 'nostr': True, 'relays': ['ws://10.0.2.2:$port'], 'ntfy': [], 'places': []})
# The relay's friend, saved: told by name.
friend = dict(next(c for c in s['messenger']['contacts'] if not c['channel']))
friend.update({'id': 'friend', 'name': 'Friend', 'alias': None, 'nodes': [], 'nicks': [], 'nostr': ['$friend'], 'ble': [], 'conversations': [], 'channel': False, 'places': [], 'placeNames': {}, 'saved': True, 'verified': 1, 'proofs': [{'path': 'nostr', 'key': '$friend', 'how': 'met', 'since': 1}]})
s['messenger']['contacts'].append(friend)
s['messenger']['threads']['friend'] = []
json.dump(s, sys.stdout)
" > "$state"
adb shell am force-stop $app
adb shell rm -rf "$files"
adb shell mkdir -p "$files"
adb push "$state" "$files/state.json" > /dev/null
uid=$(adb shell stat -c %u "/data/data/$app" | tr -d '\r')
adb shell chown -R "$uid:$uid" "$files"
adb shell restorecon -R "$files" 2> /dev/null || true
rm "$state"
adb logcat -c

launch
sleep 40
wrap
check open 0
one open

# Swiped away: recents, then the card flung up.
# ekho's process may come back at once, started again by its own service
# with no runtime in it: a new pid is a swipe that worked.
# Tried again when it's still there, as recents can be slow to open and the
# fling lands on what's under it; one more than that is a failure.
swipe() {
  before=$(main_pid)
  size=$(adb shell wm size | tail -1 | sed 's/.*: //' | tr -d '\r')
  w=${size%x*}
  h=${size#*x}
  for _ in 1 2 3; do
    adb shell input keyevent KEYCODE_APP_SWITCH
    sleep 3
    adb shell input swipe $((w / 2)) $((h / 2)) $((w / 2)) $((h / 10)) 150
    sleep 5
    adb shell input keyevent KEYCODE_HOME
    if [ -z "$before" ] || [ "$(main_pid)" != "$before" ]; then return 0; fi
    echo "still running, swiped again"
    sleep 2
  done
  echo "FAIL $1: couldn't swipe ekho away here (still running), not ekho's fault"
  failed=1
}

swipe swiped
# ekho's own data (a profile, a key notice) first: never a "New message".
for _ in $(seq 3); do
  curl -s -X POST $relay/data > /dev/null
  sleep 5
done
check data 0
wrap
check swiped 1
one swiped
if [ "$(titled)" -gt 0 ]; then
  echo "ok   named (told as from Friend)"
else
  echo "FAIL named: not told as from Friend"
  adb shell dumpsys notification --noredact | grep -A3 "id=$told_id" | head -20 || true
  failed=1
fi
# As ekho shows it, so what the user chose for this person holds: on ekho's
# own channel, and as their conversation.
record=$(adb shell dumpsys notification --noredact |
  awk "/NotificationRecord\(/ { on = /id=$told_id / } on" || true)
if echo "$record" | grep -q "channel=messages shortcut=friend " &&
  ! echo "$record" | grep -q "found valid? false"; then
  echo "ok   conversation (ekho's channel, the friend's conversation)"
else
  echo "FAIL conversation: not told as ekho tells it"
  echo "$record" | grep -i -E "channel|shortcut" | head -20 || true
  failed=1
fi
curl -s -X POST $relay/file > /dev/null
sleep 10
if adb shell dumpsys notification --noredact | grep -A60 "id=$told_id " | grep -q "wants to send you a photo"; then
  echo "ok   file (the friend's photo is told)"
else
  echo "FAIL file: the friend's photo isn't told"
  failed=1
fi
curl -s -X POST $relay/stranger > /dev/null
sleep 10
check stranger 0 $stranger_id
if adb shell dumpsys notification --noredact | grep -A40 "id=$stranger_id" | grep -q "hello"; then
  echo "FAIL stranger: their words were shown"
  failed=1
fi

launch
sleep 15
check reopened 0

# 70 taken while ekho is open, in two halves a minute apart (more than 60 a
# minute is a flood). Then the relay drops the connection: on the next it
# sends all 70 again before its EOSE, which mustn't count as new or silence
# it, and a new one after that is told.
curl -s -X POST "$relay/wrap?n=35" > /dev/null
sleep 61
curl -s -X POST "$relay/wrap?n=35" > /dev/null
sleep 5
swipe reconnected
curl -s -X POST $relay/drop > /dev/null
sleep 15
check replayed 0
wrap
check reconnected 1

launch
sleep 15

swipe asleep
adb shell dumpsys battery unplug
adb shell dumpsys deviceidle force-idle > /dev/null
sleep 5
wrap
check asleep 1
adb shell dumpsys deviceidle unforce > /dev/null
adb shell dumpsys battery reset

adb reboot
booted
sleep 30
wrap
check rebooted 1
one rebooted

launch
sleep 15
adb shell input keyevent KEYCODE_HOME
adb install -r "$apk"
sleep 20
wrap
check updated 1

# Closed by the install, with only the friend's notification up.
tapped tapped-closed hello
adb shell input keyevent KEYCODE_BACK
sleep 5

# Left on another chat, then off screen.
at=$(shows Lena)
if [ -n "$at" ]; then
  adb shell input tap $at
else
  echo "FAIL tapped: couldn't open another chat first"
  failed=1
fi
sleep 5
adb shell input keyevent KEYCODE_HOME
sleep 5
curl -s -X POST "$relay/wrap?text=See%20you%20at%20seven" > /dev/null
sleep 8
tapped tapped 'See you at seven'

# Long enough without one that ekho waits a minute between its tries, and back
# early in that minute.
adb shell svc power stayon true
adb shell input keyevent KEYCODE_HOME
sleep 5
check before-back 0
adb shell svc wifi disable
adb shell svc data disable
sleep 35
curl -s -X POST $relay/drop > /dev/null
curl -s -X POST $relay/missed > /dev/null
adb shell svc wifi enable
adb shell svc data enable
for _ in $(seq 10); do
  sleep 2
  [ "$(told)" -gt 0 ] && break
done
check back 1

adb shell am force-stop $app
sleep 3
adb shell cmd notification cancel_all $app 2> /dev/null || true
wrap
got=$(told)
echo "note force-stop: told $got, listener pid '$(listener_pid)' (Android starts nothing of a force-stopped app until it's opened)"

exit $failed
