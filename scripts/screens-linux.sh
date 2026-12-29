#!/bin/sh
# Every screenshot from the real app with demo data (scripts/demo-state.py),
# rendered under Xvfb at twice the pixel density: the README's in
# docs/screenshots/, the Play listing's in store/play/ (no taller than twice
# their width, as Play asks). ekho is online in them, to a made-up radio and
# servers (docs/screenshots/world.py). Needs Linux with libwebkitgtk-6.0-4,
# xvfb, xdotool, imagemagick and a C compiler, after npm install, as root (for
# the radio's /dev/ttyACM0). Node 22.18 or later draws the link's card, and with
# playwright it frames the listing's own pictures.
# In calm, the look ekho starts in, but for the pictures that show signal; in
# Roboto, as a phone draws it (Ubuntu's fonts-roboto-unhinted).
#
#   sudo sh scripts/screens-linux.sh                  every one, about four minutes
#   sudo sh scripts/screens-linux.sh phone-map 3-set  those with these in their names
#
# With MASTER_CONTROL=<its folder, installed>, curl and Bare (npm i -g bare) a
# room's controls too, from a made-up one (scripts/room-trial): without, as it was.
#
# Taps are by position, so a new row on a screen can send a later picture to
# the wrong one with no error: look at each after a run.
set -e

if [ -z "$WORKER" ]; then
  npx bare-build app.ts \
    --host linux-x64 \
    --runtime bare-native/runtime \
    --defer bare-navigation-android \
    --defer bare-notifications-android \
    --defer bare-foreground-service-android \
    --defer bare-capabilities-android \
    --defer bare-hold-touch-android \
    --defer bare-open-url-android \
    --defer bare-notifications-darwin \
    --defer bare-open-url-darwin \
    --defer bare-pick-image-android \
    --defer bare-secret-lock-android \
    --defer bare-files-android \
    --defer bare-unifiedpush-android \
    --defer bare-play-update-android \
    --defer bare-pick-image-darwin \
    --defer bare-pick-file-darwin \
    --defer bare-voice-android \
    --defer bare-voice-darwin \
    --name ekho \
    --identifier casa.cassidy.ekho \
    --out build/linux

  # Four at a time, each with a network and a /dev of its own, for a world of
  # its own; what more than one makes a part of is put together here after.
  WORKERS=4 PARTS=$(mktemp -d)
  export WORKERS PARTS
  trap 'rm -rf --one-file-system "$PARTS"' EXIT
  trap 'kill $workers 2> /dev/null; exit 1' INT TERM HUP
  workers=
  for WORKER in $(seq $WORKERS); do
    WORKER=$WORKER unshare --mount --net sh "$0" "$@" &
    workers="$workers $!"
  done
  for worker in $workers; do wait "$worker" || failed=1; done
  [ -z "$failed" ] || exit 1

  # Each step of the first run, side by side.
  if [ "$(ls "$PARTS" | grep -c png)" = 6 ]; then
    montage "$PARTS"/*.png -tile 3x2 -geometry +0+0 -resize 50% -depth 8 docs/screenshots/onboarding.png
  fi
  # The listing's own, each in a frame under a few words, where there's a browser.
  if [ -n "$(command -v node)" ] && node -e "require('playwright')" 2> /dev/null; then
    node docs/screenshots/listing.cjs
  else
    echo 'no playwright: store/play/listing/ is as it was'
  fi
  exit
fi

app=$PWD/build/linux/ekho.AppDir/usr/bin/ekho
home=$(mktemp -d)
world= pid= xvfb= room=
trap 'kill $world $pid $xvfb $room 2> /dev/null || true; rm -rf "$home"' EXIT
trap 'exit 1' INT TERM HUP
# Apart from what's cleaned up here, as the system's own is bound in it.
dev=$PARTS/dev$WORKER
mkdir "$dev"
mount -t tmpfs tmpfs "$dev"
cp -a /dev/null /dev/zero /dev/full /dev/random /dev/urandom /dev/tty /dev/fd /dev/ptmx "$dev"
mkdir "$dev/pts" "$dev/shm"
mount --bind /dev/pts "$dev/pts"
mount --rbind "$dev" /dev
ip link set lo up
cc -shared -fPIC -o "$home/world.so" docs/screenshots/world.c -ldl
python3 docs/screenshots/world.py &
world=$!
sleep 1
# Gone already, it said why: no pictures of ekho offline instead.
kill -0 $world
mkdir -p "$home/.config/gtk-4.0" "$home/.config/fontconfig" store/play
echo '<fontconfig><match><test name="family"><string>sans-serif</string></test><edit name="family" mode="prepend" binding="strong"><string>Roboto</string></edit></match></fontconfig>' \
  > "$home/.config/fontconfig/fonts.conf"
# GTK rings a focused field in its own blue, which no phone draws: off, so
# the shots look like the app. Its box of several lines is white too.
echo 'textview, textview text { background: none; } entry:focus-within, entry:focus, text:focus, textview:focus { outline: none; box-shadow: none; }' \
  > "$home/.config/gtk-4.0/gtk.css"
scale=2
display=:$((98 + WORKER))
shots=0
only="$*"

# wanted <file>: all are, unless some were named.
wanted() {
  [ -n "$only" ] || return 0
  for name in $only; do
    case $1 in *"$name"*) return 0 ;; esac
  done
  return 1
}

# shot <file> <width>x<height> <taps> <demo-state args> [app args]: taps
# are "x,y ..." in the app's own points, made in order once it's up;
# type:some_words types them, scroll goes down to the end.
shot() {
  file=$1 size=$2 taps=$3 state=$4
  shift 4
  # Each worker makes its share of them.
  case $file in
    "$PARTS"/*) wanted docs/screenshots/onboarding.png || return 0 ;;
    *) wanted "$file" || return 0 ;;
  esac
  shots=$((shots + 1))
  [ $((shots % WORKERS)) = $((WORKER - 1)) ] || return 0
  # Online, but for what's to show how it is with no radio.
  case $state in
    *--first-run* | *--no-places*) ;;
    *) state="$state --online" ;;
  esac
  # As ekho starts, unless the shot says.
  case $state in
    *--look=* | *--first-run*) ;;
    *) state="$state --look=calm --theme=lumen" ;;
  esac
  w=${size%x*} h=${size#*x}
  # Nothing from the shot before. What's shared in the private channel, its
  # picture and cards (which show for 60 days from when they were made), and a
  # profile.
  rm -rf "$home/.ekho"
  mkdir "$home/.ekho"
  cp scripts/demo-rooms.json "$home/.ekho/rooms.json"
  cp scripts/demo-profiles.json "$home/.ekho/profiles.json"
  python3 scripts/demo-state.py $state > "$home/.ekho/state.json"
  mkdir -p "$home/.ekho/files"
  python3 scripts/demo-state.py $state --records > "$home/.ekho/files/files.json"
  # The photos in a chat, as ekho keeps its copies (lib/photos.ts).
  case $state in
    *--photos*)
      mkdir "$home/.ekho/photos"
      convert docs/screenshots/demo-hut.jpg -modulate 85,60 -crop 336x336+150+0 +repage "$home/square.jpg"
      for photo in in-$(printf '3%.0s' $(seq 32)):demo-hut.jpg:640x336 out-$(printf '4%.0s' $(seq 32)):square.jpg:336x336; do
        key=${photo%%:*} rest=${photo#*:}
        from=docs/screenshots/${rest%:*}
        [ -f "$from" ] || from=$home/${rest%:*}
        cp "$from" "$home/.ekho/photos/$key.jpg"
        cp "$from" "$home/.ekho/photos/$key-${rest#*:}.jpg"
      done
      ;;
    # The same picture seven times, each cut and lit another way.
    *--shared*)
      mkdir "$home/.ekho/photos"
      for n in 0 1 2 3 4 5 6; do
        photo=$home/.ekho/photos/in-$(printf "$n%.0s" $(seq 32))
        convert docs/screenshots/demo-hut.jpg -modulate $((75 + n * 8)),$((130 - n * 15)),$((100 + n * 6)) \
          -crop $((336 - n * 20))x$((336 - n * 20))+$((n * 45))+$((n * 10)) +repage -resize 336x336! "$photo.jpg"
        cp "$photo.jpg" "$photo-336x336.jpg"
      done
      ;;
  esac
  case $state in *--link* | *--shared* | *trail-weather*) node docs/screenshots/previews.ts "$home/.ekho" ;; esac
  # As much on the disk as months of use: photos, previews and a language.
  case $state in *--left*)
    mkdir -p "$home/.ekho/models/bg-en" "$home/.ekho/previews"
    for photo in "$home"/.ekho/photos/*.jpg; do head -c 1300000 /dev/zero >> "$photo"; done
    head -c 9600000 /dev/zero > "$home/.ekho/previews/1.jpg"
    head -c 31000000 /dev/zero > "$home/.ekho/models/bg-en/model.bin"
    ;;
  esac
  Xvfb $display -screen 0 $((w * scale + 200))x$((h * scale + 200))x24 > /dev/null 2>&1 &
  xvfb=$!
  sleep 1
  LD_PRELOAD=$home/world.so DISPLAY=$display GDK_SCALE=$scale HOME=$home DBUS_SESSION_BUS_ADDRESS=disabled: "$app" -- --size=$size "$@" > /dev/null 2>&1 &
  pid=$!
  sleep 10
  for c in $taps; do
    case $c in
      type:*) DISPLAY=$display xdotool type --delay 40 "$(echo "${c#type:}" | tr _ ' ')" ;;
      scroll) DISPLAY=$display xdotool mousemove $((w * scale / 2)) $((h * scale / 2)) click --repeat 30 --delay 20 5 ;;
      let-in) curl -s -X POST http://127.0.0.1:9081/approve > /dev/null ;;
      *) DISPLAY=$display xdotool mousemove $((${c%,*} * scale)) $((${c#*,} * scale)) click 1 ;;
    esac
    sleep 2
  done
  DISPLAY=$display xdotool mousemove $((w * scale + 150)) $((h * scale + 150))
  sleep 1
  DISPLAY=$display import -window root -crop $((w * scale))x$((h * scale))+0+0 +repage "$file"
  kill $pid $xvfb
  wait $pid $xvfb 2> /dev/null || true
  pid= xvfb=
  echo "$file"
}

translations=--translations=$PWD/scripts/demo-translations.json

# Every picture is in calm's blue but where it says otherwise.
shot docs/screenshots/phone-chats.png 390x844 '' ''
shot docs/screenshots/phone-feed.png 390x844 '' http://ntfy.example.net:7777/trail-weather
shot docs/screenshots/phone-settings.png 390x844 362,28 ''
# Notes to yourself, written there and then.
shot docs/screenshots/phone-notes.png 390x844 "278,28 150,815 type:Hut_stove:_open_the_damper_before_lighting_it 340,815 150,815 type:Antenna_is_868_MHz,_5_dBi._Spare_in_the_loft 340,815 150,815 type:Ask_Lena_about_the_solar_controller 340,815" ''
# One tapped, and who could read it in each chat it could go to.
shot docs/screenshots/phone-notes-note.png 390x844 "278,28 150,815 type:Hut_stove:_open_the_damper_before_lighting_it 340,815 240,107" ''
shot docs/screenshots/phone-notes-share.png 390x844 "278,28 150,815 type:Hut_stove:_open_the_damper_before_lighting_it 340,815 240,107 287,176" ''
# Where they're kept, with a relay picked to copy them to.
shot docs/screenshots/phone-notes-info.png 390x844 '278,28 352,28 195,224' ''
shot docs/screenshots/phone-map.png 390x844 '320,28' '--map'
shot docs/screenshots/phone-map-areas.png 390x844 '320,28 356,145 200,250' '--map'
shot docs/screenshots/phone-map-world.png 390x844 '320,28' '--no-places'
shot docs/screenshots/phone-thread.png 390x844 '' '!a7c3e91f'
# The same with the last message failed.
shot docs/screenshots/phone-failed.png 390x844 '' '!a7c3e91f --failed'
# A machine that asks, and is answered.
shot docs/screenshots/phone-machine.png 390x844 '' machine:2f8bde4d1a07209355b4a7250a5c5128e88b84bddc619ab7cba8d569b240efe4
# Who can read a message by radio, on tapping the lock.
shot docs/screenshots/phone-radio-private.png 390x844 '306,30' '!a7c3e91f'
# The radio, and its code for others to scan.
shot docs/screenshots/phone-radio.png 390x844 '362,28 100,330' ''
shot docs/screenshots/phone-radio-share.png 390x844 '362,28 100,330 45,293' ''
# Private ways and one that isn't: the lines where that changes, and who can
# read it, on tapping the lock.
anna=nostr:$(printf 'c3%.0s' $(seq 32))
shot docs/screenshots/phone-private.png 390x844 '150,815 type:see_you_tonight' "$anna"
shot docs/screenshots/phone-not-private.png 390x844 '306,30 150,815 type:thanks,_nice_node' 'irc:jules'
# Asked by someone from IRC to connect.
shot docs/screenshots/phone-connect.png 390x844 '' '--asked irc:jules'
# A radio's link in a chat, and whose it is on tapping its card.
shot docs/screenshots/phone-radio-link.png 390x844 '100,408' '--radio-link irc:jules'
# A private radio channel sent in a chat, and one just made, to hand on.
aiko=nostr:$(sed -n "s/^AIKO = '\(.*\)'/\1/p" scripts/demo-state.py)
shot docs/screenshots/phone-channel-link.png 390x844 '' "--channel-link $aiko"
shot docs/screenshots/phone-channel-new.png 390x844 '362,28 100,330 100,670 150,140 type:rangers 45,237' ''
# A link a contact sent, as its preview.
shot docs/screenshots/phone-link.png 390x844 '' "--link $aiko"
# A position someone sent, on the map, and sending one.
shot docs/screenshots/phone-position.png 390x844 '' "--position --map $aiko"
shot docs/screenshots/phone-position-map.png 390x844 '100,329' "--position --map $aiko"
shot docs/screenshots/phone-position-send.png 390x844 '26,815 100,747' "--map #mesh"
# A contact asks to connect directly.
shot docs/screenshots/phone-direct.png 390x844 '' '--direct irc:jules'
# A contact asks to keep to a relay of their own.
shot docs/screenshots/phone-relay.png 390x844 '' '--relay irc:jules'
# Files in a chat: one here, one waiting for a yes, one offered.
shot docs/screenshots/phone-files.png 390x844 '' '--files irc:jules'
# Photos in a chat, one of theirs and one of ours, and one large.
shot docs/screenshots/phone-photos.png 390x844 '' '--photos irc:jules'
shot docs/screenshots/phone-photo.png 390x844 '100,320' '--photos irc:jules'
# All that was shared in a chat, from its info: photos, and links.
shot docs/screenshots/phone-shared.png 390x844 '150,32 150,342' '--shared irc:jules'
shot docs/screenshots/phone-shared-links.png 390x844 '150,32 150,342 325,82' '--shared irc:jules'
# Backing up, with words of its own each time.
shot docs/screenshots/phone-backup.png 390x844 '362,28 200,805 70,253' '' --pick=none
# What ekho takes on this device, and a chat's part of it.
shot docs/screenshots/phone-storage.png 390x844 '362,28 scroll 150,620' '--shared --left'
shot docs/screenshots/phone-translate.png 390x844 '' '#hiking' "$translations"
# A message tapped, to react and reply to.
shot docs/screenshots/phone-message.png 390x844 '110,398' '#hiking' "$translations"
shot docs/screenshots/phone-translate-both.png 390x844 '' '#hiking --originals' "$translations"
# A private channel's details, with the picture shared in it.
shot docs/screenshots/phone-room.png 390x844 '150,32' 'radio:private:trail_crew'
# The options by the text, the languages to send in, and one picked: typed in English, going out in it.
shot docs/screenshots/phone-options.png 390x844 '26,815' '#hiking' "$translations"
shot docs/screenshots/phone-language.png 390x844 '26,815 100,747' '#hiking' "$translations"
shot docs/screenshots/phone-send-translated.png 390x844 '26,815 100,747 100,563 150,815 type:see_you_at_the_hut' '#hiking' "$translations"
shot docs/screenshots/desktop.png 1240x780 '1203,28' '!a7c3e91f'
# A channel with people from every network in it.
shot docs/screenshots/phone-networks.png 390x844 '' '#mesh --networks'
# A room's controls, once its admin let ekho in.
if [ -n "$MASTER_CONTROL" ] && wanted docs/screenshots/phone-controls.png; then
  bare scripts/room-trial/room.cjs "$MASTER_CONTROL" "$home/room" > "$home/room.log" 2>&1 &
  room=$!
  for _ in $(seq 30); do
    grep -q '^ready' "$home/room.log" && break
    sleep 1
  done
  key=$(sed -n 's/^key //p' "$home/room.log")
  [ -n "$key" ] || { cat "$home/room.log" >&2; exit 1; }
  shot docs/screenshots/phone-controls.png 390x844 'let-in' "fleet:$key --room=$key" --dht=$(sed -n 's/^dht //p' "$home/room.log")
fi
# The other look, for whoever would rather have it: chats and a conversation,
# and where it's picked.
shot docs/screenshots/phone-signal-chats.png 390x844 '' '--look=signal --theme=phosphor'
shot docs/screenshots/phone-signal.png 390x844 '' '!a7c3e91f --look=signal --theme=phosphor'
shot docs/screenshots/phone-look.png 390x844 '362,28 scroll 100,765' ''

# The first run, from the welcome screen, then each step side by side. A
# Linux build has no Bluetooth, so its row isn't among the paths here.
shot docs/screenshots/phone-onboarding.png 390x844 '' --first-run
# Each step and the taps that reach it: get started, the radio's and IRC's
# set up from the ways page, next on it, and linking from the welcome.
n=0
for step in 'welcome:' 'look:77,415' 'ways:77,415 53,478' 'radio:77,415 53,478 329,335' \
  'irc:77,415 53,478 329,414' 'you:77,415 53,478 53,501'; do
  shot "$PARTS/$n-${step%%:*}.png" 390x844 "${step#*:}" --first-run
  n=$((n + 1))
done

shot store/play/1-chats.png 405x810 '' ''
shot store/play/2-thread.png 405x810 '' "$anna"
shot store/play/3-settings.png 405x810 377,28 ''
shot store/play/4-translate.png 405x810 '' '#hiking' "$translations"
shot store/play/5-position.png 405x810 '100,322' "--position --map $aiko"
shot store/play/6-channel.png 405x810 '377,28 100,330 100,655 150,140 type:rangers 45,237' ''
