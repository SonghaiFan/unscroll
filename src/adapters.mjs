import { loadChannel, manifest, flags } from "./channels.mjs";
import platforms from "./platforms.cjs";
import fs from "node:fs";
import { join } from "node:path";

function candidate(item, m) {
  const source = m.id;
  const kind =
    item?.kind ??
    (typeof item?.video === "boolean"
      ? item.video
        ? "video"
        : "gallery"
      : undefined);
  if (
    typeof item?.title !== "string" ||
    !["article", "video", "gallery"].includes(kind) ||
    (item.video !== undefined && item.video !== (kind === "video"))
  )
    throw Error(source + ": expected title and kind");
  const { url, ...data } = item;
  const x = {
    ...data,
    kind,
    video: kind === "video",
    source,
    origin: item.origin || "recommended",
    presentation: {
      label: m.label,
      url,
      sample: m.sample,
      tag: m.tag,
      bareBookmark: m.bareBookmark,
    },
  };
  platforms.platform(x);
  return x;
}
function normalizeNote(x, number, note) {
  const source = platforms.sourceOf(x);
  if (
    !note ||
    (note.kind !== undefined && note.kind !== x.kind) ||
    (note.id !== undefined && note.id !== x.id) ||
    (note.source !== undefined && note.source !== source) ||
    (note.video !== undefined && note.video !== x.video)
  )
    throw Error("Item mismatch");
  if (note.body !== undefined && typeof note.body !== "string")
    throw Error("Expected text body");
  if (
    x.kind === "article"
      ? !note.body?.trim()
      : x.video
        ? !Number.isFinite(note.duration) || note.duration <= 0
        : !Number.isInteger(note.count) || note.count < 1 || note.count > 50
  )
    throw Error("Invalid media metadata");
  return {
    title: x.title,
    ...note,
    body: note.body ?? "",
    number,
    id: x.id,
    source,
    video: x.video,
    kind: x.kind,
  };
}

export function published(archive) {
  const seen = new Set();
  for (const dir of fs.readdirSync(archive, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue;
    const file = join(archive, dir.name, "included.json");
    if (fs.existsSync(file))
      for (const k of JSON.parse(fs.readFileSync(file, "utf8"))) seen.add(k);
  }
  return seen;
}
export async function discover(sources, options, configs, seen) {
  const pools = [];

  const selected = sources.map(manifest);
  const overrides = new Map(sources.map((id) => [id, {}]));
  for (const flag of flags) {
    if (options[flag] === undefined) continue;
    const owners = selected.filter((m) => m.flags?.includes(flag));
    if (owners.length !== 1)
      throw Error(
        "Expected one source accepting --" +
          flag +
          ". Configure sources.json for multiple sources",
      );
    overrides.get(owners[0].id)[flag] = options[flag];
  }
  for (const m of selected) {
    const source = m.id;
    const adapter = await loadChannel(source);
    const cli = overrides.get(source);
    const config = { ...(cli.input ? {} : configs[source]), ...cli };
    const limit =
      options.quotas?.[source] ?? options.limit ?? m.defaultLimit ?? 134;
    const excludedIds = new Set(
      [...seen]
        .filter((k) => k.startsWith(source + ":"))
        .map((k) => k.slice(source.length + 1)),
    );
    const items = await adapter.scan({
      source,
      base: options.base,
      limit,
      excludedIds: new Set(excludedIds),
      config,
    });
    if (!Array.isArray(items))
      throw Error(source + ": scan must return an array");
    const pool = [];
    for (const item of items) {
      const x = candidate(item, m);
      if (excludedIds.has(x.id)) continue;
      pool.push(x);
      excludedIds.add(x.id);
      if (pool.length === limit) break;
    }
    pools.push(pool);
  }
  // Round robin keeps a large local archive from displacing the other sources.
  const result = [];

  for (let i = 0; i < Math.max(...pools.map((p) => p.length)); i++) {
    for (const p of pools) {
      const x = p[i];
      if (!x) continue;
      result.push(x);
      if (result.length === options.limit) return result;
    }
  }
  return result;
}
export async function fetchItems(base, list, pending, onItem, configs = {}) {
  const groups = new Map();
  for (const number of pending) {
    const source = platforms.sourceOf(list[number - 1]);
    manifest(source);
    if (!groups.has(source)) groups.set(source, []);
    groups.get(source).push(number);
  }
  for (const [source, numbers] of groups) {
    const adapter = await loadChannel(source);
    const ctx = { base, source, config: configs[source] ?? {} };
    const connect = adapter.connect ?? ((_, task) => task());
    await connect(ctx, async (api) => {
      for (const number of numbers) {
        let entry;
        try {
          const x = list[number - 1];
          const note = await adapter.fetch(
            { ...x, url: x.presentation?.url ?? x.url },
            number,
            api,
            ctx,
          );
          entry = normalizeNote(x, number, note);
        } catch (e) {
          if (adapter.fatal?.(e)) throw e;
          console.error(
            "Media unavailable for #" +
              number +
              ": " +
              e.message.split("\n")[0],
          );
          continue;
        }
        onItem(number, entry);
      }
    });
  }
}
