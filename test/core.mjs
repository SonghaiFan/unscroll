import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const cli = fileURLToPath(new URL("../bin/unscroll.mjs", import.meta.url));
const one = {
  id: "a".repeat(24),
  xsecToken: "sample",
  noteCard: { displayTitle: "a", type: "video" },
};
test("offline digest, local dates, HTML escaping, duplicate rejection and atomic replacement", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "unscroll-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const put = (f, v) => writeFileSync(join(dir, f), JSON.stringify(v));
  const env = { ...process.env, UNSCROLL_HOME: dir };
  const args = [cli, "digest", "--dir", dir, "--stdin"];
  const row = {
    number: 1,
    tag: "demo",
    title: "<script>123</script>",
    summary: "$&",
    idea: "test",
  };
  put("scan.json", [{ id: one.id, token: "demo" }]);
  put("notes.json", {
    1: { id: one.id, count: 2, title: "test", author: "author", video: false },
  });
  put("brief.json", { date: "2027-01-02", profile: { name: "<i>" } });
  for (const i of [0, 1]) writeFileSync(join(dir, "1-" + i + ".jpg"), "sample");
  execFileSync(process.execPath, args, { env, input: JSON.stringify([row]) });
  const load = () => readFileSync(join(dir, "index.html"), "utf8");
  const html = load();
  assert.match(html, /2027\.01\.02/);
  assert.match(html, /&lt;script&gt;123/);
  assert.match(html, /图集 1/);
  assert.equal(html.match(/class="pic"/g).length, 2);
  assert.doesNotMatch(html, /{{|<i>|<script>123/);
  for (const bad of [[row, row], [], [{ ...row, number: 2 }]]) {
    assert.notEqual(
      spawnSync(process.execPath, args, { env, input: JSON.stringify(bad) })
        .status,
      0,
    );
    assert.equal(load(), html);
  }
});
