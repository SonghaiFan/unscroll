import { session, collect, detail } from "./source.mjs";
import { media } from "./media.mjs";
import { scanFolder, fetchFile } from "./local.mjs";
import platforms from "./platforms.cjs";
import fs from "node:fs";
import { join } from "node:path";
const { key } = platforms;

const xhs = {
  scan: ({ home, limit, batches }) =>
    session(home, (api) => collect(api, limit, batches)),
  connect: ({ home }, task) => session(home, task),
  async fetch(x, number, api) {
    const n = await detail(api, x);
    return {
      number,
      id: x.id,
      source: "xiaohongshu",
      title: n.title || x.title,
      author: n.user?.nickname || n.user?.nickName || "",
      body: n.desc || "",
      video: x.video,
      ...(await media(n, number, x.video)),
    };
  },
};
const folder = {
  scan: ({ source, ...config }) => scanFolder(source, config),
  connect: (_, task) => task(),
  fetch: fetchFile,
};
export const adapters = new Map([
  ["xiaohongshu", xhs],
  ["wechat-channels", folder],
  ["local", folder],
]);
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
  for (const source of sources)
    if (!adapters.has(source)) throw Error("Unknown source: " + source);
  for (const source of sources) {
    const adapter = adapters.get(source);
    // An explicit folder should never inherit another archive’s author, catalogue or database.
    const items = await adapter.scan({
      ...(options.input ? {} : configs[source]),
      ...options,
      source,
    });
    pools.push(
      items.map((item) => ({
        ...item,
        source,
        origin: item.origin || "recommended",
      })),
    );
  }
  // Round robin keeps a large local archive from displacing the other sources.
  const result = [];
  const excluded = new Set(seen);
  for (let i = 0; i < Math.max(...pools.map((p) => p.length)); i++) {
    for (const p of pools) {
      const x = p[i];
      if (!x || excluded.has(key(x))) continue;
      excluded.add(key(x));
      result.push(x);
      if (result.length === options.limit) return result;
    }
  }
  return result;
}
export async function fetchItems(home, list, pending, onItem) {
  const groups = new Map();
  for (const number of pending) {
    const source = list[number - 1].source ?? "xiaohongshu";
    if (!adapters.has(source)) throw Error("Unknown source: " + source);
    if (!groups.has(source)) groups.set(source, []);
    groups.get(source).push(number);
  }
  for (const [source, numbers] of groups) {
    const adapter = adapters.get(source);
    await adapter.connect({ home }, async (api) => {
      for (const number of numbers) {
        let entry;
        try {
          entry = await adapter.fetch(list[number - 1], number, api);
        } catch (e) {
          if (/MCP|mismatch|login|verification/i.test(e.message)) throw e;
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
