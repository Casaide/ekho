# Map

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-map.png" width="260" alt="The map: radios heard nearby, and public chats as boxes">

Tap the pin at the top of **Chats** for a map of public chats, and of the radios around you if you have one. It's also a button in search and on the **Places** screen. It works with no internet: the coastlines, borders and towns are kept in the app, and nothing about where you look is sent anywhere, unless you turn on [who's there](#whos-there).

With no radio and no place joined it opens on the whole world. Pinch or tap where you want to look to zoom in. The panel at the bottom names the area you're looking at.

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-map-world.png" width="260" alt="The map with no radio: the whole world, to zoom in from">

- **Filled squares are radios**, where each last said it was. Your saved contacts are in your colour (blue, unless you picked another), anyone else light grey. Outlines are ones not heard lately. Tap one for who it is, how far away, and a button to message them.
- **A square with a number** is that many radios close together. Tap it to zoom in until they come apart. If they're all in one spot, they're listed instead.
- **A circle around one** means its owner shares a rough position. They're somewhere within it.
- **Boxes in the main colour are public chats you're in**, by the name of their town. Tap one to open it. For the rest, see below.
- **You** are where your own radio says it is. Without a position from it, the map opens on the radios it hears.

Drag with one finger to move, and pinch with two to zoom, or use **+** and **−**. The line at the top left shows the distance.

A radio whose owner never named it shows no name until you tap it.

## Public chats by area

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-map-areas.png" width="260" alt="An area tapped: its town, code and size, and the codes of the areas around it">

Bitchat splits the world into areas, each with its own public chat and a code, like `#gcpv`. The map shows the same ones, so you can match them with what Bitchat shows. The faint lines are where one ends and the next begins.

- **Tap an area** for its town, its code and its size, and a button to join its chat. The codes of the areas around it show too, fainter.
- **Zoom in for smaller areas**: a region, then a province, a city, a neighborhood, a block and a building.
- **The brighter line is the edge of the bigger area you're in.** The lines are only drawn inside it. Tap past the edge, or move on, and you're in the next one.

## Who's there

Tap the person button on the map to see how many people are in each public chat. The number shows only where someone is, and it's bright when someone wrote in the last 10 minutes. Tap an area for when the last message was.

It counts people as Bitchat does: anyone who wrote, or whose app said they're in the place, in the last 5 minutes. For areas smaller than a city only people who wrote can be counted, because apps don't say who's reading there. So no number doesn't mean nobody.

It's off until you ask, because the servers Bitchat uses then see your internet address and which areas you look at. They're asked only while the map is open. Tap the button again to turn it off. It works on the phone, not on a linked Mac. When very many areas fit on the screen, only the 80 nearest the middle are counted.

A place you've joined shows the same under its name in its chat, without turning anything on.

## Nobody on the map?

A radio shows only if its owner shares its position, and only once your radio has heard it. Many people don't share theirs, and that's fine: you can still message them.

Your radio shares your position by itself, if you set it to. Change that in the Meshtastic app.

## Sending a position

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-position-send.png" width="260" alt="Sending a position to a channel: your radio's place on the map, exact or rough, and who can read it">

In a chat, tap the plus by the message box, then **Position** (**Send a position** in a channel). The map opens on where your radio is, and says who can read what you send. Nothing goes until you tap **Send**.

- **Exact or a rough area.** In a private chat it starts on **Exact**. Where others can read it, it starts on **Rough area**, which is about 1 km across.
- **Somewhere else.** Move the map to put the ring there. It's always a rough area, as the map has no streets.
- ekho doesn't use your phone's location. If your radio doesn't know where it is, zoom in and pick an area.

It goes as a link to OpenStreetMap, so anyone can open it, with ekho or without. A message can't be taken back; in a public chat, a rough area is often enough.

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-position.png" width="260" alt="A position in a chat: the town it's near and how far away it is">

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-position-map.png" width="260" alt="The same position on the map">

A position someone sends shows the town it's near and how far it is from your radio. Tap it to see it on the map, and **Open in maps** for the way there. Most links to a point from Google Maps and Apple Maps work the same. Google's short ones (`maps.app.goo.gl`) don't say where they point, so they open like any link.

The Meshtastic app on an iPhone sends the position apart from the message, by radio only. If your radio heard it, ekho shows it under the message. If the message came over IRC and your radio is out of reach, there's no position to show, and ekho says so.
