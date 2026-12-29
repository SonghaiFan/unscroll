#!/usr/bin/env node
import fs from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { parseArgs } from "node:util";
import { session, collect, detail } from "../src/source.mjs";
import { media } from "../src/media.mjs";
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
const usage = `Unscroll 0.1.0 • Xiaohongshu
  unscroll doctor
  unscroll login [xiaohongshu]
  unscroll run [--limit 134] [--top 10] [--open]
  unscroll scan [--limit 134] [--batches 5]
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
    dir = fs.mkdtempSync(join(archive, date + "-"));
    process.chdir(dir);
    const limit = integer(o.limit || 134, 200),
      batches = integer(o.batches || 5, 6);
    const list = await session(home, (api) => collect(api, limit, batches));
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
        score: score(x),
      }))
      .sort((a, b) => b.score - a.score);
    save("brief.json", { date, profile, choices });
    console.log(
      JSON.stringify({
        dir,
        scanned: list.length,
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
    if (pending.length)
      await session(home, async (api) => {
        for (const i of pending) {
          const x = list[i - 1],
            n = await detail(api, x);
          const entry = {
            number: i,
            id: x.id,
            title: n.title || x.title,
            author: n.user?.nickname || n.user?.nickName || "",
            body: n.desc || "",
            video: x.video,
          };
          try {
            Object.assign(entry, await media(n, i, x.video));
          } catch (e) {
            console.error(
              "Media unavailable for #" + i + ": " + e.message.split("\n")[0],
            );
            continue;
          }
          notes[i] = entry;
          save("notes.json", notes);
          console.log(
            "#" + i,
            entry.video ? entry.duration + "s" : entry.count + " images",
          );
        }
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
          tag: "原帖摘录",
          title: n.title || "无标题",
          summary: n.body.slice(0, 180) || "本条没有文字说明，请查看原始画面。",
          idea: "仅展示作者原文，未生成 AI 摘要。",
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
    render(
      read("brief.json"),
      read("scan.json"),
      read("notes.json"),
      selection,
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
