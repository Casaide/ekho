// The puzzle's own screen, in the room.
const html = String.raw

module.exports = html`<!doctype html>
  <meta charset="utf-8" />
  <title>tile puzzle</title>
  <style>
    body {
      margin: 0;
      height: 100vh;
      display: grid;
      place-content: center;
      justify-items: center;
      gap: 22px;
      background: #1a1410;
      color: #ecdcc3;
      font:
        20px Georgia,
        serif;
    }
    #board {
      position: relative;
      width: 330px;
      height: 330px;
      border: 10px solid #5d4024;
      background: #0e0a07;
    }
    #board i {
      position: absolute;
      width: 108px;
      height: 108px;
      margin: 1px;
      background-size: 330px 330px;
      transition:
        left 0.2s,
        top 0.2s;
      font: bold 20px Georgia;
      color: #fff;
      text-shadow: 0 0 4px #000;
      cursor: pointer;
    }
    #board i span {
      padding: 6px;
      display: none;
    }
    .hints #board i span {
      display: inline-block;
    }
    button {
      font: inherit;
      padding: 10px 26px;
      background: #5d4024;
      color: inherit;
      border: 0;
    }
    #says {
      height: 46px;
      display: grid;
      place-items: center;
    }
  </style>
  <div id="board"></div>
  <div id="says"></div>
  <script>
    const board = document.getElementById('board')
    const says = document.getElementById('says')
    const pictures = [
      ['#e8a54b', '#8f3b2e', '#2c4a5a'],
      ['#b7c9e8', '#3d3a78', '#17233b']
    ]
    const picture = ([sky, hill, sea]) =>
      'url("data:image/svg+xml,' +
      encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 330 330"><rect width="330" height="330" fill="' +
          sky +
          '"/><circle cx="215" cy="100" r="52" fill="#fff3d0"/><path d="M0 230L95 110l75 95 60-65 100 100v90H0z" fill="' +
          hill +
          '"/><path d="M0 250q55-22 110 0t110 0 110 0v80H0z" fill="' +
          sea +
          '"/><path d="M120 262h80l-16 22h-48zM158 200v58h-34z" fill="#f4e3c5"/></svg>'
      ) +
      '")'
    const tiles = []
    for (let n = 0; n < 9; n++) {
      const tile = board.appendChild(document.createElement('i'))
      tile.style.backgroundPosition = -(n % 3) * 110 + 'px ' + -((n / 3) | 0) * 110 + 'px'
      tile.innerHTML = '<span>' + (n + 1) + '</span>'
      tile.onclick = () => send({ t: 'move', tile: tile.at })
      tiles.push(tile)
    }
    let ws
    const send = (o) => ws.send(JSON.stringify(o))
    const draw = (m) => {
      document.body.className = m.hints ? 'hints' : ''
      m.board.forEach((n, at) => {
        const tile = tiles[n]
        tile.at = at
        tile.style.left = (at % 3) * 110 + 'px'
        tile.style.top = ((at / 3) | 0) * 110 + 'px'
        tile.style.backgroundImage = picture(pictures[m.picture % 2])
        tile.style.opacity = n === 8 && !m.solved ? 0 : 1
        tile.style.pointerEvents = n === 8 ? 'none' : 'auto'
      })
      if (m.solved) says.textContent = 'Well done. The door is open.'
      else if (m.signedIn) says.textContent = 'Put the picture right'
      else {
        says.innerHTML = '<button>Sign in</button>'
        says.firstChild.onclick = () => send({ t: 'signIn' })
      }
    }
    const connect = () => {
      ws = new WebSocket('ws://' + location.host)
      ws.onopen = () => send({ t: 'hello' })
      ws.onmessage = (e) => {
        const m = JSON.parse(e.data)
        if (m.t === 'show') draw(m)
      }
      ws.onclose = () => setTimeout(connect, 1000)
    }
    connect()
  </script>`
