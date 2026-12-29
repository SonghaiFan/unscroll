#!/usr/bin/env node
import fs from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { parseArgs } from "node:util";
import { discover, fetchItems, published } from "../src/adapters.mjs";
import {
  flags,
  channels,
  problems,
  manifest,
  defaultSource,
  loadChannel,
} from "../src/channels.mjs";
import platforms from "../src/platforms.cjs";
import render from "../src/render.cjs";
process.umask(0o077);
const base = resolve(
  process.env.UNSCROLL_HOME ||
    join(homedir(), "Library/Application Support/Unscroll"),
);
const archive = join(base, "Digests");
const read = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const save = (p, obj) => {
  fs.writeFileSync(p + ".tmp", JSON.stringify(obj, null, 2));
  fs.renameSync(p + ".tmp", p);
};
const has = (p) => fs.existsSync(p);
function integer(n, max) {
  if (!/^\d+$/.test(n) || +n < 1 || +n > max)
    throw Error("Expected an integer from 1 to " + max);
  return +n;
}
const usage = `Unscroll 0.3.0
  unscroll channels [--json]
  unscroll doctor [--source SOURCE]
  unscroll login [SOURCE]
  unscroll run [--limit TOTAL] [--quota ID=N] [--top 10] [--open]
  unscroll scan [--limit TOTAL] [--quota ID=N] [--batches 5]
  scan/run: --source SOURCE[,SOURCE] [--input FOLDER]
            [--csv FILE] [--db FILE] [--author NAME] [--include-seen]
  unscroll fetch --dir PATH 1 4 9
  unscroll digest --dir PATH [--stdin] [--open]
  unscroll open [--dir PATH]`;
async function main() {
  const {
    positionals: [cmd, ...args],
    values: o,
  } = parseArgs({
    allowPositionals: true,
    options: {
      json: { type: "boolean" },
      source: { type: "string" },
      ...Object.fromEntries(flags.map((k) => [k, { type: "string" }])),
      "include-seen": { type: "boolean" },
      stdin: { type: "boolean" },
      dir: { type: "string" },
      limit: { type: "string" },
      quota: { type: "string", multiple: true },
      top: { type: "string" },
      open: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (!cmd || o.help || cmd === "help") return console.log(usage);
  const configs = () =>
    has(join(base, "sources.json")) ? read(join(base, "sources.json")) : {};
  if (cmd === "channels") {
    for (const [id, error] of problems) console.error(id + ": " + error);
    console.log(
      o.json
        ? JSON.stringify(channels)
        : channels
            .map((m) => m.id + " · " + m.label + "\n  " + m.usage)
            .join("\n") || "No channels installed",
    );
    return;
  }
  if (cmd === "doctor") {
    const ids = o.source ? [manifest(o.source).id] : channels.map((m) => m.id);
    if (!o.source)
      for (const [id, error] of problems) {
        console.error(id + ": " + error);
        process.exitCode = 1;
      }
    for (const source of ids) {
      try {
        const plugin = await loadChannel(source);
        await plugin.doctor?.({
          base,
          source,
          config: configs()[source] ?? {},
        });
        console.log(source, "loaded");
      } catch (e) {
        console.error(source, e.message);
        process.exitCode = 1;
      }
    }
    for (const tool of ["ffmpeg", "ffprobe", "whisper"])
      console.log(
        tool,
        process.env.PATH.split(":").some((x) => has(join(x, tool)))
          ? "present"
          : "missing",
      );
    console.log("Home:", base);
    return;
  }
  if (cmd === "login") {
    const source = args[0] ?? o.source ?? defaultSource("scan");
    const plugin = await loadChannel(source);
    if (!plugin.login) throw Error(source + " does not support login");
    return plugin.login({ base, source, config: configs()[source] ?? {} });
  }
  if (!["scan", "run", "fetch", "digest", "open"].includes(cmd))
    throw Error(usage);
  const top = integer(o.top || 10, 20);
  let dir;
  if (cmd === "scan" || cmd === "run") {
    const date = new Intl.DateTimeFormat("sv-SE").format(new Date());
    fs.mkdirSync(archive, { recursive: true });
    const sources = [
      ...new Set(
        (o.source || defaultSource(o.input ? "input" : "scan"))
          .split(",")
          .map((s) => s.trim()),
      ),
    ];
    const selected = sources.map(manifest);
    const settings = configs();
    const limit = o.limit === undefined ? undefined : integer(o.limit, 10000);
    const override = new Map();
    for (const pair of o.quota ?? []) {
      const [id, value, ...extra] = pair.split("=");
      if (!sources.includes(id) || override.has(id) || extra.length)
        throw Error("Expected one --quota ID=N per selected source");
      override.set(id, integer(value, manifest(id).maxLimit ?? 10000));
    }
    const quotas = Object.fromEntries(
      selected.map((m) => {
        const max = m.maxLimit ?? 10000;
        const quota = integer(
          override.get(m.id) ??
            (sources.length === 1 ? limit : undefined) ??
            settings[m.id]?.quota ??
            m.defaultLimit ??
            Math.min(134, max),
          max,
        );
        return [m.id, Math.min(limit ?? max, quota)];
      }),
    );
    const options = { base, limit, quotas };
    for (const flag of flags)
      if (o[flag] !== undefined)
        options[flag] = ["input", "csv", "db"].includes(flag)
          ? resolve(o[flag])
          : o[flag];
    const list = await discover(
      sources,
      options,
      settings,
      o["include-seen"] ? new Set() : published(archive),
    );
    if (!list.length)
      throw Error(
        "No new items. Check input or use --include-seen to revisit an archive.",
      );
    dir = fs.mkdtempSync(join(archive, date + "-"));
    process.chdir(dir);
    save("scan.json", list);
    const profile = has(join(base, "profile.json"))
      ? read(join(base, "profile.json"))
      : {};
    const interests = profile.interests || [];
    const score = (x) =>
      interests.reduce(
        (s, k) => s + Number(x.title.toLowerCase().includes(k.toLowerCase())),
        0,
      );
    const choices = list
      .map((x, i) => ({
        number: i + 1,
        title: x.title,
        video: x.video,
        kind: x.kind,
        source: x.source,
        origin: x.origin,
        categories: x.categories,
        hasTranscript: !!x.transcript,
        score: score(x),
      }))
      .sort((a, b) => b.score - a.score);
    save("brief.json", { date, profile, quotas, choices });
    console.log(
      JSON.stringify({
        dir,
        scanned: list.length,
        quotas,
        sources: Object.fromEntries(
          sources.map((s) => [s, list.filter((x) => x.source === s).length]),
        ),
        transcripts: list.filter((x) => x.transcript).length,
        brief: join(dir, "brief.json"),
      }),
    );
    if (cmd === "scan") return;
    args.push(...choices.slice(0, top).map((x) => x.number));
  } else {
    if (!o.dir && cmd !== "open") throw Error("--dir required");
    dir = o.dir ? resolve(o.dir) : read(join(archive, "latest.json")).dir;
    process.chdir(dir);
  }
  if (cmd === "fetch" || cmd === "run") {
    const list = read("scan.json"),
      numbers = [...new Set(args.map((i) => integer(i, list.length)))];
    if (!numbers.length || numbers.length > 20)
      throw Error("Choose 1–20 note numbers");
    const notes = has("notes.json") ? read("notes.json") : {};
    const pending = numbers.filter((i) => !notes[i]);
    await fetchItems(
      base,
      list,
      pending,
      (i, entry) => {
        notes[i] = entry;
        save("notes.json", notes);
        console.log(
          "#" + i,
          entry.source,
          entry.kind === "article"
            ? "article"
            : entry.video
              ? entry.duration + "s"
              : entry.count + " images",
        );
      },
      configs(),
    );
    if (!numbers.some((i) => notes[i]))
      throw Error("No usable content for selection");
    if (cmd === "fetch") return;
    const draft = numbers
      .filter((i) => notes[i])
      .map((i) => {
        const n = notes[i];
        const presentation = platforms.platform(list[i - 1]);
        return {
          number: i,
          tag: n.transcript ? "转写摘录" : (presentation.tag ?? "原帖摘录"),
          title: n.title || "无标题",
          summary: n.body.slice(0, 180) || "本条没有文字说明，请查看原始画面。",
          idea: "仅展示已有内容，未生成 AI 摘要。",
          ...(n.video
            ? {
                start: 0,
                end: Math.min(12, n.duration),
                label: presentation.sample ? "无声采样" : "开头片段",
              }
            : {}),
        };
      });
    save("selection.json", draft);
  }
  if (cmd !== "open") {
    const selection = o.stdin
      ? JSON.parse(fs.readFileSync(0, "utf8"))
      : read("selection.json");
    const scan = read("scan.json");
    render(read("brief.json"), scan, read("notes.json"), selection);
    save(
      "included.json",
      selection.map((x) => platforms.key(scan[x.number - 1])),
    );
    if (o.stdin) save("selection.json", selection);
    fs.mkdirSync(archive, { recursive: true });
    save(join(archive, "latest.json"), { dir });
  }
  const page = join(dir, "index.html");
  if (!has(page)) throw Error("Digest not found");
  console.log(page);
  if (o.open || cmd === "open") execFileSync("open", [page]);
}
main().catch((e) => {
  console.error("Unscroll:", e.message.split("\n")[0]);
  process.exitCode = 1;
});
