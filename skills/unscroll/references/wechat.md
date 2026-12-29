# 视频号托管采集

仅在用户要求视频号直推时使用。要求 Mac 微信已登录，独立下载器已配置，用户允许临时使用 Wi-Fi 代理。说明其他应用的流量也可能经过下载器。不要安装证书、更改信任、清理缓存、切换账号或另开下载器。

## 保持一个扫描进程

下列两条命令按意图只选一条。将环境变量限定到该命令。保留终端会话，分别观察 stderr 的状态和 stdout 的最终 JSON。

```sh
# 仅视频号
UNSCROLL_MANAGED_PROXY=1 unscroll scan --source wechat-recommend
# 合刊
UNSCROLL_MANAGED_PROXY=1 unscroll scan --source wechat-recommend,xiaohongshu
```

1. 收到 `OPEN_CHANNELS_NOW` 后，通过原生界面打开微信 → 发现 → 视频号 → 推荐一次。不要模拟滚动或读取播放历史。
2. 收到 `CHANNELS_CONNECTED` 后等待翻页与下载。若 25 秒未握手，进程会提示 `RECONNECT_CHANNELS_ONCE`。仅在用户已授权自动恢复、仍未连接且没有发出推荐请求时，保持原进程，通过微信菜单正常退出一次，确认退出，再重开微信、选择原账号、进入推荐。不要强制退出或中断通话与传输。不要在连接后重启或重跑部分完成的扫描。
3. 无法恢复、需要用户确认、出现通话或传输提示、遇到验证或用户取消时，先向该扫描进程发送 SIGINT 并等待退出。不要让用户在代理开启时等待。工作进程总超时 570 秒。

## 确认恢复

只要启用了代理，成功和失败都检查 `Wi-Fi proxy restored and verified`。若缺失，立即执行以下只读检查。

```sh
networksetup -getwebproxy Wi-Fi
networksetup -getsecurewebproxy Wi-Fi
```

托管模式要求两项原先都关闭、地址为 127.0.0.1、端口 2023 且无认证。只恢复确认由本轮开启且仍指向这个地址的开关，随后回读两项。不得覆盖外部变更。恢复未确认时立即告知用户。

合刊会在代理恢复后继续读取小红书，等待最终扫描 JSON。核对 `Verified downloads`，视频号只从 scan.json 中同时有 name 和 size 的已核验条目选取详情。返回主流程编辑同一期简报。
