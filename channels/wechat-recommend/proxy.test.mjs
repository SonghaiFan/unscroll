import { test } from "node:test";
import assert from "node:assert/strict";
import { withProxy } from "./proxy.mjs";
function fixture() {
  const state = { webproxy: false, securewebproxy: false };
  const writes = [];
  function command(flag, service, value) {
    assert.equal(service, "Wi-Fi");
    const mode = flag.slice(4).replace(/state$/, "");
    assert.ok(Object.hasOwn(state, mode));
    if (value) {
      writes.push([mode, value]);
      state[mode] = value === "on";
      return "";
    }
    return [
      "Enabled: " + (state[mode] ? "Yes" : "No"),
      "Server: 127.0.0.1",
      "Port: 2023",
      "Authenticated Proxy Enabled: 0",
    ].join("\n");
  }
  return { state, writes, command };
}
for (const result of ["success", "timeout", "interrupted", "verification"]) {
  test("managed Wi-Fi restores both switches after " + result, async () => {
    const { state, command } = fixture();
    const job = withProxy(async () => {
      assert.ok(state.webproxy && state.securewebproxy);
      if (result !== "success") throw Error(result);
      return 20;
    }, command);
    if (result === "success") assert.equal(await job, 20);
    else await assert.rejects(job, new RegExp(result));
    assert.deepEqual(state, { webproxy: false, securewebproxy: false });
  });
}
test("an active proxy is left completely alone", async () => {
  const { command, state, writes } = fixture();
  state.securewebproxy = true;
  await assert.rejects(
    withProxy(() => assert.fail(), command),
    /No changes/,
  );
  assert.deepEqual(writes, []);
});
test("rollback includes a partially completed activation", async () => {
  const { state, command } = fixture();
  await assert.rejects(
    withProxy(
      () => assert.fail(),
      (...args) => {
        const value = command(...args);
        if (args[0] === "-setsecurewebproxystate" && args[2] === "on")
          throw Error("partial");
        return value;
      },
    ),
    /partial/,
  );
  assert.ok(!state.webproxy && !state.securewebproxy);
});
test("preserve an externally changed proxy, report incomplete recovery and restore the other one", async () => {
  const { state, command } = fixture();
  let changed = false;
  await assert.rejects(
    withProxy(
      () => {
        changed = true;
      },
      (...args) => {
        const value = command(...args);
        return changed && args[0] === "-getsecurewebproxy"
          ? value.replace("2023", "9000")
          : value;
      },
    ),
    /VERIFY WI-FI PROXY MANUALLY: securewebproxy/,
  );
  assert.ok(!state.webproxy && state.securewebproxy);
});
