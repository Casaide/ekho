#!/bin/sh
# What's left of a photo taken in ekho, checked on a desktop JVM:
#
#   sh packages/bare-files-android/test/check.sh
set -e
here=$(cd "$(dirname "$0")" && pwd)
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
javac -d "$out" "$here/../android/Plain.java" "$here/PlainCheck.java"
java -cp "$out" bare.files.android.PlainCheck
