import { session, collect, detail } from "./source.mjs";
import { media } from "./media.mjs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
const home = (base) => join(base, "MCP");
export default {
  doctor({ base }) {
    for (const file of ["mcp", "login", "cookies.json"])
      console.log(
        file,
        existsSync(join(home(base), file)) ? "present" : "missing",
      );
  },
  login({ base }) {
    execFileSync(join(home(base), "login"), [], {
      cwd: home(base),
      stdio: "inherit",
    });
  },
  async scan({ base, limit, config, excludedIds }) {
    const batches = Number(config.batches ?? 5);
    if (!Number.isInteger(batches) || batches < 1 || batches > 6)
      throw Error("Expected 1–6 batches");
    const items = await session(home(base), (api) =>
      collect(api, limit, batches, excludedIds),
    );
    return items.map((x) => ({
      ...x,
      url:
        "https://www.rednote.com/explore/" +
        x.id +
        "?xsec_token=" +
        encodeURIComponent(x.token) +
        "&xsec_source=",
    }));
  },
  connect: ({ base }, task) => session(home(base), task),
  fatal: (err) => /MCP|mismatch|login|verification/i.test(err.message),
  async fetch(x, number, api) {
    const n = await detail(api, x);
    return {
      number,
      id: x.id,
      source: "xiaohongshu",
      title: n.title || x.title,
      author: n.user?.nickname || n.user?.nickName || "",
      body: n.desc || "",
      video: x.video,
      ...(await media(n, number, x.video)),
    };
  },
};
