// Serialized into the downloader's globalScript. Do not pass media URLs or session data to the collector.
export function start(
  WXU,
  endpoint,
  limit,
  pause = (ms) => new Promise((r) => setTimeout(r, ms)),
) {
  if (!WXU?.onAPILoaded) return;
  const send = async (body) => {
    const [error, result] = await WXU.request({
      method: "POST",
      url: endpoint,
      body,
    });
    if (error || !result?.ok) throw Error("Collector unavailable");
    return result;
  };
  let started = false;
  WXU.onAPILoaded(async (api) => {
    if (started) return;
    started = true;
    try {
      const methods = ["finderPcFlow", "finderGetRecommend"]
        .map((method) => ({
          method,
          client: Object.values(api).find(
            (o) => typeof o?.[method] === "function",
          ),
          cursor: "",
          used: new Set(),
        }))
        .filter((x) => x.client);
      if (!methods.length)
        return await send({ event: "error", reason: "methods" });
      await send({ event: "start" });
      const seen = new Set();
      let kept = 0;
      for (
        let page = 1;
        page <= Math.max(3, Math.ceil(limit / 6)) && kept < limit;
        page++
      ) {
        for (const s of methods) {
          if (s.done || kept >= limit) continue;
          await pause(1200);
          await send({ event: "request", method: s.method, page });
          const r = await s.client[s.method]({ lastBuffer: s.cursor });
          const result = r?.resp ?? r,
            d = result?.data;
          if (
            !d ||
            [
              r.errCode,
              result.errCode,
              result.code,
              d.baseResponse?.ret,
              d.baseResponse?.Ret,
              d.BaseResponse?.Ret,
              d.baseresponse?.ret,
            ].some((v) => v != null && Number(v) !== 0)
          )
            return await send({ event: "error", reason: "status" });
          const objects = d.object ?? [],
            feeds = [],
            items = [];
          for (const v of objects) {
            const id = String(v?.id ?? ""),
              seconds = Number(v?.objectDesc?.media?.[0]?.videoPlayLen);
            if (
              !/^\d{1,24}$/.test(id) ||
              seen.has(id) ||
              !Number.isFinite(seconds) ||
              seconds <= 0 ||
              Object.keys(v.advertisementInfo ?? {}).length
            )
              continue;
            seen.add(id);
            feeds.push(v);
            items.push({
              id,
              seconds,
              title: String(v.objectDesc.description || "").slice(0, 1000),
              author: String(v.nickname || v.contact?.nickname || "").slice(
                0,
                150,
              ),
            });
            if (items.length + kept === limit) break;
          }
          const accepted = await send({
            event: "page",
            method: s.method,
            page,
            items,
          });
          const ids = new Set(accepted.ids ?? items.map((x) => x.id));
          const selected = feeds.filter((x) => ids.has(String(x.id)));
          kept += selected.length;
          if (selected.length) {
            const [error, data] = await WXU.downloader.create(selected, {
              platform: "wxchannels",
              ignore_live_feed: true,
            });
            if (error)
              return await send({ event: "error", reason: "download" });
            await send({ event: "queued", count: data?.ids?.length ?? 0 });
          }
          s.cursor = d.lastBuffer;
          s.done =
            !objects.length ||
            !items.length ||
            !s.cursor ||
            typeof s.cursor !== "string" ||
            s.used.has(s.cursor) ||
            Number(d.continueFlag) === 0;
          s.used.add(s.cursor);
        }
      }
      await send({ event: "done" });
    } catch {
      await send({ event: "error", reason: "bridge" }).catch(() => {});
    }
  });
}
