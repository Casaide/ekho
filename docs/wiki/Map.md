# Map

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-map.png" width="260" alt="The map: radios heard nearby, and public chats as boxes">

Tap the map at the top of **Chats** to see the public chats and radios around you. It's in Find too.

It opens where your radio is, or on the whole world if it doesn't know. Type a town in the box, or drag and pinch. The line at the top left shows the distance.

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-map-world.png" width="260" alt="The map with no radio: the whole world, and a box to type a town in">

- **Radios** show where each last said it was, with the name of anyone you saved. Tap one for who it is, how far away and which way, and a button to message them.
- **Several close together** are one mark with a number. Tap it to zoom in until they come apart. If they're all in one spot, they're listed instead.
- **A circle around one** means its owner shares a rough position. They're somewhere within it.
- **A label with an arrow** is a public chat you're in, by the name of its town. Tap it to open it.
- **You** are where your own radio says it is. ekho never asks for your phone's location.

A radio whose owner never named it shows no name until you tap it.

## Streets

Coastlines, borders, main roads, rivers, lakes and towns are in the app and work with no internet. From about a country across, the map adds OpenStreetMap's roads and villages, then streets and houses closer in, as you look at them. Anywhere you've already looked is kept for when you're offline.

They come from openfreemap.org, which sees your internet address and the area you look at that close. To do without them, turn off **Street map** in [[Settings]]: the map in the app stays.

## Public chats by area

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-map-areas.png" width="260" alt="An area tapped: its name, code and size, and a button to join its chat">

Bitchat splits the world into areas, each with its own public chat and a code, like `#gcpv`. ekho uses the same ones, so you can match them with what Bitchat shows.

- **Faint lines** mark the areas off, so you can see how big they are where you are.
- **Tap anywhere** for the area there: its edge on the map, its name, its code and its size, and a button to join its chat. A small area goes by its town, a bigger one by its county or region (**Devon**), and the biggest by its countries (**UK and Ireland**).
- **Zoom in for smaller areas**: a region, then a province, a city, a neighborhood, a block and a building.

## Who's there

Tap the people button on the map to see how many are in each public chat. Tap a number to see how far its area reaches, and when someone last wrote.

It counts people as Bitchat does: anyone who wrote, or whose app said they're in the place, in the last 5 minutes. For areas smaller than a city only people who wrote can be counted, because apps don't say who's reading there. So no number doesn't mean nobody.

It's off until you ask, because the servers Bitchat uses then see your internet address and which areas you look at. They're asked only while the map is open. Tap the button again to turn it off. It works on the phone, not on a linked Mac. When very many areas fit on the screen, only the 80 nearest the middle are counted.

## Nobody on the map?

A radio shows only if its owner shares its position, and only once your radio has heard it. Many people don't share theirs, and that's fine: you can still message them.

Your radio shares your position by itself, if you set it to: **Settings** › **Radio** › **Position**. Not at all, within about 3 km, or exact.

## Sending a position

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-position-send.png" width="260" alt="Sending a position to a channel: your radio's place on the map, exact or rough, and who can read it">

In a chat, tap the plus by the message box, then **Send a position**. The map opens on where your radio is, and says who can read what you send. Nothing goes until you tap **Send**.

- **Exact or a rough area.** In a private chat it starts on **Exact**. Where others can read it, it starts on **Rough area**, which is about 1 km across.
- **Somewhere else.** Move the map to put the ring there. It's always a rough area.
- ekho doesn't use your phone's location. If your radio doesn't know where it is, zoom in and pick an area.

It goes as a link to OpenStreetMap, so anyone can open it, with ekho or without. A message can't be taken back; in a public chat, a rough area is often enough.

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-position.png" width="260" alt="A position in a chat: the town it's near and how far away it is">

<img src="https://raw.githubusercontent.com/Casaide/ekho/main/docs/screenshots/phone-position-map.png" width="260" alt="The same position on the map">

A position someone sends shows the town it's near and how far it is from your radio. Tap it to see it on the map, and **Open in maps** for the way there. Most links to a point from Google Maps and Apple Maps work the same. Google's short ones (`maps.app.goo.gl`) don't say where they point, so they open like any link.

The Meshtastic app on an iPhone sends the position apart from the message, by radio only. If your radio heard it, ekho shows it under the message. If the message came over IRC and your radio is out of reach, there's no position to show, and ekho says so.
