// The Java side's state, read from its JSON with every field there: Android's
// JSONObject leaves a null out altogether, so without a push app chosen there
// is no `distributor` in it at all, rather than a null one.
module.exports = function parse(json) {
  return { distributor: null, endpoint: null, reason: null, ...JSON.parse(json) }
}
