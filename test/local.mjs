import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { spawnSync, execFileSync } from "node:child_process";
import { catalogue, scanFolder, fetchFile } from "../src/local.mjs";
import { discover } from "../src/adapters.mjs";
import platforms from "../src/platforms.cjs";
function sandbox(t) {
  const root = fs.mkdtempSync(join(tmpdir(), "unscroll-test-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}
test("BOM, quotes, multiline transcription and malformed catalogues", () => {
  const rows = catalogue(
    '\uFEFFtitle,video,text\r\n"a,b",clip.mp4,"ab""cd\nef"\r\n',
  );
  assert.equal(rows.get("clip.mp4").title, "a,b");
  assert.equal(rows.get("clip.mp4").text, 'ab"cd\nef');
  assert.throws(() => catalogue('video\n"bad'));
  assert.throws(() => catalogue("name,text\nx,y"));
});
test("local media scan finds new files, handles title fallback, respects transcript edits and skips symlinks", async (t) => {
  const input = sandbox(t);
  fs.mkdirSync(join(input, "transcripts"));
  fs.writeFileSync(
    join(input, "transcripts/catalogue.csv"),
    "title,video,text\nUntitled,clip.mp4,old",
  );
  fs.writeFileSync(join(input, "clip.mp4"), "abc");
  fs.writeFileSync(join(input, "transcripts/clip.txt"), "edited");
  fs.symlinkSync("clip.mp4", join(input, "link.mp4"));
  const [x] = await scanFolder("local", { input });
  assert.equal(x.title, "clip");
  assert.equal(x.transcript, "edited");
  fs.writeFileSync(join(input, "clip.mp4"), "changed");
  assert.throws(() => fetchFile(x, 1), /changed/);
  fs.writeFileSync(join(input, "next.mp4"), "new");
  assert.equal((await scanFolder("local", { input })).length, 2);
});
test("channels joins by filename AND size, keeps long IDs, and interleaves local sources", async (t) => {
  const { DatabaseSync } = await import("node:sqlite");
  const input = sandbox(t),
    db = join(input, "data.db"),
    conn = new DatabaseSync(db);
  conn.exec(`create table content(id,platform_id,type,external_id);
 create table download_resource(content_id,kind,name,size);
 insert into content values(1,'wxchannels','video','18446744073709551614');
 insert into download_resource values(1,'video/mp4','clip.mp4',3),(1,'video/mp4','other.mp4',10)`);
  conn.close();
  for (const name of ["clip", "other"])
    fs.writeFileSync(join(input, name + ".mp4"), "abc");
  const options = { input, db, limit: 4 };
  const items = await discover(
    ["wechat-channels", "local"],
    options,
    {},
    new Set(),
  );
  assert.deepEqual(
    items.map((x) => x.source),
    ["wechat-channels", "local", "wechat-channels", "local"],
  );
  const one = items.find((x) => x.platformId);
  assert.equal(one.name, "clip.mp4");
  assert.equal(one.id, "18446744073709551614");
  const unseen = await discover(
    ["wechat-channels"],
    options,
    {},
    new Set([platforms.key(one)]),
  );
  assert.equal(unseen.length, 1);
  assert.equal(unseen[0].name, "other.mp4");
  assert.equal(unseen[0].platformId, undefined);
});
test(
  "CLI offline MP4 fetch, one issue per run, history only after rendering, mixed source rendering",
  {
    skip: ["ffmpeg", "ffprobe"].some(
      (t) => spawnSync(t, ["-version"]).status !== 0,
    ),
  },
  (t) => {
    const input = sandbox(t);
    const cli = fileURLToPath(new URL("../bin/unscroll.mjs", import.meta.url));
    const run = (...args) =>
      execFileSync(process.execPath, [cli, ...args], {
        env: { ...process.env, UNSCROLL_HOME: input },
        encoding: "utf8",
        stdio: "pipe",
      });
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=s=96x64:r=24:d=1",
      "-c:v",
      "mpeg4",
      join(input, "test.mp4"),
    ]);
    fs.writeFileSync(join(input, "test.txt"), "<unsafe> test text");
    const flags = ["--input", input, "--source", "wechat-channels"];
    const first = JSON.parse(run("scan", ...flags));
    const { dir } = JSON.parse(run("scan", ...flags));
    assert.notEqual(dir, first.dir);
    run("fetch", "--dir", dir, "1");
    const read = (p) => JSON.parse(fs.readFileSync(join(dir, p + ".json")));
    const write = (p, obj) =>
      fs.writeFileSync(join(dir, p + ".json"), JSON.stringify(obj));
    assert.equal(read("notes")[1].transcript, "<unsafe> test text");
    assert.equal(fs.readdirSync(join(dir, "frames")).length, 12);
    const id = "e".repeat(24);
    write("scan", [
      ...read("scan"),
      { source: "xiaohongshu", id, token: "demo" },
    ]);
    write("notes", {
      ...read("notes"),
      2: { id, source: "xiaohongshu", title: "demo", video: false, count: 1 },
    });
    fs.writeFileSync(join(dir, "2-0.jpg"), "mock");
    const entry = { tag: "test", title: "test", summary: "test", idea: "test" };
    write("selection", [
      { number: 1, ...entry, start: 0, end: 0.5, label: "clip" },
      { number: 2, ...entry },
    ]);
    run("digest", "--dir", dir);
    const html = fs.readFileSync(join(dir, "index.html"), "utf8");
    assert.match(html, /视频号 \+ 小红书/);
    assert.match(html, /&lt;unsafe&gt;/);
    assert.match(html, /href="1.mp4"/);
    assert.match(html, /rednote.com\/explore/);
    assert.ok(!html.includes(input));
    assert.throws(() => run("scan", ...flags), /No new items/);
    assert.equal(
      JSON.parse(run("scan", ...flags, "--include-seen")).scanned,
      1,
    );
  },
);

test("explicit folder never inherits another collection’s configuration", async (t) => {
  const input = sandbox(t);
  fs.writeFileSync(join(input, "clip.mp4"), "abc");
  const [item] = await discover(
    ["wechat-channels"],
    { input, limit: 1 },
    { "wechat-channels": { csv: "missing.csv", author: "other" } },
    new Set(),
  );
  assert.equal(item.author, "");
});
