import test from "node:test";
import assert from "node:assert/strict";
import { collect, detail } from "./source.mjs";
import { cdn } from "./media.mjs";
const one = {
  id: "a".repeat(24),
  xsecToken: "sample",
  noteCard: { displayTitle: "a", type: "video" },
};
test("merges signed batches, stops at cap or no growth", async () => {
  let calls = 0;
  const api = async (route) => {
    assert.equal(route, "feeds/list");
    calls++;
    return {
      feeds: [one, { ...one, xsecToken: null }, { ...one, id: "b".repeat(24) }],
    };
  };
  assert.equal((await collect(api, 1)).length, 1);
  assert.equal((await collect(api, 100)).length, 2);
  assert.equal(calls, 3);
  await assert.rejects(collect(async () => ({ feeds: [] }), 5));
});
test("wrong note is not associated with the digest", async () => {
  await assert.rejects(
    detail(async () => ({ data: { note: { noteId: "wrong" } } }), {
      id: one.id,
    }),
  );
});
test("rejects unexpected hosts and protocols", () => {
  for (const u of [
    "file:///etc/hosts",
    "https://example.org",
    "https://fake.xhscdn.com.example.org",
    "http://127.0.0.1",
    "https://u:p@a.xhscdn.com",
  ])
    assert.throws(() => cdn(u));
  assert.equal(cdn("http://example.rednotecdn.com/path").protocol, "https:");
});
test("previous picks do not consume Rednote quota", async () => {
  let page = 0;
  const out = await collect(
    async () => ({ feeds: [{ ...one, id: (page++ ? "b" : "a").repeat(24) }] }),
    1,
    3,
    new Set([one.id]),
  );
  assert.equal(out[0].id, "b".repeat(24));
});
