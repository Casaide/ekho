#!/usr/bin/env python3
# The outside world for the screenshots (scripts/screens-linux.sh), so ekho is
# online in them with nothing real behind it: a Meshtastic radio on USB, an
# IRC server, and a server that's both a Nostr relay and an ntfy server. All
# made up, all on this machine. The state that connects to it is
# `demo-state.py --online`.
#
# The radio is a pseudo-terminal under the name ekho looks for, /dev/ttyACM0,
# so it needs to be root, and refuses if something is there already.
#
#   python3 docs/screenshots/world.py    (until it's stopped)
import asyncio, base64, hashlib, json, os, signal, struct, sys, time, tty

PORT = '/dev/ttyACM0'
IRC, RELAY = 6667, 7777

ME = 0x0A11CE01
# Everyone the radio has heard just now, and one it only has in its list.
NODES = {
    ME: ('Maya', 'MAYA'),
    0xA7C3E91F: ('Lena Novak', 'LENA'),
    0x5B0D2C44: ('Tomas', 'TOMS'),
    0x51D6E0AA: ('Ridge relay', 'RDGE'),
    0x4A4B0E22: ('Harbour', 'HRBR'),
    0x7F00C3D1: ('Old mill', 'MILL'),
}
QUIET = {ME, 0x7F00C3D1}
# The channels: the public one everyone has, and one with a key of its own
# (the one scripts/demo-rooms.json was made with).
CREW = ('trail crew', bytes([0x42]) * 32)

PEOPLE = {
    '#mesh': 'maya Harbour_GW|mt Lena_Novak|mt ana',
    '#hilltops': 'maya ana jules',
    '#hiking': 'maya nikola Petar|mt',
}


# Protobuf, as much as the radio's messages need.
def varint(n):
    out = b''
    while n > 0x7F:
        out += bytes([n & 0x7F | 0x80])
        n >>= 7
    return out + bytes([n])


def num(field, n):
    return varint(field << 3) + varint(n)


def fixed(field, n):
    return varint(field << 3 | 5) + struct.pack('<I', n)


def data(field, value):
    value = value.encode() if isinstance(value, str) else value
    return varint(field << 3 | 2) + varint(len(value)) + value


def read(message):
    fields, at = {}, 0

    def number():
        nonlocal at
        n = shift = 0
        while True:
            byte = message[at]
            at += 1
            n |= (byte & 0x7F) << shift
            shift += 7
            if byte < 0x80:
                return n

    while at < len(message):
        tag = number()
        wire = tag & 7
        if wire == 0:
            value = number()
        else:
            size = number() if wire == 2 else 8 if wire == 1 else 4
            value = message[at : at + size]
            at += size
        fields[tag >> 3] = value
    return fields


# One message from the radio, framed as it is over USB.
def frame(message):
    return b'\x94\xc3' + struct.pack('>H', len(message)) + message


def packet(sender, to, port, payload, request=0):
    inner = num(1, port) + data(2, payload) + (fixed(6, request) if request else b'')
    heard = fixed(1, sender) + fixed(2, to) + data(4, inner) + fixed(6, int(time.time() * 1000) & 0xFFFFFFFF)
    return frame(data(2, heard + num(9, 2) + num(15, 3)))


# A channel, as the radio keeps it in each of its eight slots.
def slot(index, name, key, role):
    return num(1, index) + data(2, data(2, key) + data(3, name)) + num(3, role)


slots = []


def config(asked):
    out = frame(data(3, num(1, ME)))
    # EU_868 on LONG_FAST.
    out += frame(data(5, data(6, num(1, 1) + num(7, 3) + num(8, 3))))
    # The channels as they start: what a run changed is gone in the next.
    slots[:] = [slot(0, '', b'\x01', 1), slot(1, *CREW, 2)] + [slot(i, '', b'', 0) for i in range(2, 8)]
    for kept in slots:
        out += frame(data(10, kept))
    for node, (name, short) in NODES.items():
        # Each with a key, as from Meshtastic 2.5, so messages to one are locked.
        key = hashlib.sha256(short.encode()).digest()
        user = data(1, '!%08x' % node) + data(2, name) + data(3, short) + data(8, key)
        full = data(6, num(1, 87)) if node == ME else b''
        out += frame(data(4, num(1, node) + data(2, user) + full))
    return out + frame(num(7, asked))


def radio(loop):
    # Left from a run that was killed: it points to nothing.
    if os.path.islink(PORT) and not os.path.exists(PORT):
        os.unlink(PORT)
    if os.path.lexists(PORT):
        sys.exit(PORT + ' is there already: unplug it first')
    ours, theirs = os.openpty()
    tty.setraw(theirs)
    # `theirs` stays open here, so the terminal outlives each run of the app.
    os.symlink(os.ttyname(theirs), PORT)
    buffer = b''
    talking = False

    # A change to its channels, or what's in a slot, as ekho asks.
    def admin(asked, id):
        if 33 in asked:
            slots[read(asked[33]).get(1, 0)] = asked[33]
        elif 1 in asked:
            os.write(ours, packet(ME, ME, 6, data(2, slots[asked[1] - 1]), id))

    def heard():
        nonlocal buffer, talking
        buffer += os.read(ours, 4096)
        while (start := buffer.find(b'\x94\xc3')) >= 0 and len(buffer) >= start + 4:
            size = struct.unpack('>H', buffer[start + 2 : start + 4])[0]
            if len(buffer) < start + 4 + size:
                return
            message = read(buffer[start + 4 : start + 4 + size])
            buffer = buffer[start + 4 + size :]
            if 3 in message:
                os.write(ours, config(message[3]))
                talking = True
            elif 1 in message:
                # Whatever is sent is acknowledged by who it's for.
                sent = read(message[1])
                said = read(sent[4])
                if said[1] == 6:
                    admin(read(said[2]), struct.unpack('<I', sent[6])[0])
                    continue
                to, id = (struct.unpack('<I', sent[f])[0] for f in (2, 6))
                by = ME if to == 0xFFFFFFFF else to
                os.write(ours, packet(by, ME, 5, num(3, 0), id))

    loop.add_reader(ours, heard)

    # What's in the air: each of the others says how its battery is.
    def around():
        for node in NODES.keys() - QUIET:
            if talking:
                os.write(ours, packet(node, 0xFFFFFFFF, 67, data(2, num(1, 80))))
        loop.call_later(2, around)

    around()


async def irc(reader, writer):
    nick = 'maya'

    def say(line):
        writer.write((line + '\r\n').encode())

    while line := (await reader.readline()).decode(errors='replace').strip():
        command, _, rest = line.partition(' ')
        if command == 'CAP' and rest.startswith('LS'):
            say(':irc.example.net CAP * LS :')
        elif command == 'NICK':
            nick = rest
        elif command == 'USER':
            say(f':irc.example.net 001 {nick} :Welcome')
            say(f':irc.example.net 376 {nick} :End of MOTD')
        elif command == 'PING':
            say(':irc.example.net PONG irc.example.net :' + rest.lstrip(':'))
        elif command == 'JOIN':
            for channel in rest.split(' ')[0].split(','):
                say(f':{nick}!m@demo JOIN {channel}')
                say(f':irc.example.net 353 {nick} = {channel} :{PEOPLE.get(channel, nick)}')
                say(f':irc.example.net 366 {nick} {channel} :End')
        elif command == 'LIST':
            for channel, there in PEOPLE.items():
                say(f':irc.example.net 322 {nick} {channel} {len(there.split())} :')
            say(f':irc.example.net 323 {nick} :End')
        elif command == 'QUIT':
            break
    writer.close()


# WebSockets, on one port: an ntfy topic by its path, anything else a relay
# that holds nothing and takes everything.
async def web(reader, writer):
    head = (await reader.readuntil(b'\r\n\r\n')).decode()
    path = head.split(' ')[1]
    keys = [l.split(':', 1)[1].strip() for l in head.split('\r\n') if l.lower().startswith('sec-websocket-key')]
    if not keys:
        writer.write(b'HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n')
        return writer.close()
    accept = hashlib.sha1((keys[0] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').encode()).digest()
    writer.write(
        b'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n'
        b'Sec-WebSocket-Accept: ' + base64.b64encode(accept) + b'\r\n\r\n'
    )

    def send(value, opcode=1):
        body = value if isinstance(value, bytes) else json.dumps(value).encode()
        size = bytes([len(body)]) if len(body) < 126 else b'\x7e' + struct.pack('>H', len(body))
        writer.write(bytes([0x80 | opcode]) + size + body)

    if '/ws' in path:
        send({'id': 'open', 'time': int(time.time()), 'event': 'open', 'topic': path.split('/')[1]})
    try:
        while True:
            first, size = await reader.readexactly(2)
            size &= 0x7F
            if size == 126:
                size = struct.unpack('>H', await reader.readexactly(2))[0]
            elif size == 127:
                size = struct.unpack('>Q', await reader.readexactly(8))[0]
            mask = await reader.readexactly(4)
            body = bytes(b ^ mask[i % 4] for i, b in enumerate(await reader.readexactly(size)))
            if first & 0xF == 8:
                break
            if first & 0xF == 9:
                send(body, 10)
            if first & 0xF != 1:
                continue
            message = json.loads(body)
            if message[0] == 'REQ':
                send(['EOSE', message[1]])
            elif message[0] == 'EVENT':
                send(['OK', message[1]['id'], True, ''])
    except (asyncio.IncompleteReadError, ConnectionError):
        pass
    writer.close()


async def main():
    loop = asyncio.get_running_loop()
    done = asyncio.Event()
    for name in (signal.SIGTERM, signal.SIGINT):
        loop.add_signal_handler(name, done.set)
    await asyncio.start_server(irc, '127.0.0.1', IRC)
    await asyncio.start_server(web, '127.0.0.1', RELAY)
    radio(loop)
    try:
        await done.wait()
    finally:
        os.unlink(PORT)


if __name__ == '__main__':
    asyncio.run(main())
