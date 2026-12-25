# Picks the first photos in Android's photo picker, open on an emulator, and
# adds them: as many as it's told, two by default (scripts/take-android.sh).
#
#   python3 scripts/pick-photos.py 2
import re, subprocess, sys, time


def run(*words):
    return subprocess.run(['adb', 'shell', *words], capture_output=True, text=True).stdout


def nodes():
    run('rm', '-f', '/sdcard/ui.xml')
    run('uiautomator', 'dump', '/sdcard/ui.xml')
    return re.findall(r'<node [^>]*>', run('cat', '/sdcard/ui.xml'))


def tap(node):
    a, b, c, d = map(int, re.findall(r'\d+', re.search(r'bounds="([^"]*)"', node).group(1)))
    run('input', 'tap', str((a + c) // 2), str((b + d) // 2))
    time.sleep(2)


wanted = int(sys.argv[1]) if len(sys.argv) > 1 else 2
# Each is several nodes, one in another: only its picture, as a second tap
# lets go of it.
photos = [n for n in nodes() if 'id/icon_thumbnail"' in n]
for photo in photos[:wanted]:
    tap(photo)
add = [n for n in nodes() if re.search(r' text="(Add|Done)|button_add"', n)]
if len(photos) < wanted or not add:
    sys.exit('%d photos to pick, %d buttons to add them' % (len(photos), len(add)))
tap(add[0])
