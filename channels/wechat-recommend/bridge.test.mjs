import test from "node:test";
import assert from "node:assert/strict";
import { start } from "./bridge.mjs";
function feed(i) {
  return {
    id: String(18000000000000000000n + BigInt(i)),
    adFlag: 1,
    objectDesc: { media: [{ videoPlayLen: 12 }], description: "test" },
  };
}
async function exercise(api, limit) {
  const events = [],
    downloads = [];
  let run;
  start(
    {
      onAPILoaded(fn) {
        run = fn;
      },
      request({ body }) {
        events.push(body);
        return [null, { ok: true }];
      },
      downloader: {
        create(feeds) {
          const ids = feeds.map((f) => f.id);
          downloads.push(...ids);
          return [null, { ids }];
        },
      },
    },
    "unused",
    limit,
    async () => {},
  );
  await run({ api });
  await run({ api });
  return { events, downloads };
}
test("two independent cursors, exact 20, no history, duplicates or adFlag false positives", async () => {
  const calls = [];
  const page = (start, count) => ({
    resp: {
      data: {
        object: Array.from({ length: count }, (_, i) => feed(i + start)),
        lastBuffer: "cursor" + start,
      },
    },
  });
  const { events, downloads } = await exercise(
    {
      finderPcFlow({ lastBuffer }) {
        calls.push(lastBuffer);
        return lastBuffer ? page(17, 8) : page(0, 8);
      },
      finderGetRecommend({ lastBuffer }) {
        calls.push(lastBuffer);
        return page(8, 10);
      },
    },
    20,
  );
  assert.deepEqual(calls, ["", "", "cursor0"]);
  assert.equal(events.at(-1).event, "done");
  assert.deepEqual(
    downloads,
    Array.from({ length: 20 }, (_, i) => feed(i).id),
  );
});
test("stop on a nonzero response before downloading", async () => {
  const { events, downloads } = await exercise(
    {
      finderPcFlow() {
        return { data: { BaseResponse: { Ret: 1 }, object: [feed(1)] } };
      },
    },
    20,
  );
  assert.deepEqual(downloads, []);
  assert.equal(events.at(-1).reason, "status");
});
test("pagination stops at a repeated cursor and skips explicit ads", async () => {
  const { events, downloads } = await exercise(
    {
      finderGetRecommend() {
        return {
          data: {
            lastBuffer: "same",
            object: [feed(1), { ...feed(2), advertisementInfo: { ad: true } }],
          },
        };
      },
    },
    20,
  );
  assert.equal(events.filter((e) => e.event === "request").length, 2);
  assert.deepEqual(downloads, [feed(1).id]);
});
test("reaches 100 across pages without downloading prior picks", async () => {
  let seq = 0,
    run;
  const downloads = [];
  start(
    {
      onAPILoaded(fn) {
        run = fn;
      },
      request({ body }) {
        return [
          null,
          {
            ok: true,
            ids: body.items
              ?.filter((v) => v.id !== feed(0).id)
              .map((x) => x.id),
          },
        ];
      },
      downloader: {
        create(rows) {
          downloads.push(...rows);
          return [null, {}];
        },
      },
    },
    "unused",
    100,
    async () => {},
  );
  const next = () => ({
    data: {
      object: Array.from({ length: 8 }, () => feed(seq++)),
      lastBuffer: String(seq),
    },
  });
  await run({ client: { finderPcFlow: next, finderGetRecommend: next } });
  assert.deepEqual(
    downloads.map((x) => x.id),
    Array.from({ length: 100 }, (_, i) => feed(i + 1).id),
  );
});
