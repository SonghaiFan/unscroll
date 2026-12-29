const { execFileSync } = require("node:child_process");
module.exports = (id) => {
  const { width, height, duration } = JSON.parse(
    execFileSync("ffprobe", [
      "-v",
      "error",
      "-select_streams",
      "v:0",
      "-show_entries",
      "stream=width,height,duration",
      "-of",
      "json",
      id + ".mp4",
    ]),
  ).streams[0];
  return (
    '<div class="frames ' +
    (width < height ? "portrait" : "wide") +
    '">' +
    Array.from({ length: 12 }, (_, i) => {
      const t = Number((((i + 0.5) * duration) / 12).toFixed(2));
      const clock =
        Math.floor(t / 60) + ":" + String(Math.floor(t % 60)).padStart(2, "0");
      return (
        '<button class="frame" aria-label="从 ' +
        clock +
        ' 播放" data-time="' +
        t +
        '"><img alt="" loading="lazy" src="frames/' +
        id +
        "-" +
        String(i + 1).padStart(2, "0") +
        '.jpg"><span>' +
        clock +
        "</span></button>"
      );
    }).join("") +
    '</div><div class="player" hidden><button class="back">← 返回 12 帧预览</button><video controls preload="none" playsinline src="' +
    id +
    '.mp4"></video></div>'
  );
};
