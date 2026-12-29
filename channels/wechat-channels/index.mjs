import { scanFolder, fetchFile } from "../../src/sdk.mjs";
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

export default {
  async scan({ source, config }) {
    return scanFolder(source, {
      ...config,
      indexByFile: config.db ? await channelsIndex(config.db) : undefined,
      cleanTitle: (stem) => stem.replace(/_xWT\d+(?:\(\d+\))?$/i, ""),
    });
  },
  fetch: fetchFile,
};
