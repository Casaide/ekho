# bare-hold-touch-android

Keep a touch on a view from being taken by the scrolling list it's in, for the [Bare](https://github.com/holepunchto/bare) runtime and [bare-ndk](https://github.com/holepunchto/bare-ndk) views. Android's lists take a touch once it has gone 8 dp up or down, so a swipe that isn't quite level is lost to them. Built like ekho's other addons in `packages/`; compiled by `scripts/build-addons.sh`.

## Usage

```js
const hold = require('bare-hold-touch-android')

view.on('down', () => hold(view, true))
view.on('move', () => {
  if (scrolling) hold(view, false)
})
```

## API

#### `hold(view, on)`

While the touch now on `view` lasts, nothing it's in may take it (`on`), or may again. Android's own `requestDisallowInterceptTouchEvent`: it's forgotten as the next touch begins.

#### `hold.edge(view, width, height)`

The system's swipe back from the edge of the screen doesn't start on `view`: `width` by `height` dp of it from its top left. Android's own `setSystemGestureExclusionRects`, which it honours for 200 dp of each edge.

## License

Apache-2.0
