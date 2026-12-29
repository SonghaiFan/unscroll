import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { clips } from "./live.mjs";
import { probe } from "../../src/media.mjs";
import platforms from "../../src/platforms.cjs";

test("Channels samples ignore incomplete captures and remain separate from archives", (t) => {
  const root = fs.mkdtempSync(join(tmpdir(), "unscroll-live-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = join(root, "1");
  fs.mkdirSync(dir);
  assert.deepEqual(clips(root), []);
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "testsrc=size=160x120:rate=4",
    "-frames:v",
    "32",
    "-start_number",
    "0",
    join(dir, "%d.jpg"),
  ]);
  fs.writeFileSync(
    join(dir, "info.json"),
    JSON.stringify(["物体编辑", "测试作者"]),
  );
  const [item] = clips(root);
  assert.equal(platforms.platform(item).label, "视频号推荐");
  assert.equal(item.origin, "recommended");
  assert.equal(+probe(join(root, item.name)).duration, 8);
  assert.notEqual(
    platforms.key(item),
    platforms.key({ ...item, source: "wechat-channels" }),
  );
});
