import { spawn } from "node:child_process";
import { randomBytes, randomInt } from "node:crypto";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { once } from "node:events";
export async function session(home, task) {
  const token = randomBytes(32).toString("hex"),
    port = randomInt(20000, 48000);
  const server = spawn(join(home, "mcp"), ["-port", "127.0.0.1:" + port], {
    cwd: home,
    env: { ...process.env, AUTH_TOKEN: token },
    stdio: "ignore",
  });
  await once(server, "spawn");
  const root = "http://127.0.0.1:" + port;
  async function api(route, body) {
    if (server.exitCode !== null) throw Error("MCP stopped");
    const r = await fetch(root + "/api/v1/" + route, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      redirect: "error",
      signal: AbortSignal.timeout(75000),
      body: body && JSON.stringify(body),
    });
    const json = await r.json();
    if (!r.ok || !json.success)
      throw Error(
        "MCP request failed at " +
          route +
          " (" +
          r.status +
          "). Check login or verification in the official window.",
      );
    return json.data;
  }
  try {
    for (let i = 0; i < 120; i++) {
      if (server.exitCode !== null)
        throw Error("MCP did not start. Check the installed binaries.");
      if (
        await fetch(root + "/health", {
          redirect: "error",
          signal: AbortSignal.timeout(1000),
        })
          .then((r) => r.ok)
          .catch(() => false)
      )
        break;
      await sleep(1000);
    }
    if (!(await api("login/status")).is_logged_in)
      throw Error("Login required: unscroll login xiaohongshu");
    return await task(api);
  } finally {
    server.kill();
  }
}
export async function collect(
  api,
  limit,
  batches = 5,
  excludedIds = new Set(),
) {
  const unique = new Map();
  let signed = false;
  for (let i = 0; i < batches && unique.size < limit; i++) {
    const before = unique.size;
    const { feeds } = await api("feeds/list");
    for (const x of feeds) {
      if (
        !/^[0-9a-f]{24}$/.test(x.id) ||
        !x.noteCard ||
        !x.xsecToken ||
        unique.has(x.id)
      )
        continue;
      signed = true;
      if (excludedIds.has(x.id)) continue;
      unique.set(x.id, {
        id: x.id,
        title: String(x.noteCard.displayTitle || ""),
        video: x.noteCard.type === "video",
        token: x.xsecToken,
      });
      if (unique.size === limit) break;
    }
    if (before === unique.size && (before || !signed)) break;
  }
  if (!signed) throw Error("No signed feed items. Check the login window.");
  return [...unique.values()];
}
export async function detail(api, x) {
  const result = await api("feeds/detail", {
    feed_id: x.id,
    xsec_token: x.token,
    load_all_comments: false,
  });
  const note = result.data?.note;
  if (note?.noteId !== x.id) throw Error("Note ID mismatch");
  return note;
}
