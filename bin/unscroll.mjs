#!/usr/bin/env node
import fs from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { parseArgs } from "node:util";
import { discover, fetchItems, published } from "../src/adapters.mjs";
import platforms from "../src/platforms.cjs";
import render from "../src/render.cjs";
process.umask(0o077);
const base = resolve(
  process.env.UNSCROLL_HOME ||
    join(homedir(), "Library/Application Support/Unscroll"),
);
const home = join(base, "MCP"),
  archive = join(base, "Digests");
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
const usage = `Unscroll 0.2.0 • Xiaohongshu / WeChat Channels / Local MP4
  unscroll doctor
  unscroll login [xiaohongshu]
  unscroll run [--limit 134] [--top 10] [--open]
  unscroll scan [--limit 134] [--batches 5]
  scan/run: --source SOURCE[,SOURCE] [--input FOLDER]
            [--csv FILE] [--db FILE] [--author NAME] [--include-seen]
  sources: xiaohongshu (default), wechat-channels, local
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
      source: { type: "string" },
      input: { type: "string" },
      csv: { type: "string" },
      db: { type: "string" },
      author: { type: "string" },
      "include-seen": { type: "boolean" },
      stdin: { type: "boolean" },
      dir: { type: "string" },
      limit: { type: "string" },
      top: { type: "string" },
      batches: { type: "string" },
      open: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (!cmd || o.help || cmd === "help") return console.log(usage);
  if (cmd === "doctor") {
    for (const file of ["mcp", "login", "cookies.json"])
      console.log(file, has(join(home, file)) ? "present" : "missing");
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
    if (args.length && args[0] !== "xiaohongshu")
      throw Error("Only xiaohongshu is supported");
    return execFileSync(join(home, "login"), [], {
      cwd: home,
      stdio: "inherit",
    });
  }
  if (!["scan", "run", "fetch", "digest", "open"].includes(cmd))
    throw Error(usage);
  const top = integer(o.top || 10, 20);
  let dir;
  if (cmd === "scan" || cmd === "run") {
    const date = new Intl.DateTimeFormat("sv-SE", {
      timeZone: "Australia/Melbourne",
    }).format(new Date());
    fs.mkdirSync(archive, { recursive: true });
    const sources = [
      ...new Set(
        (o.source || (o.input ? "local" : "xiaohongshu"))
          .split(",")
          .map((s) => s.trim()),
      ),
    ];
    if (
      sources.includes("local") &&
      sources.includes("wechat-channels") &&
      [o.input, o.csv, o.db, o.author].some(Boolean)
    )
      throw Error(
        "Configure separate local folders in sources.json when combining two folder sources",
      );
    const limit = integer(
      o.limit || 134,
      sources.includes("xiaohongshu") ? 200 : 10000,
    );
    const configs = has(join(base, "sources.json"))
      ? read(join(base, "sources.json"))
      : {};
    const options = { home, limit, batches: integer(o.batches || 5, 6) };
    for (const k of ["input", "csv", "db"])
      if (o[k]) options[k] = resolve(o[k]);
    if (o.author) options.author = o.author;
    const list = await discover(
      sources,
      options,
      configs,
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
        source: x.source,
        origin: x.origin,
        categories: x.categories,
        hasTranscript: !!x.transcript,
        score: score(x),
      }))
      .sort((a, b) => b.score - a.score);
    save("brief.json", { date, profile, choices });
    console.log(
      JSON.stringify({
        dir,
        scanned: list.length,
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
    await fetchItems(home, list, pending, (i, entry) => {
      notes[i] = entry;
      save("notes.json", notes);
      console.log(
        "#" + i,
        entry.source,
        entry.video ? entry.duration + "s" : entry.count + " images",
      );
    });
    if (!numbers.some((i) => notes[i]))
      throw Error("No usable media for selection");
    if (cmd === "fetch") return;
    const draft = numbers
      .filter((i) => notes[i])
      .map((i) => {
        const n = notes[i];
        return {
          number: i,
          tag: n.transcript
            ? "转写摘录"
            : n.source === "xiaohongshu"
              ? "原帖摘录"
              : "本地视频",
          title: n.title || "无标题",
          summary: n.body.slice(0, 180) || "本条没有文字说明，请查看原始画面。",
          idea: "仅展示已有内容，未生成 AI 摘要。",
          ...(n.video
            ? { start: 0, end: Math.min(12, n.duration), label: "开头片段" }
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
