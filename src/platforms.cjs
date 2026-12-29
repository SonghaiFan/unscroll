const legacy = require("./legacy.cjs");
const { sourceOf } = legacy;
function platform(x) {
  if (!x.presentation) return legacy.platform(x);
  const p = x.presentation;
  if (
    typeof p.label !== "string" ||
    !p.label.trim() ||
    typeof x.source !== "string" ||
    !/^[a-z][a-z0-9-]{0,62}$/.test(x.source) ||
    typeof x.id !== "string" ||
    !x.id.trim() ||
    x.id.length > 256 ||
    /[\x00-\x1f]/.test(x.id)
  )
    throw Error("Invalid channel item");
  if (p.url !== undefined) {
    const u = new URL(p.url);
    if (
      typeof p.url !== "string" ||
      u.protocol !== "https:" ||
      u.username ||
      u.password
    )
      throw Error("Invalid source URL");
  }
  return p;
}
function key(x) {
  return sourceOf(x) + ":" + x.id;
}
module.exports = { platform, key, sourceOf };
