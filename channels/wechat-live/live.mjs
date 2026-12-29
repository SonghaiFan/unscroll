import fs from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";

export function clips(root) {
  const result = [];
  for (let i = 1; i <= 20; i++) {
    const dir = join(root, String(i)),
      meta = join(dir, "info.json");
    if (!fs.existsSync(meta)) break;
    const [title, author] = JSON.parse(fs.readFileSync(meta, "utf8"));
    const name = i + ".mp4",
      file = join(root, name);
    execFileSync("ffmpeg", [
      "-nostdin",
      "-v",
      "error",
      "-y",
      "-framerate",
      "4",
      "-i",
      join(dir, "%d.jpg"),
      "-vf",
      "pad=ceil(iw/2)*2:ceil(ih/2)*2",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-movflags",
      "+faststart",
      file,
    ]);
    const { size, mtimeMs } = fs.statSync(file);
    const id = createHash("sha256")
      .update(title.normalize("NFKC").replace(/\s/g, ""))
      .digest("hex");
    result.push({
      id,
      source: "wechat-live",
      origin: "recommended",
      video: true,
      title,
      author,
      root,
      name,
      size,
      mtimeMs,
      transcript: "",
      categories: "无声采样",
    });
  }
  return result;
}
export function capture({ base, limit }) {
  if (process.platform !== "darwin")
    throw Error("WeChat live capture requires macOS");
  const parent = join(base, "Captures");
  fs.mkdirSync(parent, { recursive: true });
  const cwd = fs.mkdtempSync(join(parent, "channels-"));
  execFileSync(
    "/usr/bin/swift",
    [join(import.meta.dirname, "channels.swift"), String(Math.min(20, limit))],
    { cwd, stdio: ["ignore", 2, 2] },
  );
  const items = clips(cwd);
  if (!items.length)
    throw Error(
      "No stable clips. Check the detached Channels 推荐 tab and playback.",
    );
  return items;
}
