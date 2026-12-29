# Unscroll

**Keep the algorithm. Get your time back.**

用 Codex 将小红书推荐、视频号本地存档和 MP4 文件夹整理成一份读得完的本地 HTML 简报。界面用细线分栏显示摘要与原始画面。视频默认显示 12 帧，点击时间点播放。图集按原顺序编号，点击放大，用左右键翻页。可切到一分钟精选、视频、图集和本地收藏。

## 组成

- **CLI** 读取推荐、去重、取回媒体、用 FFmpeg 抽帧、生成离线页面。单独执行 run 只按兴趣关键词排序并摘录作者原文。
- **Codex Skill** 执行完整流程，根据个人偏好和上下文筛选，查看正文和画面，写摘要与具体建议，挑选值得播放的时间段。无需单独配置模型 API 密钥。模型处理遵循你所使用的 Codex 环境的数据设置。

## 安装

首版在 Apple Silicon Mac 验证。需要 Node.js 22.13+、FFmpeg（含 ffprobe）、Codex。中文口播转写可选用本地 Whisper CLI。CLI 没有 npm 运行时依赖。

```sh
git clone https://github.com/SonghaiFan/unscroll.git
cd unscroll
npm install -g .
mkdir -p "${CODEX_HOME:-$HOME/.codex}/skills"
ln -s "$PWD/skills/unscroll" "${CODEX_HOME:-$HOME/.codex}/skills/unscroll"
```

保持仓库路径稳定。已有同名命令或技能时先确认来源。打开新 Codex 会话后可以使用自然语言或显式指定 `$unscroll`。

### v0.2 · 视频号本地存档与 MP4

已有视频可以离线导入，无需微信、下载器、小红书登录或模型密钥。视频号来源只处理用户已有的文件，不会打开微信或抓取推荐页。单独使用命令行可生成摘录版。

```sh
unscroll run --source local --input "$HOME/Movies/Clips" --top 5 --open
unscroll scan --source wechat-channels --input "$HOME/Movies/Channels" --limit 10000
```

若经常使用，创建 `~/Library/Application Support/Unscroll/sources.json`（或放在 `UNSCROLL_HOME` 下）。示例路径请换成自己的绝对路径。只需要配置实际使用的来源。显式指定 --input 时使用独立配置，若要同时使用外部索引、数据库或作者名，请一并提供相应参数。

```json
{
  "wechat-channels": { "input": "/path/to/channels", "author": "示例作者" },
  "local": { "input": "/path/to/clips" }
}
```

然后对 Codex 说「用视频号本地存档做一份简报」或「把小红书推荐和视频号本地视频合成一期」。也可以直接执行 `unscroll scan --source xiaohongshu,wechat-channels`。多来源轮流取条目，共享总条数限制，后续用同一个 fetch 和 digest 流程。只有小红书会发起网络请求。

- 每次重新扫描顶层非隐藏 MP4，按修改时间从新到旧排序，忽略空文件和软链接。纯本地扫描最多 10000 条。先索引，fetch 才复制选定视频并生成 12 帧。
- 自动识别目录下的 `transcripts/catalogue.csv`，也可指定 `--csv` 或配置 `csv`。UTF-8 表头需要 `video`（视频文件名），可带 `title,categories,text,author`。同名 TXT 优先于 CSV 的 text，先查视频旁边，再查索引所在目录。已有转写会显示在简报里，不必重复转录。没有时间戳的文本不用于精确定位。
- 视频号可用 `--db` 或配置 `db` 指向已有 wx_video_download SQLite 文件。以只读方式按下载文件名和字节数关联 content 和 download_resource，仅取视频号作品 ID。无需数据库也能导入。对兼容的旧库测试过，其他版本若表结构变化，请移除 db 配置。
- 从 v0.2 起，简报成功生成后才记录入选条目。后续扫描默认按来源和 ID 排除这些条目，删除对应期目录会移除其记录。无平台 ID 时按文件名、字节数、修改时间识别，改名可能重新出现。跨平台同内容尚不做语义去重。回顾旧资料可加 `--include-seen`。
- 新来源在 `src/adapters.mjs` 注册 scan、connect、fetch，在 `src/platforms.cjs` 声明来源名、ID 格式及可选的原帖链接。输入媒体归一化后共享 `prepareVideo`、简报渲染和收藏逻辑。旧的 v0.1 数据默认归为小红书。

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

### 偏好

可选，在上述 home 下创建 profile.json。用你希望看到的主题代替示例。

```json
{"name":"Reader","interests":["建筑","摄影","开源"],"context":"优先有操作演示的教程，保留一条意外发现。"}
```

## 使用

直接在 Codex 说 **帮我刷一下小红书**。默认按墨尔本日期生成新一期，尽量选出 10 条。需登录有效、网络可用，并允许 Codex 访问命令和数据目录。遇到验证请手动完成。不会定时后台运行。

```sh
unscroll run --limit 40 --top 5 --open  # 无模型的原文摘录版
unscroll open                          # 最近成功生成的一期
```

想自行编辑或接入其他助手，可分步调用：

```sh
unscroll scan --limit 134 --batches 5
# 将返回的 dir 赋给 DIR，按 brief.json 的 number 选择
unscroll fetch --dir "$DIR" 1 2 3
# 查看 notes.json、视频分镜和图集，按下方 Skill 的示例编写 JSON
unscroll digest --dir "$DIR" --stdin < my-selection.json
unscroll open --dir "$DIR"
```

详见 [Skill 工作流及字段格式](skills/unscroll/SKILL.md)。重复 fetch 复用成功条目。小红书每批读取一次推荐首页，按 ID 去重，未增长则停止。默认最多 5 批，限制 6 批或 200 条，实际数目可能较少。单次选取最多 20 条。小红书视频取较小的可用流，限制 180 MB，单张图片 12 MB，单篇最多 50 张。无法获取的媒体会报告并跳过。站点变化可能使助手不可用。

## 数据与边界

- 每次采集生成独立的 Digests/YYYY-MM-DD-随机后缀 目录。保留整个目录以离线阅读，定期清理不需要的文件。原帖链接可能过期。
- 登录状态、签名链接、媒体、兴趣和简报属于私人数据。不要把数据目录放进公共仓库或部署到公开网站。模型阅读内容时可能将你选择的素材发送到所使用的模型服务。
- 服务只监听本机回环地址，运行时生成临时令牌。收藏仅保存在当前浏览器。浏览可能改变推荐。请遵守平台规则和内容使用权限，仅处理有权访问和使用的内容。
- 运行 `npm test` 做离线测试。MIT 许可仅覆盖本项目代码和文档，第三方工具和内容不包含在发行包内。
