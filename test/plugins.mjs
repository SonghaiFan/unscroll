import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

function install(t) {
  const root = fs.mkdtempSync(join(tmpdir(), "unscroll-plugins-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const name of ["src", "bin", "ui", "package.json"])
    fs.cpSync(join(import.meta.dirname, "..", name), join(root, name), {
      recursive: true,
    });
  const run = (...args) =>
    execFileSync(process.execPath, ["bin/unscroll.mjs", ...args], {
      cwd: root,
      env: { ...process.env, UNSCROLL_HOME: root },
      encoding: "utf8",
      stdio: "pipe",
    }).trim();
  function add(id, code, extra = {}) {
    const dir = join(root, "channels", id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      join(dir, "channel.json"),
      JSON.stringify({
        apiVersion: 1,
        label: "<" + id + ">",
        usage: "test",
        ...extra,
      }),
    );
    fs.writeFileSync(join(dir, "index.mjs"), code);
    return dir;
  }
  return { root, run, add };
}
const articles = `
export default {
 scan({source,config}){
 if(config.name!==source)throw Error("wrong config");
 return ["1","1","2"].map(id=>({id,title:source+id,kind:"article",url:"https://example.org/"+id}));
 },
 connect({source},task){return task(source)},
 fetch(x,i,session,{source,config}){
 if(x.url!=="https://example.org/"+x.id)throw Error("missing URL");
 if(session!==source||config.name!==source)throw Error("wrong session");
 return {body:"<script>demo</script>"}
 }
}`;
test("add two channel folders, run mixed digest, remove both and reproduce identical HTML", (t) => {
  const { root, run, add } = install(t);
  assert.equal(run("channels", "--json"), "[]");
  assert.throws(() => run("scan"), /Specify --source/);
  add("first", articles);
  add("second", articles);
  fs.writeFileSync(
    join(root, "sources.json"),
    JSON.stringify({ first: { name: "first" }, second: { name: "second" } }),
  );
  assert.deepEqual(
    JSON.parse(run("channels", "--json")).map((x) => x.id),
    ["first", "second"],
  );
  const output = run("run", "--source", "first,second", "--limit", "3");
  const { dir } = JSON.parse(output.split("\n")[0]);
  const read = (file) => fs.readFileSync(join(dir, file), "utf8");
  assert.deepEqual(JSON.parse(read("included.json")), [
    "first:1",
    "second:1",
    "first:2",
  ]);
  const page = read("index.html");
  assert.match(page, /文章 3/);
  assert.match(page, /&lt;script&gt;demo/);
  assert.match(page, /&lt;first&gt; \+ &lt;second&gt;/);
  assert.match(page, /href="https:\/\/example.org\/1"/);
  assert.equal(JSON.parse(run("scan", "--source", "second")).scanned, 1);
  fs.renameSync(join(root, "channels"), join(root, "disabled"));
  fs.unlinkSync(join(dir, "index.html"));
  assert.throws(() => run("scan", "--source", "first"), /Unknown source/);
  run("digest", "--dir", dir);
  assert.equal(read("index.html"), page);
});
test("listing is inert, invalid manifests and broken modules do not affect selected channels", (t) => {
  const { run, add } = install(t);
  add("future", "", { apiVersion: 2 });
  add("broken", 'throw Error("should not load")');
  add("missing", "export default { scan(){} }");
  add(
    "healthy",
    'export default {scan(){return [{id:"a",title:"hello",kind:"article"}]},fetch(){return {body:"hello"}}}',
    { defaultFor: "scan" },
  );
  assert.deepEqual(
    JSON.parse(run("channels", "--json")).map((x) => x.id),
    ["broken", "healthy", "missing"],
  );
  assert.equal(JSON.parse(run("scan")).scanned, 1);
  assert.throws(() => run("scan", "--source", "future"), /API v1/);
  assert.throws(() => run("scan", "--source", "broken"), /should not load/);
  assert.throws(() => run("scan", "--source", "missing"), /expected fetch/);
  assert.throws(() => run("scan", "--source", "../healthy"), /Unknown source/);
});
test("reject unsafe links, ambiguous overrides and conflicting defaults before collecting", (t) => {
  const { run, add } = install(t);
  for (const id of ["left", "right"])
    add(
      id,
      'export default {scan(){return [{id:"x",title:"x",kind:"article",url:"javascript:alert(1)"}]},fetch(){}}',
      { flags: ["input"], defaultFor: "scan" },
    );
  assert.throws(() => run("scan"), /No unique default/);
  assert.throws(
    () => run("scan", "--source", "left,right", "--input", "."),
    /Expected one source/,
  );
  assert.throws(() => run("scan", "--source", "left"), /Invalid source URL/);
});

// Exercise every contributed folder in isolation. Importing a sibling breaks this test.
test("each installed channel loads with all peers removed", async (t) => {
  const { channels, problems } = await import("../src/channels.mjs");
  assert.deepEqual([...problems], []);
  for (const { id } of channels) {
    await t.test(id, (t) => {
      const { root, run } = install(t);
      fs.cpSync(
        join(import.meta.dirname, "..", "channels", id),
        join(root, "channels", id),
        { recursive: true },
      );
      assert.deepEqual(
        JSON.parse(run("channels", "--json")).map((m) => m.id),
        [id],
      );
      execFileSync(
        process.execPath,
        [
          "--input-type=module",
          "-e",
          'import {loadChannel} from "./src/channels.mjs"; await loadChannel(process.argv[1])',
          id,
        ],
        { cwd: root, stdio: "pipe" },
      );
    });
  }
});
test("independent quotas survive mixed scans, oversupply and config overrides", (t) => {
  const { root, add, run } = install(t);
  const code =
    'export default {scan({limit}){return Array.from({length:limit+1},(_,i)=>({id:String(i),title:"demo",kind:"article"}))},fetch(){return {body:"ok"}}}';
  for (const id of ["left", "right"])
    add(id, code, { defaultLimit: 100, maxLimit: 150 });
  const scan = (...args) =>
    JSON.parse(run("scan", "--source", "left,right", ...args)).sources;
  assert.deepEqual(scan(), { left: 100, right: 100 });
  fs.writeFileSync(
    join(root, "sources.json"),
    JSON.stringify({ left: { quota: 7 } }),
  );
  assert.deepEqual(scan(), { left: 7, right: 100 });
  assert.deepEqual(scan("--quota", "right=3", "--quota", "left=22"), {
    left: 22,
    right: 3,
  });
  assert.throws(() => scan("--quota", "right=151"));
});
