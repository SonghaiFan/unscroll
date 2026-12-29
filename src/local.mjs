import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { prepareVideo } from "./media.mjs";

// CSV from the Whisper catalogue can contain a BOM, quoted commas and line breaks.
export function catalogue(text) {
  const rows = [];
  let quoted = false,
    row = [],
    field = "";
  const data = text.replace(/^\uFEFF/, "");
  for (let i = 0; i <= data.length; i++) {
    const c = data[i] ?? "\n";
    if (c === '"') {
      if (quoted && data[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && (c === "," || c === "\n" || c === "\r")) {
      row.push(field);
      field = "";
      if (c !== ",") {
        if (row.some(Boolean)) rows.push(row);
        row = [];
        if (c === "\r" && data[i + 1] === "\n") i++;
      }
    } else field += c;
  }
  const headers = rows.shift() || [];
  if (quoted || !headers.includes("video"))
    throw Error(
      "Invalid catalogue.csv: expected a video column and balanced quotes",
    );
  return new Map(
    rows.map((values) => {
      const record = Object.fromEntries(
        headers.map((k, i) => [k, values[i] || ""]),
      );
      return [record.video, record];
    }),
  );
}

async function channelsIndex(filename) {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(filename, { readOnly: true });
  const byFile = new Map();
  try {
    const sql = `SELECT d.name, d.size, CAST(c.external_id AS TEXT) AS id
    FROM download_resource d JOIN content c ON c.id=d.content_id
    WHERE c.type='video' AND c.platform_id='wxchannels' AND d.kind='video/mp4'`;
    for (const { name, size, id } of db.prepare(sql).all()) {
      if (!/^\d{1,32}$/.test(id)) continue;
      const key = name + "\0" + size;
      byFile.set(key, byFile.has(key) && byFile.get(key) !== id ? null : id);
    }
  } finally {
    db.close();
  }
  return byFile;
}
function regular(file) {
  return fs.lstatSync(file, { throwIfNoEntry: false })?.isFile();
}
function textFor(root, csv, filename, row) {
  const stem = filename.slice(0, -4);
  for (const file of [
    path.join(root, stem + ".txt"),
    path.join(path.dirname(csv), stem + ".txt"),
  ]) {
    if (regular(file))
      return fs.readFileSync(file, "utf8").trim() || row.text || "";
  }
  return row.text?.trim() || "";
}
export async function scanFolder(source, { input, csv, db, author }) {
  if (!input)
    throw Error(
      "Missing --input folder or configured source path for " + source,
    );
  const root = fs.realpathSync(input);
  const index = csv || path.join(root, "transcripts", "catalogue.csv");
  const rows =
    csv || regular(index)
      ? catalogue(fs.readFileSync(index, "utf8"))
      : new Map();
  const wx =
    source === "wechat-channels" && db ? await channelsIndex(db) : new Map();
  const files = [];
  for (const file of fs.readdirSync(root, { withFileTypes: true })) {
    if (
      !file.isFile() ||
      !file.name.toLowerCase().endsWith(".mp4") ||
      file.name.startsWith(".")
    )
      continue;
    const name = file.name,
      full = path.join(root, name);
    const { size, mtimeMs } = fs.statSync(full);
    if (!size) continue;
    const row = rows.get(name) || {};
    const title = row.title?.trim();
    const platformId = wx.get(name + "\0" + size);
    const id =
      platformId ||
      createHash("sha256")
        .update(name + "\0" + size + "\0" + mtimeMs)
        .digest("hex");
    const transcript = textFor(root, index, name, row);
    files.push({
      source,
      origin: "imported",
      id,
      platformId,
      root,
      name,
      size,
      mtimeMs,
      video: true,
      author: author || row.author || "",
      categories: row.categories || "",
      transcript,
      title:
        title && title !== "Untitled"
          ? title
          : name
              .slice(0, -4)
              .replace(/_xWT\d+(?:\(\d+\))?$/i, "")
              .trim() || name,
    });
  }
  return files.sort(
    (a, b) => b.mtimeMs - a.mtimeMs || a.name.localeCompare(b.name),
  );
}
export function fetchFile(item, number) {
  if (!/\.mp4$/i.test(item.name) || path.basename(item.name) !== item.name)
    throw Error("Invalid source filename");
  const file = path.join(item.root, item.name);
  const stat = fs.lstatSync(file);
  if (
    !stat.isFile() ||
    stat.size !== item.size ||
    stat.mtimeMs !== item.mtimeMs
  )
    throw Error("Source changed since scan");
  const target = number + ".mp4";
  fs.copyFileSync(file, target, fs.constants.COPYFILE_FICLONE);
  fs.chmodSync(target, 0o600);
  try {
    return {
      number,
      id: item.id,
      source: item.source,
      title: item.title,
      author: item.author,
      video: true,
      body: item.transcript,
      transcript: item.transcript,
      categories: item.categories,
      ...prepareVideo(target, number),
    };
  } catch (e) {
    fs.unlinkSync(target);
    throw e;
  }
}
