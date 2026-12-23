#!/usr/bin/env python3
# world.py's made-up Meshtastic radio, over Bluetooth instead of USB, for an
# Android emulator on this machine: it joins the emulator's own Bluetooth air
# (netsim), so ekho finds it by scanning, as it would a real one.
#
#   pip install 'bumble[android]'
#   python3 docs/screenshots/radio-ble.py    (until it's stopped)
# SIGUSR1 has Lena send a direct message.
import asyncio, signal, struct

from bumble.core import UUID, AdvertisingData
from bumble.device import Device
from bumble.gatt import Characteristic, CharacteristicValue, Service
from bumble.hci import Address
from bumble.transport import open_transport

from world import ME, NODES, QUIET, config, data, num, packet, read

SERVICE = '6ba1b218-15a8-461f-9fa8-5dcae273eafd'
TO_RADIO = 'f75c76d2-129e-4dad-a1dd-7866124401e7'
FROM_RADIO = '2c55e69e-4993-11ed-b878-0242ac120002'
FROM_NUM = 'ed9da18c-a800-4f66-a670-aa7547e34453'
LENA = 0xA7C3E91F
WORDS = 'back on the ridge, can you hear me?'


# Over Bluetooth each message goes by itself, without the USB framing.
def unframe(stream):
    out = []
    while stream:
        size = struct.unpack('>H', stream[2:4])[0]
        out.append(stream[4 : 4 + size])
        stream = stream[4 + size :]
    return out


async def main():
    loop = asyncio.get_running_loop()
    done = asyncio.Event()
    waiting = []
    count = 0
    talking = False

    def take(connection):
        return waiting.pop(0) if waiting else b''

    def told(stream):
        nonlocal count
        waiting.extend(unframe(stream))
        count += 1
        loop.create_task(device.notify_subscribers(nudge, struct.pack('<I', count)))

    def heard(connection, value):
        nonlocal talking
        message = read(value)
        if 3 in message:
            print('asked for its config', flush=True)
            waiting.clear()
            told(config(message[3]))
            talking = True
        elif 1 in message:
            sent = read(message[1])
            to, id = (struct.unpack('<I', sent[f])[0] for f in (2, 6))
            told(packet(ME if to == 0xFFFFFFFF else to, ME, 5, num(3, 0), id))

    def around():
        if talking:
            for node in NODES.keys() - QUIET:
                told(packet(node, 0xFFFFFFFF, 67, data(2, num(1, 80))))
        loop.call_later(20, around)

    P, C = Characteristic.Properties, Characteristic
    nudge = C(FROM_NUM, P.READ | P.NOTIFY, C.READABLE, CharacteristicValue(read=lambda _: struct.pack('<I', count)))
    service = Service(SERVICE, [
        C(TO_RADIO, P.WRITE, C.WRITEABLE, CharacteristicValue(write=heard)),
        C(FROM_RADIO, P.READ, C.READABLE, CharacteristicValue(read=take)),
        nudge,
    ])

    async with await open_transport('android-netsim') as air:
        device = Device.with_hci('Maya_ce01', Address('F0:0A:11:CE:01:01'), air.source, air.sink)
        device.add_service(service)
        await device.power_on()
        await device.start_advertising(
            auto_restart=True,
            advertising_data=bytes(AdvertisingData([
                (AdvertisingData.FLAGS, b'\x06'),
                (AdvertisingData.COMPLETE_LIST_OF_128_BIT_SERVICE_CLASS_UUIDS, bytes(UUID(SERVICE))),
            ])),
            scan_response_data=bytes(AdvertisingData([(AdvertisingData.COMPLETE_LOCAL_NAME, b'Maya_ce01')])),
        )
        device.on('connection', lambda connection: print('connected', connection, flush=True))
        loop.add_signal_handler(signal.SIGUSR1, lambda: told(packet(LENA, ME, 1, WORDS.encode())))
        for name in (signal.SIGTERM, signal.SIGINT):
            loop.add_signal_handler(name, done.set)
        around()
        print('advertising', flush=True)
        await done.wait()


asyncio.run(main())
