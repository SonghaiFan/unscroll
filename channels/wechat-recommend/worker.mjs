// A separate process can unwind the proxy even if the CLI is killed.
import { collect, verifyDownloads } from "./index.mjs";
import { managedSession } from "./proxy.mjs";
if (!process.send) throw Error("Start via unscroll scan");
const stop = new AbortController();
for (const event of ["SIGINT", "SIGTERM", "SIGHUP", "disconnect"])
  process.once(event, () => stop.abort(Error("Scan interrupted")));
const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(570000)]);
process.once("message", async ({ dir, limit, exclude }) => {
  process.once("message", () => stop.abort(Error("Scan interrupted")));
  let result;
  try {
    const rows = await collect(
      dir,
      limit,
      async (read) =>
        managedSession(dir, signal, async (lifetime) => {
          const batch = await read(lifetime);
          return verifyDownloads(dir, batch, lifetime);
        }),
      new Set(exclude),
    );
    result = { rows };
  } catch (e) {
    result = { error: e.message };
  }
  if (process.connected)
    process.send(result, () => {
      if (process.connected) process.disconnect();
    });
  else if (result.error) console.error(result.error);
});
