import fs from "node:fs";
import { prepareVideo } from "../../src/sdk.mjs";
export function cdn(raw) {
  const u = new URL(raw);
  if (
    !["https:", "http:"].includes(u.protocol) ||
    u.port ||
    u.username ||
    u.password ||
    !/\.(rednotecdn|xhscdn)\.com$/.test(u.hostname)
  )
    throw Error("Unrecognized CDN");
  u.protocol = "https:";
  return u;
}
async function download(url, path, limit) {
  const response = await fetch(cdn(url), {
    redirect: "error",
    signal: AbortSignal.timeout(180000),
  });
  if (!response.ok || Number(response.headers.get("content-length")) > limit)
    throw Error("Media unavailable or over limit");
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > limit) throw Error("Media size limit exceeded");
    chunks.push(chunk);
  }
  if (!size) throw Error("Empty media");
  fs.writeFileSync(path, Buffer.concat(chunks));
}
export async function media(n, id, video) {
  if (video) {
    const m = Object.values(n.video?.media?.stream || {})
      .flat()
      .filter((x) => x?.masterUrl && x.size > 0)
      .sort((a, b) => a.size - b.size)[0];
    if (!m || m.size > 180e6) throw Error("No suitable video stream");
    const file = id + ".mp4";
    await download(m.masterUrl, file, 180e6);
    if (fs.statSync(file).size !== m.size) throw Error("Incomplete video");
    return prepareVideo(file, id);
  }
  const images = n.imageList;
  if (!images?.length || images.length > 50)
    throw Error("Invalid gallery size");
  for (const [i, x] of images.entries())
    await download(x.urlDefault || x.urlPre, id + "-" + i + ".jpg", 12e6);
  return { count: images.length };
}
