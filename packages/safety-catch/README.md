# safety-catch

A stand-in for [safety-catch](https://github.com/mafintosh/safety-catch) that logs instead of throwing. ekho's `package.json` puts it in place of the one on npm for every library (`overrides`), so an error a library has caught never ends the app.

## Usage

```js
const safetyCatch = require('safety-catch')

somePromise().catch(safetyCatch)
```

## API

#### `safetyCatch(err)`

Log `err` as a warning if it looks like a bug (a `TypeError`, a `RangeError`, a failed assertion and the like), at most 20 times a run. Anything else is passed over. Never throws.

#### `safetyCatch.logs`

`true`, to tell this one from the one on npm: `npm install` over an older install keeps that one.

## License

Apache-2.0
