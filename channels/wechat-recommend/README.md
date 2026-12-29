# 视频号直推 · 实验插件

使用已登录的 Mac 微信和单独安装的 [wx_channels_download](https://github.com/ltaoo/wx_channels_download)。实测下载器为 v261123。依赖微信页面内部方法，升级可能失效。只用于获准访问和下载的内容。移除此目录即可停用，不影响存档或窗口采样插件。

## 首次配置

在仓库之外为下载器建立专用目录。目录内需有受信任的 `wx_video_download`、已初始化的 `data.db` 和 `media/`。将下面的来源合并到 Unscroll 数据目录的 `sources.json`，替换为真实绝对路径。不要把这个文件提交到 Git。

```json
{
  "wechat-recommend": {"directory": "/absolute/isolated/downloader", "quota": 100}
}
```

## Skill 默认的托管采集

托管模式生成独立的一次性配置，不读取下方手动模式的 YAML。仅支持 macOS Wi-Fi 的 HTTP 和 HTTPS 代理均已关闭且地址均为 127.0.0.1、端口为 2023、无身份验证的环境。遇到不同配置会停止。

```sh
UNSCROLL_MANAGED_PROXY=1 unscroll scan --source wechat-recommend
```

在允许临时使用系统代理的情况下执行。其他应用流量也可能经过下载器。等待 OPEN_CHANNELS_NOW 后打开微信推荐页。工作进程单独管理下载器和开关，下载核验结束、超时、CLI 断开或异常时先还原并回读代理，再停止本次下载器。总超时为 570 秒。若用户另行修改了代理地址，保留新地址并告警。系统崩溃或工作进程被强制杀死后仍需核对两个开关和残留的一次性文件。插件不会安装根证书。25 秒未收到握手时发送 RECONNECT_CHANNELS_ONCE，授权后由 Skill 通过原生界面重启一次微信。只有 CHANNELS_CONNECTED 之前能恢复，保持相同进程与配额，已发出请求后不会自动重跑。

## 手动采集

1. 使用上述专用目录。手动模式下不要设置 `UNSCROLL_MANAGED_PROXY`。
2. 在下载器配置里设置 `inject.globalScript` 为 `unscroll-once.js`，`download.dir` 为上述 media 的绝对路径，`download.filenameTemplate` 为 `"{{id}}"`。使用后台下载，关闭自动批量下载，API 只监听本机。首次运行前核对下载器版本、网络代理和证书设置。
3. 执行 `unscroll scan --source wechat-recommend`。看到 Ready 后启动下载器并打开一次微信视频号推荐页。扫描会直接创建下载任务，最多 100 条，过滤已入选 ID 后再创建下载任务。若下载器需要系统代理、重启或缓存清理，先征得用户明确同意并安排恢复。手动模式不修改系统或启动微信。
4. 插件在本机随机端口等待 4 分钟，仅接受一次启动。两个方法各使用独立游标，按配额调整页数，100 条时每个最多 17 页。遇到非零响应停止。仅排除明确标为广告的对象，仍需人工筛选。拿到清单后最多等 5 分钟检查本地下载记录。检查 Verified downloads 和扫描条数。完成或出错后退出下载器，核实原代理已恢复。若进程被强制终止，确认已无活动扫描，再移走残留的 unscroll-once.js。
5. 以实际编号运行 `unscroll fetch --dir "$DIR" 1 2`。仅使用数据库中任务成功且 ID、文件名、字节数匹配的 MP4。检查文件变更和时长后生成分镜。语音转写、筛选和摘要沿用 Unscroll Skill。文件是平台下发的播放版本，清晰度取决于下载器设置。

不会读取播放历史或操作滚动。临时脚本只向本地扫描器提交 ID、标题、作者、时长及分页统计。下载器自身仍会在本机保存任务和媒体信息。目录、配置、日志、数据库和简报请勿提交。
