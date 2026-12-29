import fs from "node:fs";
import { execFileSync } from "node:child_process";
export function probe(file) {
  return JSON.parse(
    execFileSync("ffprobe", [
      "-v",
      "error",
      "-protocol_whitelist",
      "file",
      "-select_streams",
      "v:0",
      "-show_entries",
      "stream=width,height,duration",
      "-of",
      "json",
      file,
    ]),
  ).streams[0];
}
function ff(input, ...opts) {
  execFileSync(
    "ffmpeg",
    [
      "-nostdin",
      "-y",
      "-v",
      "error",
      "-protocol_whitelist",
      "file",
      "-i",
      input,
      ...opts,
    ],
    { timeout: 120000 },
  );
}
export function prepareVideo(file, id) {
  const { duration } = probe(file);
  if (!Number.isFinite(+duration) || !(duration > 0))
    throw Error("Invalid duration");
  fs.mkdirSync("frames", { recursive: true });
  ff(
    file,
    "-vf",
    "fps=12/" + duration + ",scale=560:-2",
    "-frames:v",
    "12",
    "-q:v",
    "3",
    "frames/" + id + "-%02d.jpg",
  );
  ff(
    file,
    "-vf",
    "fps=12/" + duration + ",scale=260:-2,tile=4x3",
    "-frames:v",
    "1",
    id + "-grid.jpg",
  );
  return { duration: +duration };
}
