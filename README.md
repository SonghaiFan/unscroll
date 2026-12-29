# Unscroll · v0.3

**Keep the algorithm. Get your time back.**

让 Codex 从你已登录的推荐流里挑出值得花时间看的内容。每期是一份保存在本机的 HTML 简报，默认精选 10 条。视频按时间排成 12 帧，点击任一帧即可从那里播放。图集按原顺序排列，点击放大后可用方向键翻页。还可以只看前三条、按类型筛选，或把喜欢的条目留在浏览器里。

> 帮我刷一下视频号和小红书，合成今天的 Daily Digest。

v0.3 将采集逻辑拆成独立插件。两个推荐源各自默认采集 100 条，去掉往期已入选内容后交错排列。Skill 结合兴趣、原帖正文、分镜和可用转写进行筛选，给出摘要、与你相关的建议和可跳转的片段。单独运行 CLI 的 `run` 会按关键词排序并生成原文摘录。

## 快速开始

已在 Apple Silicon Mac 上验证。需要 Node.js 22.13+ 和 FFmpeg（含 ffprobe）。使用自然语言工作流还需要 Codex。可选安装本地 Whisper CLI 做口播转写。项目没有 npm 运行时依赖。

```sh
git clone https://github.com/SonghaiFan/unscroll.git
cd unscroll
npm install -g .
unscroll channels
unscroll doctor --source local
mkdir -p "${CODEX_HOME:-$HOME/.codex}/skills"
ln -s "$PWD/skills/unscroll" "${CODEX_HOME:-$HOME/.codex}/skills/unscroll"
```

保持仓库路径稳定。已有同名命令或技能时先确认来源。打开新 Codex 会话后可以使用自然语言或显式指定 `$unscroll`。

想先试界面，可以从本地 MP4 开始，无需登录或配置代理。把示例路径替换成自己的文件夹。

```sh
unscroll run --source local --input "$HOME/Movies/Clips" --top 5 --open
```

## 选择来源

| 对 Codex 说 | 插件 | 准备工作 |
| --- | --- | --- |
| 帮我刷一下小红书 / Rednote | `xiaohongshu` | [安装 MCP 并登录](#连接小红书) |
| 帮我刷一下视频号 | `wechat-recommend` | [配置独立下载器](channels/wechat-recommend/README.md)，登录 Mac 微信，授权临时代理 |
| 整理视频号本地存档 | `wechat-channels` | [指定已下载的 MP4 目录](#本地存档与-mp4) |
| 用本地视频做一期简报 | `local` | 指定 MP4 目录，可附转写 |
| 采样视频号窗口 | `wechat-live` | [允许无声窗口采样](#视频号无声窗口采样) |

只配置你要用的来源。使用 `unscroll channels --json` 查看插件清单，`unscroll doctor --source ID` 检查单个插件。登录是否有效要到实际采集时才能确认。

### 混合简报与独立配额

一次扫描生成一个目录。视频号先采集和核验文件，恢复代理后再读取小红书推荐。视频号在扫描时就会下载或复用整批媒体，小红书在筛选后才下载选中项。建议第一次先用小配额验证配置。

**视频号直推为 macOS 实验功能。** 运行前请阅读[代理前提、重连和故障恢复](channels/wechat-recommend/README.md)。临时 Wi-Fi 代理可能处理其他应用的流量。25 秒未连接时，已获授权的 Skill 可以通过原生界面正常重启微信一次。单独执行 CLI 时需自行操作微信。重启可能影响通话和文件传输。

```sh
# 小批量验证
UNSCROLL_MANAGED_PROXY=1 unscroll scan --source wechat-recommend,xiaohongshu --quota wechat-recommend=5 --quota xiaohongshu=10
# 默认每个来源 100 条
UNSCROLL_MANAGED_PROXY=1 unscroll scan --source wechat-recommend,xiaohongshu
```

配置文件位于 `$UNSCROLL_HOME/sources.json`，默认目录是 `~/Library/Application Support/Unscroll`。可在对应来源对象内保存 `"quota": 50`。命令行的 --quota 优先。混合扫描仅在明确指定 --limit 时另加总数上限。单来源保留 --limit 的原有用法。

来源提前结束时按实际数量生成。登录失效或遇到验证时会暂停。不会自动切换为历史记录、录屏或本地存档。

### 视频号无声窗口采样

在已登录的 Mac 微信中打开「发现 → 视频号 → 推荐」，点右上角分离窗口。保持单个独立播放器可见，运行 `unscroll scan --source wechat-live --limit 5`。需要 macOS 14+、Swift 工具链和屏幕录制权限。用 Skill 时由助手在播放器内向下滚动。单独使用 CLI 时由微信自动连播或在每次 Captured 后手动向下滚动。观看可能影响推荐。

每条采集约 8 秒无声画面（4 fps），用系统 Vision 读取可见标题和作者，按标题近似去重。只保存通过推荐栏和标题检查的片段。默认 10 条，最多 20 条，整轮预算约每条 45 秒，可能少于目标。中文栏位、窗口尺寸、背景对比度和客户端更新都会影响识别。建议核对广告、重复和误读。时间码从采样开始，无法回到原帖。原始帧和片段保存在 Unscroll 数据目录的 Captures 下。后续沿用 fetch 和 digest。

### 本地存档与 MP4

已有视频可以离线导入，无需微信、下载器、小红书登录或模型密钥。wechat-channels 来源只处理用户已有的文件，不会打开微信或抓取推荐页。单独使用命令行可生成摘录版。

```sh
unscroll scan --source wechat-channels --input "$HOME/Movies/Channels" --limit 10000
```

若经常使用，创建 `~/Library/Application Support/Unscroll/sources.json`（或放在 `UNSCROLL_HOME` 下）。示例路径请换成自己的绝对路径。只需要配置实际使用的来源。显式指定 --input 时使用独立配置，若要同时使用外部索引、数据库或作者名，请一并提供相应参数。

```json
{
  "wechat-channels": { "input": "/path/to/channels", "author": "示例作者" },
  "local": { "input": "/path/to/clips" }
}
```

然后对 Codex 说「用视频号本地存档做一份简报」或「把小红书推荐和视频号本地视频合成一期」。也可以直接执行 `unscroll scan --source xiaohongshu,wechat-channels`。多来源独立计数、交错排列，后续用同一个 fetch 和 digest 流程。在这个组合中只有小红书会发起网络请求。

- 每次重新扫描顶层非隐藏 MP4，按修改时间从新到旧排序，忽略空文件和软链接。纯本地扫描最多 10000 条。先索引，fetch 才复制选定视频并生成 12 帧。
- 自动识别目录下的 `transcripts/catalogue.csv`，也可指定 `--csv` 或配置 `csv`。UTF-8 表头需要 `video`（视频文件名），可带 `title,categories,text,author`。同名 TXT 优先于 CSV 的 text，先查视频旁边，再查索引所在目录。已有转写会显示在简报里，不必重复转录。没有时间戳的文本不用于精确定位。
- 视频号可用 `--db` 或配置 `db` 指向已有 wx_video_download SQLite 文件。以只读方式按下载文件名和字节数关联 content 和 download_resource，仅取视频号作品 ID。无需数据库也能导入。对兼容的旧库测试过，其他版本若表结构变化，请移除 db 配置。
- 从 v0.2 起，简报成功生成后才记录入选条目。后续扫描默认按来源和 ID 排除这些条目，删除对应期目录会移除其记录。无平台 ID 时按文件名、字节数、修改时间识别，改名可能重新出现。跨平台同内容尚不做语义去重。回顾旧资料可加 `--include-seen`。

### 连接小红书

Unscroll 使用 [xiaohongshu-mcp v2.8.1](https://github.com/xpzouying/xiaohongshu-mcp/releases/tag/v2.8.1) 的本地只读接口。单独下载该版本的登录助手和服务端，按发布页校验文件摘要。下面假设两个 macOS arm64 文件位于下载目录。

```sh
home="${UNSCROLL_HOME:-$HOME/Library/Application Support/Unscroll}"
mkdir -p "$home/MCP"
chmod 700 "$home/MCP"
install -m 700 ~/Downloads/xiaohongshu-mcp-darwin-arm64 "$home/MCP/mcp"
install -m 700 ~/Downloads/xiaohongshu-login-darwin-arm64 "$home/MCP/login"
unscroll login xiaohongshu
unscroll doctor
```

登录由你在助手窗口中完成。首次启动可能需要下载助手使用的浏览器。doctor 检查文件和命令是否存在，实际会话状态在采集时检查。网页端登录可能影响另一台设备的网页会话。

## 个性化与手动编辑

可选，在 Unscroll 数据目录下创建 `profile.json`。用你希望看到的主题代替示例。

```json
{"name":"Reader","interests":["建筑","摄影","开源"],"context":"优先有操作演示的教程，保留一条意外发现。"}
```

直接在 Codex 说 **帮我刷一下小红书**。默认按设备本地日期生成新一期，尽量选出 10 条。需登录有效、网络可用，并允许 Codex 访问命令和数据目录。遇到验证请手动完成。不会定时后台运行。

```sh
unscroll run --limit 40 --top 5 --open  # 无模型的原文摘录版
unscroll open                          # 最近成功生成的一期
```

自行编辑或接入其他助手时，可以分步调用。以下示例使用小红书。

```sh
unscroll scan --source xiaohongshu --batches 5
# 将返回的 dir 赋给 DIR，按 brief.json 的 number 选择
unscroll fetch --dir "$DIR" 1 2 3
# 查看 notes.json、视频分镜和图集，按下方 Skill 的示例编写 JSON
unscroll digest --dir "$DIR" --stdin < my-selection.json
unscroll open --dir "$DIR"
```

详见 [Skill 工作流及字段格式](skills/unscroll/SKILL.md)。重复 fetch 复用成功条目。小红书每批读取一次推荐首页，按 ID 去重，未增长则停止。默认最多 5 批，限制 6 批或 200 条，实际数目可能较少。单次选取最多 20 条。小红书视频取较小的可用流，限制 180 MB，单张图片 12 MB，单篇最多 50 张。无法获取的媒体会报告并跳过。站点变化可能使助手不可用。

## 数据与边界

- 每次采集生成独立的 Digests/YYYY-MM-DD-随机后缀 目录。保留整个目录以离线阅读，定期清理不需要的文件。原帖链接可能过期。
- 登录状态、签名链接、媒体、兴趣和简报属于私人数据。即使只分享 index.html，也可能暴露昵称和含签名参数的原帖链接。不要把数据目录放进公共仓库或部署到公开网站。模型阅读内容时可能将你选择的素材发送到所使用的模型服务。
- 小红书 MCP 只监听本机回环地址，运行时生成临时令牌。收藏仅保存在当前浏览器。浏览可能改变推荐。请遵守平台规则和内容使用权限，仅处理有权访问和使用的内容。

## 贡献新插件

贡献新来源只需提交 `channels/<id>/` 文件夹。参见 [插件开发指南](CHANNELS.md)，内含可直接运行的文章插件。无需修改 CLI、Skill 或渲染器。视频号本地存档和在线采样分属两个目录，移除 `channels/wechat-live/` 后仍可读取存档。已经取回内容的简报可离线重建，尚未取回的条目仍需要对应插件。

请只提交源码、文档和合成测试用例。插件与 CLI 在同一进程权限下运行，安装前请审查来源和代码。运行 `npm test` 做离线测试。MIT 许可仅覆盖本项目代码和文档，第三方工具和内容不包含在发行包内。
