import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { catalogue, scanFolder, fetchFile } from "../src/local.mjs";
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
