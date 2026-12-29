# 贡献一个 Channel

每个 PR 可以只包含一个 `channels/<id>/` 目录。目录名就是来源 ID，以小写英文字母开头，限小写字母、数字和连字符，最长 63 字符。它也是配置、历史去重和本地收藏的命名空间。维护同一个来源时保持 ID 稳定。两个不同来源可以使用同一个作品 ID。

## 最小可运行示例

新建 `channels/reading/channel.json`。

```json
{
  "apiVersion": 1,
  "label": "阅读示例",
  "usage": "仅在用户要求阅读示例时运行 unscroll scan --source reading。内容为本地演示文章。"
}
```

同目录新建 `index.mjs`。

```js
export default {
  scan({ limit }) {
    return [
      { id: "intro", title: "如何复查一份简报", kind: "article", origin: "imported" }
    ].slice(0, limit)
  },
  fetch(item) {
    if (item.id !== "intro") throw Error("Unknown article")
    return { author: "Unscroll", body: "把每一条结论与原始材料逐一对照，再检查是否遗漏了限制条件。" }
  }
}
```

在仓库根目录运行以下命令。用临时目录隔离测试历史。

```sh
export UNSCROLL_HOME="$(mktemp -d)"
node bin/unscroll.mjs channels --json
node bin/unscroll.mjs doctor --source reading
node bin/unscroll.mjs run --source reading --top 1
npm test
```

`run` 生成原文摘录。AI 编辑流程由 Skill 执行。重复测试时可加 `--include-seen`。把目录移出 channels 后，使用打印出的本期目录执行 `node bin/unscroll.mjs digest --dir "$DIR"` 仍能重建页面。

## Channel API v1

CLI 从磁盘读取清单。列出来源时不执行插件。扫描、取回、登录按选择加载入口模块，未指定来源的 doctor 会检查全部插件。无效清单会报告错误，已选来源不可用时不会静默改用其它来源。

- 清单必须包含上例的三个字段。usage 供用户和 Skill 选择来源，写明何时使用、运行前提、操作影响与证据限制。不要包含私人路径或凭据。
- 可选 `defaultLimit` 和 `maxLimit` 取 1 至 10000 的整数。各插件独立计算配额。未声明时使用 134 与本插件上限的较小值。scan 接收本插件的 limit 和 excludedIds 集合，建议在分页时排除这些历史 ID。核心仍会去重并截断超出部分。可用 `tag` 指定摘录标签，`sample: true` 专指无声采样片段。普通扩展请省略内置兼容项 `bareBookmark` 和 `defaultFor`。同一种默认来源缺失或冲突时需要显式指定 ID。
- 每个插件只接收自己在 `$UNSCROLL_HOME/sources.json` 中以 ID 为键的配置对象。新参数放入该对象。可通过清单 `flags` 声明接受已有的 input、csv、author、db、batches 选项。显式 input 使用独立配置，避免误用另一份存档的索引。混合扫描时每个命令行选项必须有唯一接收方。路径配置使用绝对路径。
- 入口默认导出对象。方法可同步或异步。上下文 ctx 提供 source、base 和 config。base 是 Unscroll 数据根目录。顶层导入不得发起请求、读取账号、启动应用或要求可选依赖。把可选依赖检查放到使用它的方法中。

| 方法 | 职责 |
| --- | --- |
| `scan({source, base, config, limit})` | 必需。插件负责分页、限量、认证与停止条件，返回可 JSON 序列化的候选数组。核心按来源轮流取条目并去重。 |
| `fetch(item, number, session, ctx)` | 必需。只取回选中项。工作目录为本期目录，number 从 1 开始。返回下表的详情。跨进程所需的作品定位信息随候选保存。fetch 的 config 来自持久配置。 |
| `connect(ctx, task)` | 可选。每组 fetch 共享一次连接。调用并等待 task(session)，在 finally 中释放资源。 |
| `fatal(error)` | 可选。返回 true 则中止取回，例如登录失效或平台限制。普通单条失败会记录并跳过。 |
| `doctor(ctx)`、`login(ctx)` | 可选。分别用于检查环境和用户主动登录。 |

候选必填字符串 id、title 和 kind。id 是稳定的非空字符串，最长 256 字符。可带 HTTPS 原帖 url、origin、categories、transcript 和插件所需的私有定位字段。详情可带 title、author、body、transcript 等纯文本字段。核心负责绑定来源、编号和 ID，保存展示信息。禁止在候选中写入账号密码或会话 Cookie。

| kind | fetch 结果和文件 |
| --- | --- |
| article | 非空 body，纯文本，按原换行离线展示 |
| gallery | count 为 1 到 50，图片依次为 N-0.jpg、N-1.jpg 等 |
| video | duration 为正数秒，保存 N.mp4，调用 prepareVideo(file, N) 返回时长并生成 12 帧和 Grid |

插件可导入 `../../src/sdk.mjs` 中的 scanFolder、fetchFile、prepareVideo 和 probe。参考 `channels/local/index.mjs`。资源路径相对 import.meta.dirname 定位。避免导入其它插件或核心内部模块。核心兼容旧的 video 布尔字段，新增插件请使用 kind。

## 提交前检查

- 将离线测试放在插件目录下，命名为 `*.test.mjs`。覆盖空结果、稳定 ID、失败路径和清理。运行 npm test，它会把每个插件单独拷贝到没有其它来源的副本中检查入口。
- 默认打包 channel.json、运行时 .mjs 和 .swift 文件，排除 .test.mjs。用 npm pack --dry-run 检查产物。只提交代码、文档和合成用例，个人资料、媒体、登录状态和测试输出留在仓库外。
- 插件与 CLI 在同一 Node.js 进程执行，拥有相同权限。合并前审查代码与 usage。插件目录隔离不提供安全沙箱。停用时移走目录，下次 CLI 启动即生效。已经下载的内容和历史不会被删除。
