import { fork } from "node:child_process";
import fs from "node:fs";
import { join, isAbsolute } from "node:path";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { DatabaseSync } from "node:sqlite";
import { start } from "./bridge.mjs";
import { fetchFile, probe } from "../../src/sdk.mjs";

export async function collect(
  dir,
  limit,
  session = (read) => read(),
  excludedIds = new Set(),
) {
  const route = "/" + randomUUID(),
    items = new Map(),
    script = join(dir, "unscroll-once.js");
  let started = false,
    done = false,
    fail,
    finish;
  const complete = new Promise((resolve, reject) => {
    finish = resolve;
    fail = reject;
  });
  const server = createServer(async (req, res) => {
    const ids = [];
    const reply = (ok) => {
      res.writeHead(200, {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
      });
      res.end(JSON.stringify({ code: 0, data: { ok, ids } }));
    };
    if (req.url !== route || done) return reply(false);
    if (req.method === "OPTIONS") return reply(true);
    if (req.method !== "POST") return reply(false);
    try {
      let raw = "";
      req.setEncoding("utf8");
      for await (const part of req) {
        raw += part;
        if (raw.length > 131072) return reply(false);
      }
      const d = JSON.parse(raw);
      if (d.event === "error" && !started) {
        done = true;
        fail(Error("Stopped: " + d.reason));
        return reply(true);
      }
      if (d.event === "start") {
        if (started) return reply(false);
        started = true;
        console.error("CHANNELS_CONNECTED");
      }
      if (!started) return reply(false);
      if (d.event === "page") {
        for (const x of d.items) {
          if (
            items.size >= limit ||
            !/^\d{1,24}$/.test(x.id) ||
            !(x.seconds > 0)
          )
            return reply(false);
          if (excludedIds.has(x.id) || items.has(x.id)) continue;
          ids.push(x.id);
          items.set(x.id, {
            id: x.id,
            seconds: x.seconds,
            title: x.title || x.author || "视频号",
            author: x.author,
            method: d.method,
            page: d.page,
            kind: "video",
          });
        }
        console.error(d.method, d.page, "unique", items.size);
      }
      if (d.event === "queued") console.error("queued", d.count);
      reply(true);
      if (d.event === "done" || d.event === "error") {
        done = true;
        if (d.event === "error") fail(Error("Stopped: " + d.reason));
        else finish();
      }
    } catch {
      reply(false);
    }
  });
  await new Promise((resolve, reject) =>
    server.once("error", reject).listen(0, "127.0.0.1", resolve),
  );
  complete.catch(() => {});
  const timer = setTimeout(
    () => fail(Error("Timed out waiting for Channels")),
    240000,
  );
  let owned = false;
  try {
    const url = "http://127.0.0.1:" + server.address().port + route;
    fs.writeFileSync(
      script,
      "(" +
        start.toString() +
        ")(typeof WXU==='undefined'?null:WXU," +
        JSON.stringify(url) +
        "," +
        limit +
        ");",
      { flag: "wx", mode: 0o600 },
    );
    owned = true;
    console.error("Ready for wx_channels_download");
    return await session(async (signal) => {
      signal?.throwIfAborted();
      signal?.addEventListener("abort", () => fail(signal.reason), {
        once: true,
      });
      const reconnect = setTimeout(() => {
        if (!started && !done) console.error("RECONNECT_CHANNELS_ONCE");
      }, 25000);
      try {
        await complete;
      } finally {
        clearTimeout(reconnect);
      }
      return [...items.values()];
    });
  } finally {
    clearTimeout(timer);
    server.close();
    if (owned) fs.unlinkSync(script);
  }
}
function managedScan(dir, limit, excludedIds) {
  return new Promise((resolve, reject) => {
    const worker = fork(new URL("./worker.mjs", import.meta.url), [], {
      detached: true,
      stdio: ["ignore", "ignore", "inherit", "ipc"],
      execArgv: [],
    });
    let result;
    const cancel = () => {
      if (worker.connected) worker.send({ cancel: true });
    };
    const signals = ["SIGINT", "SIGTERM", "SIGHUP"];
    for (const name of signals) process.on(name, cancel);
    worker.once("message", (m) => {
      result = m;
    });
    worker.once("error", reject);
    worker.once("exit", () => {
      for (const name of signals) process.off(name, cancel);
      if (result?.rows) resolve(result.rows);
      else
        reject(
          Error(
            result?.error || "Worker interrupted. Verify Wi-Fi proxy state.",
          ),
        );
    });
    worker.send({ dir, limit, exclude: [...excludedIds] });
  });
}
export default {
  async scan({ config, limit, excludedIds = new Set() }) {
    const dir = config.directory;
    if (!dir || !isAbsolute(dir))
      throw Error("Configure an isolated downloader directory");
    if (process.env.UNSCROLL_MANAGED_PROXY === "1") {
      if (process.platform !== "darwin")
        throw Error("Managed mode requires macOS");
      return managedScan(dir, limit, excludedIds);
    }
    const rows = await collect(dir, limit, undefined, excludedIds);
    return verifyDownloads(dir, rows);
  },
  fetch(item, number) {
    if (!/^\d{1,24}$/.test(item.id) || item.name !== item.id + ".mp4")
      throw Error("No verified download");
    const path = join(item.root, item.name);
    const file = fs.lstatSync(path);
    if (
      !file.isFile() ||
      file.size !== item.size ||
      file.mtimeMs !== item.mtimeMs
    )
      throw Error("File changed");
    const { duration } = probe(path);
    if (
      !(Math.abs(+duration - item.seconds) <= Math.max(2, item.seconds * 0.02))
    )
      throw Error("Duration mismatch");
    return fetchFile({ ...item, transcript: "" }, number);
  },
};

export async function verifyDownloads(dir, rows, signal) {
  const root = join(dir, "media");
  const db = new DatabaseSync(join(dir, "data.db"), { readOnly: true });
  try {
    const byId =
      db.prepare(`SELECT r.size,t.status FROM download_resource r JOIN content c ON c.id=r.content_id
 JOIN download_task t ON r.task_id=t.id WHERE c.platform_id='wxchannels' AND c.external_id=?
 AND r.kind='video/mp4' AND r.name=? ORDER BY t.id DESC LIMIT 1`);
    let pending = rows;
    for (let i = 0; i < 150 && pending.length; i++) {
      pending = pending.filter((x) => {
        const name = x.id + ".mp4";
        const task = byId.get(x.id, name);
        if ([6, 7].includes(task?.status)) return false;
        const file = fs.lstatSync(join(root, name), { throwIfNoEntry: false });
        if (task?.status !== 5 || !file?.isFile() || file.size !== task.size)
          return true;
        Object.assign(x, {
          name,
          root,
          size: file.size,
          mtimeMs: file.mtimeMs,
        });
        return false;
      });
      if (pending.length) await sleep(2000, undefined, { signal });
    }
    console.error(
      "Verified downloads",
      rows.filter((x) => x.name).length,
      "of",
      rows.length,
    );
    return rows;
  } finally {
    db.close();
  }
}
