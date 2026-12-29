// Frozen reader for issues saved before the v1 channel contract.
const platforms = new Map([
  [
    "xiaohongshu",
    {
      label: "小红书",
      valid: /^[0-9a-f]{24}$/,
      link: (x) =>
        "https://www.rednote.com/explore/" +
        x.id +
        "?xsec_token=" +
        encodeURIComponent(x.token) +
        "&xsec_source=",
    },
  ],
  [
    "wechat-channels",
    { label: "视频号", valid: /^(?:\d{1,32}|[a-f0-9]{64})$/ },
  ],
  ["wechat-live", { label: "视频号推荐", valid: /^[a-f0-9]{64}$/ }],
  ["local", { label: "本地视频", valid: /^[a-f0-9]{64}$/ }],
]);
function platform(x) {
  const value = platforms.get(x.source ?? "xiaohongshu");
  if (!value || typeof x.id !== "string" || !value.valid.test(x.id))
    throw Error("Unknown source or invalid content ID");
  return {
    label: value.label,
    url: value.link?.(x),
    sample: x.source === "wechat-live",
    bareBookmark: sourceOf(x) === "xiaohongshu",
  };
}

function sourceOf(x) {
  return x.source ?? "xiaohongshu";
}
module.exports = { sourceOf, platform };
