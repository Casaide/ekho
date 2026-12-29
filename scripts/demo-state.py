#!/usr/bin/env python3
# A believable ekho state for screenshots: made-up people reached over LoRa,
# IRC, Nostr and Bluetooth, an IRC channel, an ntfy topic and a place, with
# every message state. No real nicks, servers or topics.
# Usage: demo-state.py [open-contact-id] [--first-run] [--online] > ~/.ekho/state.json
# `--online`: connected to docs/screenshots/world.py, which has to be running.
import json, sys, time

now = int(time.time() * 1000)
minute = 60_000
seq = [100]

def msg(contact, text, via, state, ago, sender=None, hops=None, reason=None, address=None, wrote=None, key=None):
    seq[0] += 1
    m = {
        'id': seq[0], 'contact': contact, 'from': sender, 'text': text, 'via': via,
        'state': state, 'reason': reason, 'hops': hops,
        'address': address if address is not None else contact,
        'time': now - ago * minute
    }
    if wrote is not None:
        m['wrote'] = wrote
    # Signed by a key of theirs.
    if key is not None:
        m['proof'] = {'kind': 'key', 'key': key, 'via': via}
    return m

def person(id, name, nodes=(), nicks=(), nostr=(), ble=(), saved=True, alias=None):
    return {'id': id, 'name': name, 'alias': alias, 'nodes': list(nodes), 'nicks': list(nicks),
            'nostr': list(nostr), 'ble': list(ble), 'conversations': [], 'channel': False, 'saved': saved}

# Met in person, so what these keys signed is proven to be theirs.
def met(contact, **keys):
    contact['verified'] = now - 30 * 24 * 60 * minute
    contact['proofs'] = [{'path': path, 'key': key, 'how': 'met', 'since': 0} for path, key in keys.items()]
    return contact

def room(id, name=None):
    return {'id': id, 'name': name or id, 'alias': None, 'nodes': [], 'nicks': [id], 'nostr': [], 'ble': [],
            'conversations': [], 'channel': True, 'saved': False}

LENA = 'f9308a019258c31049344f85f89d5229b531c845836f99b08601f113bce036f9'
lena = person('!a7c3e91f', 'Lena Novak', nodes=['!a7c3e91f'], nicks=['Lena_Novak|mt'], nostr=[LENA], alias='Lena')
tomas = person('!5b0d2c44', 'Tomas', nodes=['!5b0d2c44'])
# Whoever set the picture in scripts/demo-rooms.json.
AIKO = '1b84c5567b126440995d3ed5aaba0565d71e1834604819ff9c17f5e9d5dd078f'
aiko = person('nostr:' + AIKO, 'aiko', nostr=[AIKO])
noor = person('ble:' + 'b2' * 32, 'Noor', ble=['b2' * 32])
# Reached two private ways and, when neither is up, over IRC: the lines where
# that changes. Only in the state that opens her chat.
anna = person('nostr:' + 'c3' * 32, 'Anna', nostr=['c3' * 32], nicks=['anna'])
# A server at home that writes over ntfy.
BOX = '2f8bde4d1a07209355b4a7250a5c5128e88b84bddc619ab7cba8d569b240efe4'
box = {**met(person('machine:' + BOX, 'home server'), machine=BOX),
       'machine': {'key': BOX, 'inbox': 'https://ntfy.example.net/box'}}
jules = person('irc:jules', 'jules', nicks=['jules'], saved=False)
mesh = room('#mesh')
hills = room('#hilltops')
# A private channel on the radio, in a chat of its own.
crew = {**room('radio:private:trail crew', 'Trail crew'), 'nicks': []}
online = '--online' in sys.argv
topic = room(('http://ntfy.example.net:7777' if online else 'https://ntfy.example.net') + '/trail-weather', 'trail-weather')
place = room('geo:u10j0', '#u10j0')
# In Bulgarian, for the translation screenshot: shown in English with
# --translations=scripts/demo-translations.json.
hike = room('#hiking')

# An alert on the topic, as ntfy sends it.
def alert(title, body, ago, **more):
    m = msg(topic['id'], title + '\n' + body, 'ntfy', 'received', ago, address=topic['id'])
    m['alert'] = {'title': title, 'body': body, **more}
    return m

threads = {
    lena['id']: [
        msg(lena['id'], 'are you coming to the meetup on saturday?', 'lora', 'received', 1500, hops=2),
        msg(lena['id'], 'yes! bringing the spare T-Beam', 'lora', 'delivered', 1490),
        msg(lena['id'], 'great, the hut has power now', 'lora', 'received', 42, hops=2),
        msg(lena['id'], 'nice, solar finally in?', 'lora', 'delivered', 40),
        msg(lena['id'], '200W panel and a 100Ah battery, relay runs all night', 'lora', 'received', 12, hops=1),
        msg(lena['id'], 'on the train now, no radios about', 'nostr', 'received', 7, key=LENA),
        msg(lena['id'], 'ok, kettle goes on when I hear you', 'nostr', 'sent', 6),
        msg(lena['id'], 'back in range!', 'lora', 'received', 5, hops=1),
        msg(lena['id'], 'Can you bring the long cable and the spare antenna? I want to try the higher mast before it gets dark', 'lora', 'delivered', 5),
        msg(lena['id'], 'sure, both are in the car', 'lora', 'received', 4),
        msg(lena['id'], 'leaving at 9, see you at the hut', 'lora', 'delivered', 3),
    ],
    tomas['id']: [
        msg(tomas['id'], 'node on the roof is up, can you hear me?', 'lora', 'received', 95, hops=0),
        msg(tomas['id'], 'loud and clear, -97 dBm', 'lora', 'delivered', 93),
        msg(tomas['id'], 'great, leaving it up overnight', 'lora', 'received', 90, hops=0),
    ],
    aiko['id']: [
        msg(aiko['id'], 'sent you the trail map, check your files', 'nostr', 'received', 180),
        msg(aiko['id'], 'got it, thanks!', 'nostr', 'sent', 175),
    ],
    noor['id']: [
        msg(noor['id'], 'no signal down here, are you near the car park?', 'ble', 'received', 25),
        msg(noor['id'], 'two minutes away', 'ble', 'delivered', 24),
        msg(noor['id'], 'by the blue van', 'ble', 'received', 23),
    ],
    box['id']: [
        {**msg(box['id'], 'backup: finished, 212 GB in 41 min', 'ntfy-private', 'received', 640, key=BOX), 'source': 'backup'},
        {**msg(box['id'], 'disk space: 91% full. clear old logs?\n\nAnswer: yes / no', 'ntfy-private', 'received', 62, key=BOX),
         'source': 'disk space', 'rumor': 'e5' * 32, 'choices': ['yes', 'no']},
        {**msg(box['id'], 'yes', 'ntfy-private', 'sent', 61), 'answers': 'e5' * 32},
        {**msg(box['id'], 'disk space: done, 38 GB freed', 'ntfy-private', 'received', 60, key=BOX), 'source': 'disk space'},
        {**msg(box['id'], 'updates: 14 are ready. restart tonight?\n\nAnswer: yes / no', 'ntfy-private', 'received', 20, key=BOX),
         'source': 'updates', 'rumor': 'e6' * 32, 'choices': ['yes', 'no']},
    ],
    jules['id']: [
        msg(jules['id'], 'saw your node on the map, nice coverage', 'irc', 'received', 300, address='jules'),
        msg(jules['id'], 'thanks! it is a T1000-E in my jacket pocket', 'irc', 'sent', 298, address='jules'),
    ],
    mesh['id']: [
        msg(mesh['id'], 'ridge relay back up after the storm', 'lora', 'received', 30, sender='Ridge relay', hops=3, address='channel 0'),
        msg(mesh['id'], 'anyone hearing the valley tonight?', 'irc', 'received', 8, sender='Harbour_GW|mt', address='#mesh'),
    ],
    crew['id']: [
        msg(crew['id'], 'bridge at the ford is out, take the upper path', 'lora', 'received', 34, sender='Tomas', hops=1, address=tomas['id']),
        msg(crew['id'], 'thanks, rerouting', 'lora', 'relayed', 33),
    ],
    hills['id']: [
        msg(hills['id'], 'meetup moved to the hut, 10:00', 'irc', 'received', 60, sender='ana', address='#hilltops'),
    ],
    topic['id']: [
        alert('Weather station', 'battery at 80%', 400, priority=2, tags=['battery']),
        alert('Ridge webcam', 'clear above the hut', 130, tags=['camera'], file={
            'name': 'hut.jpg', 'type': 'image/jpeg', 'url': topic['id'].replace('trail-weather', 'file/hut.jpg')}),
        alert('Wind on the ridge', '40 km/h after 14:00', 90, tags=['wind_face']),
        alert('Storm warning', 'be off the ridge by 16:00', 50, priority=5, tags=['warning', 'ridge']),
    ],
    place['id']: [
        msg(place['id'], 'anyone at the market? stall 12 has antennas', 'geo', 'received', 15, sender='kit', address='#u10j0'),
    ],
    hike['id']: [
        msg(hike['id'], 'Някой чува ли ретранслатора на върха?', 'irc', 'received', 70, sender='Petar|mt', address='#hiking'),
        msg(hike['id'], 'Да, сигналът е силен от центъра', 'irc', 'received', 66, sender='nikola', address='#hiking'),
        msg(hike['id'], 'Колко хопа са до гейтуея?', 'irc', 'received', 50, sender='Petar|mt', address='#hiking'),
        msg(hike['id'], 'Ще донеса резервната антена в събота', 'irc', 'sent', 20, address='#hiking', wrote="I'll bring the spare antenna on Saturday"),
        msg(hike['id'], 'Супер, благодаря! Ще се видим там', 'irc', 'received', 18, sender='nikola', address='#hiking'),
    ],
}

said = [
    msg(anna['id'], 'are you up?', 'ble', 'received', 250),
    msg(anna['id'], 'coffee is on', 'ble', 'delivered', 249),
    msg(anna['id'], 'made it to work, train was packed', 'nostr', 'received', 221),
    msg(anna['id'], 'running late, ring me', 'irc', 'sent', 18, address='anna'),
    msg(anna['id'], 'ok, call at one?', 'nostr', 'received', 2),
]
contacts = [mesh, crew, hills, topic, place, hike, lena, tomas, aiko, noor, jules, box]
# As the Meshtastic app has them: an answer to a message, and emoji on one.
# Both radios have keys, so what went by radio to one person went locked.
for person_ in (lena, tomas):
    for m in threads[person_['id']]:
        if m['via'] == 'lora':
            m['key'] = 'private'
lena_said = threads[lena['id']]
lena_said[3]['reply'] = {'packet': 1, 'name': 'Lena', 'text': lena_said[2]['text']}
lena_said[4]['reactions'] = [{'emoji': '🎉', 'from': None, 'address': None, 'state': 'delivered'}]
lena_said[1]['reactions'] = [{'emoji': '👍', 'from': 'Lena', 'address': lena['id']}]
# The last one didn't get there.
if '--failed' in sys.argv:
    lena_said[-1].update(state='failed', reason='MAX_RETRANSMIT')
# Someone from IRC asks to connect on ekho.
if '--asked' in sys.argv:
    ask = 'I use ekho to chat privately. My contact: nostr:npub1ccz8l9zpa47k6vz9gphftsrumpw80rjt3nhnefat4symjhrsnmjs38mnyd code k7f3x9q2mp'
    threads[jules['id']].append(msg(jules['id'], ask, 'irc', 'received', 3, address='jules'))

# Someone sends their radio, as Meshtastic's apps share it.
if '--radio-link' in sys.argv:
    link = 'https://meshtastic.org/v/#CMuV75oLEkUKCSFiMzViY2FjYhIMSnVsZXMgcG9ja2V0GgRKVUxFKEc4AUIgISIjJCUmJygpKissLS4vMDEyMzQ1Njc4OTo7PD0-P0A'
    threads[jules['id']].append(msg(jules['id'], 'this is my radio: ' + link, 'irc', 'received', 3, address='jules'))

# A contact hands on a private radio channel.
if '--channel-link' in sys.argv:
    link = 'https://meshtastic.org/e/?add=true#CiwSIEFCQ0RFRkdISUpLTE1OT1BRUlNUVVZXWFlaW1xdXl9gGghodXQga2V5cw'
    threads[aiko['id']].append(msg(aiko['id'], 'join my private radio channel hut keys: ' + link, 'nostr', 'received', 3, address=AIKO, key=AIKO))

# Last messages of many lines, longer than the list has room for, in a list
# that fits the screen, but not with the keyboard up.
if '--long' in sys.argv:
    contacts = [mesh, lena, tomas, aiko, noor, box]
    threads = {c['id']: threads[c['id']] for c in contacts}
    plan = 'the plan for saturday, so nobody waits in the cold: we meet by the car park and walk up together'
    threads[aiko['id']].append(msg(aiko['id'], plan + ' again' * 60, 'nostr', 'received', 3, address=AIKO, key=AIKO))
    threads[box['id']].append(msg(box['id'], 'going by the gauges:\n' + '\n'.join(['- a line'] * 20) + '\n\nhttps://home.example.org/gauges/' + '01RainQ7mW' * 6 + '?last=line', 'ntfy-private', 'received', 2, key=BOX))
    threads[tomas['id']].append(msg(tomas['id'], 'typing quietly, the giant pylon hums\n\nso I moved it\n\nhappy again', 'lora', 'received', 1, hops=0))

# A channel where many write at once, for how it reads.
if '--busy' in sys.argv:
    def said_in(text, ago, sender, via='irc'):
        return msg(hike['id'], text, via, 'received', ago, sender=sender, address='#hiking')
    threads[hike['id']] += [
        said_in('↩️ 😅', 16, 'Petar|mt'),
        said_in('↩️ 👍', 16, 'Ridge|mc'),
        said_in('the north path is open again', 15, 'Lin|mt'),
        said_in('snow is gone up to the hut', 15, 'Lin|mt'),
        said_in('bring poles anyway', 14, 'Lin|mt'),
        said_in('ping', 12, 'Ridge|mc'),
        said_in('pong', 12, 'Petar|mt'),
        said_in('map of the detour: https://trails.example.org/detour/north', 9, 'Petar|mt'),
        said_in('see you all at nine, by the big car park under the lift', 5, 'nikola'),
        said_in('I have two spare seats from the station', 4, 'nikola'),
        msg(hike['id'], 'one for me please!', 'irc', 'sent', 3),
        said_in('I can bring the big stove', 2, 'Lena_Novak|mt'),
    ]

# One channel, with people of every network in it, two of them of the same name.
if '--networks' in sys.argv:
    threads[mesh['id']] = threads[mesh['id']][:1] + [
        msg(mesh['id'], text, 'irc', 'received', ago, sender=sender, address='#mesh')
        for text, ago, sender in [
            ('anyone hearing the valley tonight?', 14, 'Rowan|mt'),
            ('loud and clear on this side', 12, 'Rowan|mc'),
            ('nothing here, but I am indoors', 11, 'ana'),
            ('I can hear you both from the ridge', 10, 'Lena_Novak|mt'),
            ('is the hut open on saturday?', 9, 'kit|bc'),
            ('yes, from ten', 6, 'otis|ns'),
            ('see you all there', 2, 'Fern|mc'),
        ]
    ]

# A contact sends a link, its preview kept by docs/screenshots/previews.ts.
if '--link' in sys.argv:
    threads[aiko['id']].append(msg(aiko['id'], 'this is where we sleep on saturday https://trails.example.org/ridge-hut', 'nostr', 'received', 3, address=AIKO, key=AIKO))
    threads[aiko['id']].append(msg(aiko['id'], 'looks perfect, count me in', 'nostr', 'sent', 2, address=AIKO))

# A contact sends where they are, and someone in a channel does from an iPhone.
if '--position' in sys.argv:
    threads[aiko['id']].append(msg(aiko['id'], '📍 https://www.openstreetmap.org/?mlat=51.53620&mlon=-0.05080', 'nostr', 'received', 3, address=AIKO, key=AIKO))
    threads[aiko['id']].append(msg(aiko['id'], 'coming! I am near here: https://www.openstreetmap.org/?mlat=51.50&mlon=-0.12', 'nostr', 'sent', 2, address=AIKO))
    threads[mesh['id']].append(msg(mesh['id'], '📍 Ridge relay has shared their position with you.', 'lora', 'received', 6, sender='Ridge relay', hops=1, address='!51d6e0aa'))

# A contact asks to connect directly over the internet.
if '--direct' in sys.argv:
    jules['saved'] = True
    jules['nostr'] = ['c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5']
    jules['direct'] = {
        'on': False, 'no': 0, 'sent': 0, 'seen': 0, 'owed': False, 'has': None,
        'said': {'on': False, 'key': None, 'by': None, 'at': 0, 'wish': 0},
        'theirs': {'on': True, 'at': 5, 'wish': 5, 'by': jules['nostr'][0], 'key': None},
    }

# A contact asks to keep to a relay of their own.
if '--relay' in sys.argv:
    jules['saved'] = True
    jules['nostr'] = ['c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5']
    jules['onlyRelay'] = {
        'on': False, 'url': None, 'key': jules['nostr'][0], 'no': 0, 'doubt': False, 'was': None, 'left': [], 'others': {},
        'sent': 0, 'seen': 0, 'owed': False,
        'said': {'on': False, 'url': None, 'here': False, 'at': 0},
        'theirs': {'on': True, 'url': 'wss://relay.example.org', 'here': False, 'at': 5, 'written': 5},
    }

# Files in a chat with a contact, on their way and waiting. What's written about
# them is a file of its own: `--records` prints that instead.
records = []
if '--files' in sys.argv:
    jules['saved'] = True
    jules['nostr'] = ['c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5']
    for n, (way, name, size, have, is_) in enumerate([
        ('in', 'ridge map.pdf', 4_200_000, 4_200_000, 'done'),
        ('out', 'hut roof.mp4', 1_340_000_000, 0, 'offered'),
        ('in', 'walk on saturday.gpx', 86_000, 0, 'offered'),
    ]):
        id = ('%d' % n) * 32
        m = msg(jules['id'], '📎 ' + name, 'nostr', 'received' if way == 'in' else 'sent', 9 - n)
        m['file'] = {'id': id, 'name': name, 'size': size}
        threads[jules['id']].append(m)
        records.append({
            'id': id, 'contact': jules['id'], 'way': way, 'name': name, 'size': size, 'have': have,
            'key': id * 2, 'encryption': id * 2, 'folder': None, 'state': is_, 'at': now, 'moved': now,
            'told': True, 'said': now, 'saving': None, 'saved': 'x' if is_ == 'done' else None, 'problem': None
        })
# `--photos`: a photo each way instead, shown in the chat (scripts/screens-linux.sh
# puts them in ekho's folder).
if '--photos' in sys.argv:
    jules['saved'] = True
    jules['nostr'] = ['c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5']
    for n, (way, name, is_) in enumerate([('in', 'IMG_2041.jpg', 'done'), ('out', 'IMG_0377.jpg', 'done')]):
        id = ('%d' % (n + 3)) * 32
        m = msg(jules['id'], '📎 ' + name, 'nostr', 'received' if way == 'in' else 'sent', 9 - n)
        m['file'] = {'id': id, 'name': name, 'size': 3_400_000}
        if way == 'out': m['state'] = 'delivered'
        threads[jules['id']].append(m)
        records.append({
            'id': id, 'contact': jules['id'], 'way': way, 'name': name, 'size': 3_400_000, 'have': 0,
            'key': id * 2, 'encryption': id * 2, 'folder': None, 'state': is_, 'at': now, 'moved': now,
            'told': True, 'said': now, 'saving': None, 'saved': 'x' if is_ == 'done' else None, 'problem': None
        })
# `--shared`: photos, files and links in one chat, for the page with them all.
if '--shared' in sys.argv:
    jules['saved'] = True
    jules['nostr'] = ['c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5']
    shared = [('in', 'IMG_%d.jpg' % (2041 + n), 3_400_000) for n in range(7)]
    shared += [('in', 'ridge map.pdf', 4_200_000), ('in', 'walk on saturday.gpx', 86_000)]
    for n, (way, name, size) in enumerate(shared):
        id = ('%d' % n) * 32
        here = n != 8
        # The first few the day before.
        m = msg(jules['id'], '📎 ' + name, 'nostr', 'received', 290 - n + (1440 if n < 4 else 0))
        m['file'] = {'id': id, 'name': name, 'size': size}
        threads[jules['id']].append(m)
        records.append({
            'id': id, 'contact': jules['id'], 'way': way, 'name': name, 'size': size, 'have': size if here else 0,
            'key': id * 2, 'encryption': id * 2, 'folder': None, 'state': 'done' if here else 'offered', 'at': now, 'moved': now,
            'told': True, 'said': now, 'saving': None, 'saved': 'x' if here else None, 'problem': None
        })
    for n, link in enumerate(['forecast.example.net/ridge', 'trails.example.org/ridge-hut']):
        threads[jules['id']].append(msg(jules['id'], 'https://' + link, 'nostr', 'received', 200 - n))
    # In order, as ekho keeps them.
    threads[jules['id']].sort(key=lambda m: m['time'])
if '--records' in sys.argv:
    print(json.dumps(records))
    sys.exit()

args = [a for a in sys.argv[1:] if not a.startswith('--')]
if args and args[0] == anna['id']:
    contacts.append(anna)
    threads[anna['id']] = said
# `--room=<key>`: a room to control (scripts/room-trial), under that key.
fleet = next((a[len('--room='):] for a in sys.argv if a.startswith('--room=')), None)
if fleet:
    workshop = {**person('fleet:' + fleet, 'the workshop'), 'fleet': fleet}
    contacts.append(workshop)
    threads[workshop['id']] = [msg(workshop['id'], 'puzzle reset', 'ntfy', 'received', 30)]
# Tomas's, Noor's and the place's last messages are unread.
unread = {tomas['id'], noor['id'], place['id']}
state = {
    'trimmer': {'kept': 'month', 'at': 0, 'wait': None, 'linked': False},
    'messenger': {
        'contacts': contacts,
        'threads': threads,
        'read': {c['id']: threads[c['id']][-1]['id'] for c in contacts if c['id'] not in unread},
    },
    'wanted': {'radio': online, 'irc': online},
    # Keys that are the same each time, as your card is drawn from them.
    'nostr': '6d617961' * 8,
    'ble': '6d617961' * 8,
    'onboarded': '--first-run' not in sys.argv,
    # An id with a space in it can be given with _ instead.
    'open': args[0].replace('_', ' ') if args else None,
}
# `--left`: a channel left two days ago, its messages here for five more.
if '--left' in sys.argv:
    threads['#ridge-walks'] = [msg('#ridge-walks', 'the gate is shut until friday, go round by the mill', 'irc', 'received', 3000 + n, sender='tomas') for n in range(40)]
    state['messenger']['parted'] = {'#ridge-walks': {'at': now - 2 * 24 * 60 * minute, 'name': '#ridge-walks', 'alias': None, 'notify': None}}
# `--empty`: set up a moment ago, with nobody yet.
if '--empty' in sys.argv:
    state['messenger'] = {'contacts': [], 'threads': {}, 'read': {}}
    state['wanted'] = {'radio': False, 'irc': False}
    state['setup'] = {'lora': False, 'irc': False, 'channels': [], 'places': [], 'ntfy': []}
# `--theme=<name>`: the app by day or by night (lib/theme.ts).
theme = next((a[len('--theme='):] for a in sys.argv if a.startswith('--theme=')), None)
if theme:
    state['theme'] = theme
# `--originals`: translated messages show the original too.
if '--originals' in sys.argv:
    state['originals'] = True
# For the map: radios around the place, some heard lately. All made up.
spots = {
    '!0a11ce01': (51.4995, -0.1246, 0, 1),
    lena['id']: (51.5230, -0.0700, 0, 4),
    tomas['id']: (51.4720, -0.0650, 0, 14),
    '!51d6e0aa': (51.5560, -0.1500, 0, 7),
    '!4a4b0e22': (51.4600, -0.1700, 1459, 9), '!7f00c3d1': (51.5450, -0.0150, 0, 900),
}
names = {'!51d6e0aa': 'Ridge relay', '!4a4b0e22': 'Harbour', '!7f00c3d1': 'Old mill'}
if '--map' in sys.argv:
    state['where'] = {'own': '!0a11ce01', 'spots': {
        id: {'lat': lat, 'lon': lon, 'about': about, 'at': now - ago * minute,
             'name': names.get(id, id)}
        for id, (lat, lon, about, ago) in spots.items()}}
    state['messenger']['heard'] = {id: now - s[3] * minute for id, s in spots.items()}
# A first run starts with nothing chosen.
if '--first-run' not in sys.argv and '--empty' not in sys.argv:
    state['setup'] = {
        'lora': True, 'irc': True,
        'server': {'host': 'irc.example.net', 'port': 6667 if online else 6697, 'tls': not online},
        'nick': 'maya', 'password': '',
        'channels': ['#mesh', '#hilltops', '#hiking'],
        'mesh': True, 'meshChannel': '#mesh',
        'relays': ['ws://relay.example.net:7777' if online else 'wss://relay.example.net'],
        'ntfy': [topic['id']],
        'places': [] if '--no-places' in sys.argv else ['u10j0'],
        'bluetooth': True,
    }
# Channels, topics and places followed are in the list by themselves.
if '--long' in sys.argv:
    state['setup'].update(channels=['#mesh'], ntfy=[], places=[])
json.dump(state, sys.stdout, ensure_ascii=False, indent=1)
