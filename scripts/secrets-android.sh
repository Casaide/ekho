#!/bin/sh
# Secrets behind the screen lock, on a running emulator with a PIN:
#
#   setup    not made if the lock is declined, made once it's given
#   backup   made only with the lock given, and needed before the first
#   opens    one opens with the PIN, and shuts by itself off screen
#   hidden   the window is kept out of screenshots while they're on it
#   copied   pasted at first, and nothing is left to paste after a minute
#   gone     the screen lock taken off, ekho says the key is no longer there
#   back     the key taken from the backup, and the secret opens again
#
#   sh scripts/secrets-android.sh build/ekho.apk
# Needs adb and an emulator image that allows `adb root`.
set -e

apk=$1
app=casa.cassidy.ekho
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
' "$1" "$2"
}

# press <attribute> <pattern>: waits for it to show, ten tries.
press() {
  for _ in $(seq 10); do
    at=$(middle "$1" "$2" | head -1)
    [ -n "$at" ] && adb shell input tap $at && return 0
    sleep 1
  done
  echo "nothing with $1 $2, but:"
  adb shell cat /sdcard/ui.xml | grep -o '\(text\|package\)="[^"]\+"' | sort -u | head -30 || true
  shot stuck
  adb logcat -d | grep -iE "Biometric|Keystore|bare" | cut -c1-250 | tail -40 || true
  return 1
}

# tab <notes|secrets>: the half of the page, whose title says one of them too.
tab() {
  at=$(middle text "^$1\$" | tail -1)
  adb shell input tap $at
  sleep 2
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

pin=4471
adb shell locksettings set-pin $pin

python3 scripts/demo-state.py > "$work/state.json"
adb shell am force-stop $app
adb shell rm -rf "$files"
adb shell mkdir -p "$files"
adb push "$work/state.json" "$files/state.json" > /dev/null
adb shell chown -R "$uid:$uid" "$files"
adb shell restorecon -R "$files" 2> /dev/null || true
adb logcat -c
adb logcat -b crash -c
start() {
  adb shell am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER \
    "$(adb shell cmd package resolve-activity --brief -c android.intent.category.LAUNCHER $app | tail -1 | tr -d '\r')" > /dev/null
}
start
sleep 20

# asked: whether Android's own prompt is over ekho, twenty tries.
asked() {
  for _ in $(seq 20); do
    adb shell dumpsys window windows | grep -q 'BiometricPrompt\|AuthContainer' && return 0
    sleep 1
  done
  echo 'never asked for the lock'
  return 1
}

# Back out of it: the first may only put the keyboard away.
decline() {
  asked
  sleep 2
  shot asked
  for _ in 1 2 3; do
    adb shell input keyevent KEYCODE_BACK
    sleep 2
    adb shell dumpsys window windows | grep -q 'BiometricPrompt\|AuthContainer' || return 0
  done
}

# The PIN, once Android asks for it.
unlock() {
  asked
  sleep 2
  adb shell input text $pin
  adb shell input keyevent 66
  sleep 4
}

secure() {
  adb shell dumpsys window windows | grep -A 12 "Window{.*$app" | grep -c 'SECURE' || true
}

none() {
  if [ -z "$(middle text "$1")" ]; then echo 1; else echo 0; fi
}

vault() {
  adb shell cat "$files/notes.json" | python3 -c 'import json, sys; v = json.load(sys.stdin)["vault"]; print(v and v[sys.argv[1]])' "$1"
}

# The page's icon has no words: it's right of the title.
at=$(middle text 'chats$' | head -1)
adb shell input tap 697 "${at#* }"
sleep 2
check 'not hidden: notes' "$([ "$(secure)" = 0 ] && echo 1 || echo 0)"
shot notes
tab secrets
shot secrets-new
check 'hidden: secrets' "$(secure)"

press text '^lock them with'
decline
check 'setup: declined, not made' "$([ "$(adb shell cat "$files/notes.json" | grep -c '"vault":null')" -gt 0 ] && echo 1 || echo 0)"
press text '^lock them with'
unlock
check 'setup: made' "$(shows '^make a backup$')"
check 'setup: only the locked key is saved' "$([ "$(vault open)" = None ] && echo 1 || echo 0)"

press text '^make a backup$'
press text '^show the words$'
press text '^back up$'
decline
check 'backup: declined, and why' "$(shows 'needs your fingerprint or screen lock')"
check 'backup: its words are hidden again' "$(shows '^show the words$')"
press text '^show the words$'
press text '^back up$'
unlock
check 'backup: made' "$(shows '^saved in your downloads')"
press text '^show the words$'
shows '^hide$' > /dev/null
words=$(adb shell cat /sdcard/ui.xml | grep -oE 'text="([a-z]+ ){11}[a-z]+"' | head -1 | cut -d'"' -f2)
adb shell input keyevent KEYCODE_BACK
sleep 2

press text '^add a secret$'
press text '^name, like'
adb shell input text garage
press text '^the secret$'
adb shell input text sesame
adb shell input keyevent KEYCODE_BACK
sleep 1
press text '^save$'
check 'opens: kept, and shut' "$(shows '^garage$')"
check 'opens: not said' "$(none sesame)"
sleep 5
press text '^tap to open$'
unlock
check 'opens: with the PIN' "$(shows '^sesame$')"
adb shell input keyevent KEYCODE_HOME
sleep 2
start
sleep 2
check 'opens: shut off screen' "$(none '^sesame$')"
press text '^tap to open$'
unlock
press text '^copy$'
sleep 1

tab notes
press text '^write a note$'
adb shell input keyevent 279
check 'copied: pasted' "$(shows '^sesame$')"
for _ in 1 2 3 4 5 6; do adb shell input keyevent 67; done
adb shell input keyevent KEYCODE_HOME
sleep 65
start
sleep 3
press text '^write a note$'
adb shell input keyevent 279
sleep 1
check 'copied: gone after a minute' "$(none sesame)"

adb shell locksettings clear --old $pin
tab secrets
check 'gone: said, and a screen lock is asked for' "$(shows '^set a screen lock again')"
adb shell locksettings set-pin $pin
tab notes
tab secrets
check 'gone: said' "$(shows "isn't on this phone any more")"
check 'gone: a backup is the way back' "$(shows '^get it from a backup$')"

press text '^get it from a backup$'
sleep 5
shot picker
press text '^ekho-backup'
press text '^the words you wrote'
adb shell input text "$(echo "$words" | sed 's/ /%s/g')"
adb shell input keyevent KEYCODE_BACK
sleep 1
shot passphrase
press text '^get the key$'
unlock
check 'back: the key, from the backup' "$(shows '^tap to open$')"
press text '^tap to open$'
unlock
check 'back: the secret opens' "$(shows '^sesame$')"

check 'nothing crashed' "$([ "$(adb logcat -d -b crash | grep -c "$app" || true)" = 0 ] && echo 1 || echo 0)"
if [ $failed = 1 ]; then
  adb logcat -d -b crash | tail -40
  adb logcat -d | grep -iE 'FATAL|Biometric|Keystore|ekho' | cut -c1-250 | tail -60 || true
  adb shell cat "$files/errors.log" | tail -20 || true
fi
exit $failed
