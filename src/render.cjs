const fs = require("node:fs"),
  path = require("node:path");
const { platform, key, sourceOf } = require("./platforms.cjs");
const ui = (file) => path.join(__dirname, "..", "ui", file);
const esc = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const stamp = (t) =>
  Math.floor(t / 60) + ":" + String(Math.floor(t % 60)).padStart(2, "0");
function gallery(id, count) {
  if (!Number.isInteger(count) || count < 1 || count > 50)
    throw Error("Invalid image count");
  const cols =
    count <= 2 ? count : Math.min(8, Math.ceil(count / Math.ceil(count / 8)));
  return (
    '<div class="gallery ' +
    (count <= 2 ? "pair" : "") +
    '" style="--cols:' +
    cols +
    '">' +
    Array.from({ length: count }, (_, j) => {
      const file = id + "-" + j + ".jpg";
      fs.accessSync(file);
      return `<button class="pic" data-count="${count}" data-id="${id}" data-start="${j}" aria-label="放大第 ${j + 1} 张，共 ${count} 张"><img loading="lazy" src="${file}" alt=""><span>${String(j + 1).padStart(2, "0")}</span></button>`;
    }).join("") +
    "</div>"
  );
}
module.exports = ({ date, profile }, scan, notes, entries) => {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !entries.length ||
    entries.length > 20
  )
    throw Error("Invalid issue");
  const used = new Set();
  const labels = new Set();
  let videos = 0,
    articles = 0;
  const rows = entries
    .map((entry, i) => {
      const { number: id, start, end } = entry;
      const n = notes[id],
        x = scan[id - 1];
      if (
        !Number.isInteger(id) ||
        !x ||
        !n ||
        x.id !== n.id ||
        sourceOf(n) !== sourceOf(x) ||
        used.has(key(x))
      )
        throw Error("Invalid or repeated selection: " + id);
      const provider = platform(x);
      labels.add(provider.label);
      used.add(key(x));
      const field = (k) => {
        if (typeof entry[k] !== "string" || !entry[k].trim())
          throw Error("Missing " + k + " for #" + id);
        return esc(entry[k]);
      };
      const kind = n.kind ?? (n.video ? "video" : "gallery");
      if (
        (x.kind && x.kind !== kind) ||
        !["video", "gallery", "article"].includes(kind) ||
        (kind === "video") !== !!n.video
      )
        throw Error("Mismatched content type");
      let media, control;
      if (n.video) {
        videos++;
        if (
          !Number.isFinite(start) ||
          !Number.isFinite(end) ||
          start < 0 ||
          start >= end ||
          end > n.duration
        )
          throw Error("Invalid clip #" + id);
        for (let j = 1; j <= 12; j++)
          fs.accessSync(
            "frames/" + id + "-" + String(j).padStart(2, "0") + ".jpg",
          );
        media = require("./grid.cjs")(id);
        control = `<button class="play" data-t="${start}" data-end="${end}">▶　${stamp(start)}　${field("label")}</button>`;
      } else if (kind === "article") {
        if (typeof n.body !== "string" || !n.body.trim())
          throw Error("Missing article body");
        articles++;
        media = `<div class="reading" tabindex="0">${esc(n.body)}</div>`;
        control = "";
      } else {
        media = gallery(id, n.count);
        control = '<button class="open">放大图集　↗</button>';
      }
      const remote = provider.url;
      const url =
        remote ||
        (kind === "article" ? null : id + (n.video ? ".mp4" : "-0.jpg"));
      const caption = [provider.label, n.author, n.title]
        .filter(Boolean)
        .map(esc)
        .join(" · ");
      const transcript = n.transcript
        ? `<details class="transcript"><summary>查看已有转写</summary><p>${esc(n.transcript)}</p></details>`
        : "";
      return `<article id="n${i + 1}" data-kind="${kind}" data-id="${esc(provider.bareBookmark ? n.id : key(x))}">
 <div class="m">${media}</div><div class="copy"><div class="meta"><b>${String(i + 1).padStart(2, "0")}</b>　${field("tag")}　/　${n.video ? (provider.sample ? "无声片段 " : "视频 ") + stamp(n.duration) : kind === "article" ? "文章" : "图集 " + n.count + " 张"}</div>
 <h2>${field("title")}</h2><p>${field("summary")}</p><p class="idea">${field("idea")}</p>
 ${transcript}<div class="actions">${control}<button class="save" aria-pressed="false">＋ 留下</button></div>
 ${url ? `<a class="source" target="_blank" rel="noreferrer" href="${esc(url)}">${caption}　/　${remote ? "原帖" : provider.sample ? "采样片段" : "本地原片"} ↗</a>` : `<span class="source">${caption}</span>`}</div></article>`;
    })
    .join("");
  const vars = {
    date: date.replaceAll("-", "."),
    day: new Date(date + "T12:00Z")
      .toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" })
      .toUpperCase(),
    name: esc(profile?.name || "LOCAL"),
    sources: [...labels].map(esc).join(" + "),
    scanned: scan.length,
    checked: Object.keys(notes).length,
    total: entries.length,
    videos,
    galleries: entries.length - videos - articles,
    articleFilter: articles
      ? `<button data-filter="article">文章 ${articles}</button>`
      : "",
    rows,
  };
  const html = fs
    .readFileSync(ui("template.html"), "utf8")
    .replace(/{{(\w+)}}/g, (_, k) => vars[k]);
  fs.copyFileSync(ui("layout.css"), "layout.css");
  fs.writeFileSync("index.tmp", html);
  fs.renameSync("index.tmp", "index.html");
};
