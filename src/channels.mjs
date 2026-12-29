import fs from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
const root = join(import.meta.dirname, "..", "channels");
const installed = new Map();
export const problems = new Map();
export const flags = ["input", "csv", "db", "author", "batches"];

function readManifest(id) {
  if (!/^[a-z][a-z0-9-]{0,62}$/.test(id))
    throw Error("Invalid channel directory name");
  const file = (name) => join(root, id, name);
  for (const name of ["channel.json", "index.mjs"])
    if (!fs.lstatSync(file(name), { throwIfNoEntry: false })?.isFile())
      throw Error("Missing regular " + name);
  const m = JSON.parse(fs.readFileSync(file("channel.json"), "utf8"));
  if (m?.apiVersion !== 1) throw Error("Expected channel API v1");
  if (
    typeof m.label !== "string" ||
    !m.label.trim() ||
    typeof m.usage !== "string" ||
    !m.usage.trim()
  )
    throw Error("Expected label and usage");
  if (m.defaultFor !== undefined && !["scan", "input"].includes(m.defaultFor))
    throw Error("Invalid defaultFor");
  if (
    m.flags !== undefined &&
    (!Array.isArray(m.flags) || !m.flags.every((f) => flags.includes(f)))
  )
    throw Error("Unknown CLI flag");
  for (const name of ["maxLimit", "defaultLimit"])
    if (
      m[name] !== undefined &&
      (!Number.isInteger(m[name]) || m[name] < 1 || m[name] > 10000)
    )
      throw Error("Invalid " + name);
  if (m.defaultLimit > m.maxLimit) throw Error("defaultLimit exceeds maxLimit");
  if (m.tag !== undefined && typeof m.tag !== "string")
    throw Error("Invalid tag");
  for (const k of ["sample", "bareBookmark"])
    if (m[k] !== undefined && typeof m[k] !== "boolean")
      throw Error("Invalid " + k);
  return { ...m, id };
}
// Listing and offline rendering never execute channel code.
for (const entry of fs.existsSync(root)
  ? fs.readdirSync(root, { withFileTypes: true })
  : []) {
  if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
  try {
    installed.set(entry.name, readManifest(entry.name));
  } catch (err) {
    problems.set(entry.name, err.message);
  }
}
export const channels = [...installed.values()].sort((a, b) =>
  a.id.localeCompare(b.id),
);
export function manifest(id) {
  if (problems.has(id)) throw Error(id + ": " + problems.get(id));
  if (!installed.has(id))
    throw Error("Unknown source: " + id + ". Run unscroll channels");
  return installed.get(id);
}
export function defaultSource(mode) {
  const matches = channels.filter((m) => m.defaultFor === mode);
  if (matches.length !== 1)
    throw Error("No unique default for " + mode + ". Specify --source");
  return matches[0].id;
}
export async function loadChannel(id) {
  manifest(id);
  const { default: plugin } = await import(
    pathToFileURL(join(root, id, "index.mjs")).href
  );
  for (const name of ["scan", "fetch", "connect", "doctor", "login", "fatal"]) {
    if (
      (["scan", "fetch"].includes(name) || plugin?.[name] !== undefined) &&
      typeof plugin?.[name] !== "function"
    )
      throw Error(id + ": expected " + name + "()");
  }
  return plugin;
}
