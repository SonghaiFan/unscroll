import { execFileSync, spawn } from "node:child_process";
import { join } from "node:path";
import fs from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

const modes = ["webproxy", "securewebproxy"];
function network(...args) {
  return execFileSync("/usr/sbin/networksetup", args, {
    encoding: "utf8",
    timeout: 8000,
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}
export function checkProxy(command = network) {
  const before = new Map();
  for (const mode of modes) {
    const state = command("-get" + mode, "Wi-Fi");
    if (
      !/^Enabled: No$/m.test(state) ||
      !ours(state) ||
      !/^Authenticated Proxy Enabled: 0$/m.test(state)
    )
      throw Error(
        "Wi-Fi proxy differs from the configured disabled loopback proxy. No changes made.",
      );
    before.set(mode, state);
  }
  return before;
}
function ours(s) {
  return /^Server: 127\.0\.0\.1$/m.test(s) && /^Port: 2023$/m.test(s);
}
export async function withProxy(task, command = network) {
  const before = checkProxy(command);
  const changed = [];
  try {
    for (const mode of modes) {
      if (command("-get" + mode, "Wi-Fi") !== before.get(mode))
        throw Error("Proxy changed before activation");
      changed.push(mode);
      command("-set" + mode + "state", "Wi-Fi", "on");
      if (
        command("-get" + mode, "Wi-Fi") !==
        before.get(mode).replace("Enabled: No", "Enabled: Yes")
      )
        throw Error("Proxy activation failed");
    }
    return await task();
  } finally {
    const failed = [];
    for (const mode of changed.reverse()) {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const current = command("-get" + mode, "Wi-Fi");
          if (ours(current) && /^Enabled: Yes$/m.test(current))
            command("-set" + mode + "state", "Wi-Fi", "off");
          if (command("-get" + mode, "Wi-Fi") === before.get(mode)) break;
        } catch {}
        if (attempt === 2) failed.push(mode);
      }
    }
    if (failed.length)
      throw Error("VERIFY WI-FI PROXY MANUALLY: " + failed.join(", "));
    console.error("Wi-Fi proxy restored and verified");
  }
}

// The downloader owns its local listener only. This worker owns both switches.
export async function managedSession(dir, signal, work) {
  checkProxy();
  const config = join(dir, "unscroll-managed.yaml");
  fs.writeFileSync(
    config,
    `proxy:
  enabled: true
  system: false
  skipInstallRootCert: true
api:
  hostname: "127.0.0.1"
  port: 2022
  protocol: http
bridge:
  enabled: false
download:
  filenameTemplate: "{{id}}"
  dir: ${JSON.stringify(join(dir, "media"))}
inject:
  globalScript: "unscroll-once.js"
`,
    { flag: "wx", mode: 0o600 },
  );
  let child, closed;
  try {
    child = spawn(
      join(dir, "wx_video_download"),
      ["-c", config, "--dev", "Wi-Fi"],
      { cwd: dir, stdio: ["ignore", "pipe", "pipe"] },
    );
    closed = new Promise((resolve) => child.once("close", resolve));
    const stopped = new AbortController();
    const lifetime = AbortSignal.any([signal, stopped.signal]);
    child.once("error", (err) => stopped.abort(err));
    child.once("close", () => stopped.abort(Error("Downloader stopped")));
    child.stderr.resume();
    await new Promise((resolve, reject) => {
      const deadline = AbortSignal.any([lifetime, AbortSignal.timeout(30000)]);
      deadline.addEventListener("abort", () => reject(deadline.reason), {
        once: true,
      });
      let log = "";
      function read(data) {
        log = (log + data).slice(-4096);
        if (
          log.includes(
            "Proxy service started successfully, address: http://127.0.0.1:2023",
          )
        ) {
          child.stdout.off("data", read);
          child.stdout.resume();
          resolve();
        }
      }
      child.stdout.on("data", read);
    });
    lifetime.throwIfAborted();
    return await withProxy(async () => {
      console.error("OPEN_CHANNELS_NOW");
      return work(lifetime);
    });
  } finally {
    if (child?.pid && child.exitCode === null && child.signalCode === null) {
      child.kill("SIGINT");
      await Promise.race([closed, delay(8000, null, { ref: false })]);
      if (child.exitCode === null && child.signalCode === null)
        child.kill("SIGKILL");
      await closed;
    }
    fs.unlinkSync(config);
  }
}
