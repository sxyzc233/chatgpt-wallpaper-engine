# ChatGPT（Codex 桌面端）壁纸背景改造（chatgpt-host）

让 Windows 上的 ChatGPT / Codex 桌面端（Microsoft Store 包 `OpenAI.Codex`，进程 `ChatGPT.exe`）也使用 Wallpaper Engine 壁纸做背景，视觉风格与 Qoder 改造保持一致：

- 主对话区 / 侧栏 / 输入框底部全部透明，清晰露出壁纸；
- 左侧栏背景、激活 / 悬停的会话项、用户气泡、行内代码与代码块卡片、输入框与模型胶囊为分层毛玻璃；
- 次级页面已覆盖：**dot**（消息面板透明、气泡 / 控件胶囊毛玻璃）、**资料空间 / 插件**（顶部 `productTopInset` 表头白条与圆角底板清除）、**设置页全部标签页**（右侧 `electron:bg-surface` 实色壳清除，内容列改为毛玻璃卡片，标签栏底部渐变与计费限额实色面板清除）；
- 去掉主面板白色 backing 层、顶部渐隐与底部白色条带等区域边界；
- 菜单 / 对话框 / 弹层保持高不透明度毛玻璃，保证可读；
- 壁纸播放、切换、轮播复用 `qoder-host` 的宿主服务（`127.0.0.1:24510`），但**配置独立**：ChatGPT 与独立面板只读写 `chatgpt-settings.json` + `chatgpt-host-bg.json`，Qoder 仍用自己的 `settings.json` + `host-bg.json`，两边互不影响。另提供**独立控制面板** `http://127.0.0.1:24510/panel`（开始菜单快捷方式「ChatGPT 壁纸面板」），选壁纸 / 调参数 / 轮播不再需要打开 Qoder 应用。

> 非官方改造：不修改 `C:\Program Files\WindowsApps\OpenAI.Codex_*` 安装目录内的任何文件，也不改动应用 asar。通过包装快捷方式让 ChatGPT 带 `--remote-debugging-port=24610` 启动，由本机注入器（CDP）在页面文档开始时注入 `theme.js`、放宽 CSP、加载 `theme.css`，并挂载壁纸 iframe。
>
> 完整留档（原理、DOM 诊断过程、样式分层、启动期拦截处理、排障、升级适配、验收）见 [WORKGUIDE.md](WORKGUIDE.md)。

## 使用

1. 完全退出 ChatGPT / Codex（窗口和托盘 / 后台进程都要退出；任务管理器里确认没有 `ChatGPT.exe`）。**壁纸改造只在通过包装快捷方式启动时生效**；ChatGPT 已在运行时再双击快捷方式不会让已运行实例开启调试端口。
2. 双击开始菜单的 **ChatGPT** 快捷方式。启动链：
   `ChatGPT.lnk` → `wscript.exe chatgpt-host\launch-chatgpt-wallpaper.vbs`
   → 检查 / 隐藏启动共享宿主 `qoder-host\host-server.mjs`（24510）
   → 检查 / 隐藏启动注入器 `chatgpt-host\injector.mjs`（24620）
   → 启动 `chatgpt-desktop.exe --remote-debugging-port=24610`
   → 注入器连接 CDP、开启 `Page.setBypassCSP`、注册文档开始脚本；等 ChatGPT 外壳稳定后 `Page.reload` 一次，使 CSP 绕过与 `theme.js` 对当前文档生效。
3. 选壁纸 / 调参数用**独立控制面板**（见下节）：开始菜单的「ChatGPT 壁纸面板」，或双击 `chatgpt-host\open-wallpaper-panel.vbs`，或在浏览器打开 `http://127.0.0.1:24510/panel`。它由共享宿主直接提供，不需要启动 Qoder 应用。ChatGPT 与面板使用独立配置 `%APPDATA%\qoder-wallpaper-engine\chatgpt-settings.json`（`lastWallpaperId`、轮播、隐藏等）与 `chatgpt-host-bg.json`（外观与启用开关）：首次启动宿主时从 Qoder 当时的配置复制一份初值，之后与 Qoder 的 `settings.json` / `host-bg.json` 完全独立，在面板或 Qoder 插件任一侧切换壁纸 / 调参数只影响各自应用，约 1.5 秒内热同步到 ChatGPT 或 Qoder 背景，无需重启。

宿主不可用（比如 Node 未找到或 24510 启动失败）时，启动器会回退为不带调试端口的原版 ChatGPT 启动，不会卡死。

## 独立控制面板（不依赖 Qoder 应用）

**打开方式**（任选其一，宿主不在线时会自动隐藏启动 `qoder-host\host-server.mjs`）：

- 开始菜单搜索 **ChatGPT 壁纸面板**（`install-shortcuts.ps1` 创建的 `ChatGPT 壁纸面板.lnk`）；
- 双击 `chatgpt-host\open-wallpaper-panel.vbs`（无黑框）；
- 浏览器访问 `http://127.0.0.1:24510/panel`。

脚本优先用 Edge 应用窗口（`msedge.exe --app=http://127.0.0.1:24510/panel --window-size=1440,920`）打开，未安装 Edge 时回退默认浏览器。面板只依赖 Node.js 与仓库内本机宿主（`qoder-host/host-server.mjs`、`panel.html/css/js`、`frame.*`），**无需启动 Qoder 应用，也不经过 Qoder 插件**；如果 ChatGPT 壁纸启动器已经把宿主拉起来，面板直接连上即可。

**面板能力**：

- **实时预览**：主区域用 `/__wpbg/frame?profile=chatgpt` 嵌入当前壁纸 iframe，清晰显示壁纸；顶栏、壁纸库、设置、状态栏、卡片为分层毛玻璃，主区无边界线；
- **壁纸库**：搜索标题 / 标签，按 全部 / 场景（含预设）/ 网页 / 视频 / 图片 / 幻灯片 / 自定义 筛选；卡片显示预览、类型、来源、当前标记；点击卡片立即切换（写 `chatgpt-settings.json` 的 `lastWallpaperId` 并清空 `chatgpt-host-bg.json` 的 `wallpaperId` 覆盖）；
- **管理**：隐藏 / 恢复壁纸（只影响列表与轮播，不删文件；设置里可勾选「显示已隐藏的壁纸」）、删除自定义壁纸（需点两次确认）、导入本地图片 / 视频（在文本框填本地绝对路径，每行一个，只复制副本到上传目录）、配置自定义壁纸目录、重新扫描；
- **外观**：启用 / 关闭壁纸与毛玻璃（关闭后 ChatGPT 恢复原生界面）、ChatGPT 玻璃层强度、壁纸模糊 / 压暗 / 亮度 / 饱和度、视频静音；滑块改动约 120ms 防抖写入 `chatgpt-host-bg.json`，主区预览同步变化，ChatGPT 窗口约 1.5 秒同步；
- **自动轮播**：宿主后台定时器按 ChatGPT 配置执行（不再依赖 Qoder 插件页面是否打开），可设开关、间隔秒数（10–86400）、随机顺序；每 5 秒检查一次是否到期，跳过隐藏与不支持的壁纸；
- 所有操作只写入 `%APPDATA%\qoder-wallpaper-engine\chatgpt-settings.json` 与 `chatgpt-host-bg.json`，不会改动 Qoder 的 `settings.json` / `host-bg.json`；面板每 1.5 秒轮询 `/__wpbg/state?profile=chatgpt` 刷新当前壁纸与宿主状态，多窗口同时开也能保持同步。

**宿主面板 API**（`qoder-host/host-server.mjs`，全部只操作 ChatGPT 配置）：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/panel`、`/panel/panel.css`、`/panel/panel.js` | 面板静态页面 |
| GET | `/__panel/library` | ChatGPT 快照：`wallpapers`、`hidden`、`host`、`settings`、`state.wallpaper` |
| POST | `/__panel/play` `{id}` | 切换 ChatGPT 壁纸（写 `chatgpt-settings.json`） |
| POST | `/__panel/host` | 修改 `chatgpt-host-bg.json`：`enabled / blur / dim / panel / brightness / saturate / videoMuted / wallpaperId` |
| POST | `/__panel/settings` | 修改 `chatgpt-settings.json`：`carousel / libraryPaths / muted / volume / pauseWhenHidden / scene / webSandbox / localAssets` |
| POST | `/__panel/hidden` `{id, hidden}` | 隐藏 / 恢复壁纸（ChatGPT 配置） |
| POST | `/__panel/import` `{paths: []}` | 导入本地绝对路径文件到自定义壁纸库 |
| POST | `/__panel/remove` `{id}` | 删除 `source === "custom"` 的自定义壁纸副本 |
| POST | `/__panel/rescan` | 立即重新扫描并返回最新快照 |

## 更新后重新应用（reapply）

ChatGPT / Codex 是 Microsoft Store 包（`OpenAI.Codex`），每次更新会更换 `C:\Program Files\WindowsApps\OpenAI.Codex_<新版本>_*` 路径：

- **快捷方式**：包装后的快捷方式指向 `wscript.exe chatgpt-host\launch-chatgpt-wallpaper.vbs`，启动器每次动态解析别名 / `Get-AppxPackage OpenAI.Codex`，所以主体能自动跨版本；但快捷方式图标记录的是带版本号的旧 exe 路径，更新后会变成空白 / 旧图标，需要刷新。
- **后台服务**：更新后若 ChatGPT 正在运行并替换了版本，先完全退出 ChatGPT（含托盘和残留 `ChatGPT.exe`）再走快捷方式，注入器会自动连上新实例；旧注入器进程常驻也没关系，空闲会自行退出。
- **页面样式**：更新可能改变页面结构或 CSS 模块哈希类名，导致个别区域重新变白；此时重新跑一次探针并按 `WORKGUIDE.md` 更新 `theme.css` 即可。主题文件本身不在安装目录内，不会被商店更新覆盖。

每次 ChatGPT / Codex 更新后（或发现壁纸没生效时），双击：

```
chatgpt-host\reapply-wallpaper.cmd
```

它会：确保共享宿主（24510）与注入器（24620）健康 → 重新包装快捷方式并修正旧版本图标 → 检查运行中的 ChatGPT 是否带调试端口和注入状态，并打印 `status:` 结论。

如果 ChatGPT 当时正在运行（尤其是不带调试端口启动的原生实例），使用带重启的版本（或给 `.cmd` 传参）：

```
powershell -NoProfile -ExecutionPolicy Bypass -File chatgpt-host\reapply-wallpaper.ps1 -RestartChatGPT
```

脚本会结束现有 `ChatGPT.exe` / `chatgpt-desktop.exe` 进程树并通过壁纸启动器重新拉起，随后等待注入器附加。注意：重启有概率丢失 ChatGPT 窗口里未发送的输入草稿，建议先保存。

## 一键重置并启动 GPT（start-gpt-wallpaper）

每次想直接用壁纸模式打开 ChatGPT（尤其是重启 Windows 后 GPT 被系统 / AppX 入口拉起、壁纸没生效时），双击桌面 / 开始菜单快捷方式 **「GPT 壁纸一键启动」**，或直接运行：

```
chatgpt-host\start-gpt-wallpaper.cmd
```

它会按顺序：确保共享宿主（24510）健康 → 重启注入器（24620）→ 重新包装 / 修复 ChatGPT 快捷方式 → 关闭所有正在运行的 ChatGPT（含托盘与子进程）→ 通过壁纸启动器带 `--remote-debugging-port=24610` 重新启动 ChatGPT → 等待注入器附加成功并打印 `status:`。即使 ChatGPT 当前没运行也会直接启动。与 `reapply-wallpaper.cmd` 的区别：`reapply` 只检查、不强制重启也不负责拉起未运行的 ChatGPT；本脚本每次都会完整重置并启动，代价是会关闭当前 ChatGPT（未发送的输入草稿可能丢失）。失败时窗口会暂停并提示查看 `%APPDATA%\qoder-wallpaper-engine\chatgpt-host.log` 与 `launcher.log`。

## 结构

```
chatgpt-host/
├── injector.mjs                  # 注入器 + 主题服务：HTTP 127.0.0.1:24620，CDP 连接 24610
├── theme.js                      # 文档开始注入：壁纸 iframe、CSS 链接、状态轮询、CSS 失败重试、诊断上传
├── theme.css                     # 分层毛玻璃主题（仅 html[data-chatgpt-wp="on"] 生效）
├── launch-chatgpt-wallpaper.vbs  # 快捷方式入口：健康检查 + 启动 ChatGPT（带调试端口）
├── open-wallpaper-panel.vbs      # 独立控制面板入口（无黑框；开始菜单「ChatGPT 壁纸面板」指向它）
├── open-wallpaper-panel.ps1      # 补起宿主 24510 并用 Edge 应用窗口打开 /panel
├── install-shortcuts.ps1         # 包装 ChatGPT / Codex 快捷方式，并创建「ChatGPT 壁纸面板」快捷方式
├── restore-shortcuts.ps1         # 从 .chatgpt-wallpaper.bak 还原快捷方式（同时移除面板快捷方式）
├── reapply-wallpaper.ps1         # 更新后一键重新应用：服务/快捷方式/注入检查，可选 -RestartChatGPT
├── reapply-wallpaper.cmd         # 双击入口（调用上面的 ps1，结束后 pause）
├── start-gpt-wallpaper.ps1       # 一键重置并启动 GPT：重启注入器 + 重包装快捷方式 + 重启 ChatGPT + 等待附加
├── start-gpt-wallpaper.cmd       # 双击入口（快捷方式「GPT 壁纸一键启动」指向它；失败时 pause）
├── README.md                     # 本文件：使用、配置、排障
└── WORKGUIDE.md                  # 详细工作指导留档
```

关键点：

- **为什么用 CDP**：ChatGPT 桌面端页面源是 `app://-/index.html`，不像 Qoder 那样可以通过 `ELECTRON_RENDERER_URL` 代理页面；且 CSP 为 `default-src 'none'`。所以由注入器经 CDP 设置 `Page.setBypassCSP({enabled:true})`、`Page.addScriptToEvaluateOnNewDocument`，**等页面外壳稳定后再 `Page.reload` 一次**。注意：`Page.setBypassCSP` 只对新文档生效，原地 `Runtime.evaluate(theme.js)` 注入仍会被 CSP 拦（fetch / link / iframe 全部失败），必须重载；但启动早期立即重载会与 Electron 启动加载竞争并弹出 “ChatGPT failed to start (ERR_FAILED)”，因此要等 `document.readyState==='complete'`、`#root` 有内容且有侧栏 / `main` 后再多等约 0.9 秒才重载。若新文档里 `window.__chatgptWp.state()` 已可用（说明脚本已在文档开始运行且状态可达），则跳过重载，避免重连时循环刷新。
- **背景层**：`theme.js` 在 `<html>` 下挂 `#chatgpt-wp-bg`（内含指向共享宿主 `http://127.0.0.1:24510/__wpbg/frame?profile=chatgpt` 的 iframe，覆盖视口 106% 并居中偏移）与 `#chatgpt-wp-scrim`；`#root` 提升到 `z-index:1`。
- **状态同步**：`theme.js` 每 1.5 秒拉取 `http://127.0.0.1:24620/__cwp/state`（注入器代理宿主 `/__wpbg/state?profile=chatgpt` 并附带主题版本），把 `chatgpt-host-bg.json` 的 `panel / blur / dim / brightness / saturate` 写入 `--chatgpt-wp-*` 变量；`theme.css` 变化时注入器检测 hash 变化并自动重注入 / 重载。
- **启动期重试**：实测 ChatGPT 启动早期渲染进程发往 `127.0.0.1:24620` 的样式表 / 状态请求可能被拦截（`ERR_BLOCKED_BY_CLIENT`，资源计时 `status=0`），稍后恢复。`theme.js` 监听 `<link>` 的 `load/error`，加载失败或未确认加载时每 1.5 秒重试一次并带上新的查询串；该重试**独立于 state 轮询是否成功**，即使状态请求还在失败也会继续尝试，确保 `theme.css` 最终一定加载。
- 共享宿主与独立配置：`qoder-host/host-server.mjs` 负责壁纸库、播放、轮播与两套配置（Qoder：`settings.json` + `host-bg.json`；ChatGPT / 面板：`chatgpt-settings.json` + `chatgpt-host-bg.json`）。注入器、`theme.js`、面板都显式带 `profile=chatgpt`，只读写 ChatGPT 配置。数据目录 `%APPDATA%\qoder-wallpaper-engine\`，ChatGPT 侧日志 `chatgpt-host.log`、`chatgpt-diag.json`、`launcher.log`。

## 配置

ChatGPT 独立配置 `%APPDATA%\qoder-wallpaper-engine\chatgpt-host-bg.json`（首次启动宿主时从 Qoder 当时的 `host-bg.json` 复制一份初值，之后互不影响；面板修改的也是这个文件）：

```json
{
  "enabled": true,
  "blur": 0,
  "dim": 0.12,
  "panel": 0.72,
  "brightness": 0.92,
  "saturate": 1.08,
  "videoMuted": true,
  "wallpaperId": null
}
```

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `enabled` | `true` | `false` 时移除壁纸层与主题，ChatGPT 恢复原生外观（约 1.5 秒热生效） |
| `blur` | `0` | 背景壁纸整体模糊 px；默认 0 保持壁纸清晰，毛玻璃只作用在界面层 |
| `dim` | `0.12` | 壁纸压暗遮罩不透明度 |
| `panel` | `0.72` | 所有玻璃层的总缩放；`theme.css` 再推导出 `--chatgpt-wp-sidebar / input / glass / card / chip` |
| `brightness` / `saturate` | `0.92` / `1.08` | 壁纸亮度 / 饱和度 |
| `wallpaperId` | `null` | 指定壁纸；`null` 时跟随 ChatGPT 配置 `chatgpt-settings.json` 的 `lastWallpaperId`（面板选择 / 轮播） |

深色主题（`html[data-theme*="dark"]` / `html.dark`）自动把表面基色从 `255,255,255` 切到 `20,24,22`，并整体提高玻璃不透明度。

ChatGPT 的壁纸选择、轮播与隐藏列表在 `chatgpt-settings.json`（结构同插件的 `settings.json`），与 Qoder 的 `settings.json` / `host-bg.json` 完全隔离。只有首次启动宿主且这两个文件不存在时才会从 Qoder 配置复制初值；已有文件不会被覆盖。

## 排障

- **界面是原生白色，没有壁纸**：依次检查
  1. `curl http://127.0.0.1:24620/health`：`attached` 应为 `true`、`targetUrl` 为 `app://-` 开头；若 `attached:false` 说明 ChatGPT 不是带 `--remote-debugging-port=24610` 启动的（先完全退出再走快捷方式）。
  2. `curl http://127.0.0.1:24620/__cwp/diag`：`theme.wp` 应为 `"on"`，`css.loaded` 应为 `true`，`frameStatus.status` 应为 `web-ready`。
  3. `%APPDATA%\qoder-wallpaper-engine\launcher.log` 中 `[chatgpt]` 行确认启动目标与参数；`chatgpt-host.log` 确认 attached / reloaded。
- **刚打开瞬间透明、几秒后变白**：说明 `theme.css` 首次请求被启动期拦截且没有重试——当前 `theme.js` 已带重试；若升级后仍出现，检查 `css.loaded` 与资源计时。
- **壁纸不显示但界面透明**：`curl http://127.0.0.1:24510/health` 与 `/__wpbg/state?profile=chatgpt` 检查 ChatGPT 配置与当前壁纸；确认宿主 24510 正常运行。注意 `/__wpbg/state` 不带参数返回的是 Qoder 配置。
- **独立面板打不开 / 空白**：先确认 `curl http://127.0.0.1:24510/health` 返回 `"ok":true`；若宿主未启动，重跑 `chatgpt-host\open-wallpaper-panel.vbs`（会自动补起并写入 `launcher.log` `[panel]` 行），或手动 `node qoder-host\host-server.mjs`。面板 API 与页面由宿主直接提供，不需要 Qoder 应用；若 24510 被占用或 Node 路径特殊，可设 `%QODER_WP_NODE%`。
- **面板里列表不刷新 / 不同步**：面板每 1.5 秒轮询 `/__wpbg/state?profile=chatgpt`；点击「重新扫描」可强制重读壁纸库（Steam 创意工坊与自定义目录）。面板与 Qoder 插件各自读写独立配置，任一侧改动不会覆盖另一侧。
- **快捷方式未生效 / 更新后失效**：直接运行 `chatgpt-host\reapply-wallpaper.cmd`（内部先确保宿主 / 注入器，再执行 `install-shortcuts.ps1` 重新包装并修正旧版本图标，最后检查运行中的 ChatGPT 与注入状态；需要自动关闭并重新打开 ChatGPT 时用 `reapply-wallpaper.ps1 -RestartChatGPT`）。原快捷方式只备份一次，扩展名 `*.lnk.chatgpt-wallpaper.bak`。`install-shortcuts.ps1` 会优先使用 `%LOCALAPPDATA%\Microsoft\WindowsApps\chatgpt-desktop.exe` 执行别名，找不到时用 `Get-AppxPackage OpenAI.Codex` 解析 `app\ChatGPT.exe`。
- **自定义可执行路径**：设置环境变量 `CHATGPT_WP_TARGET` 指向 `ChatGPT.exe` 可覆盖解析结果；`CHATGPT_WP_PORT` / `CHATGPT_CDP_PORT` / `QODER_WP_PORT` 可改注入器 / CDP / 宿主端口。

## 关闭 / 还原

- 临时关闭：在独立面板顶栏点「壁纸已开启」，或把 `chatgpt-host-bg.json` 的 `enabled` 改为 `false`（约 1.5 秒内 ChatGPT 恢复原生外观，宿主与注入器可继续保持运行；不影响 Qoder 的 `host-bg.json`）。
- 不再需要独立面板：删除开始菜单的 `ChatGPT 壁纸面板.lnk`（`restore-shortcuts.ps1` 也会移除），不影响 ChatGPT 壁纸。
- 彻底还原：
  1. 完全退出 ChatGPT；
  2. 运行 `powershell -ExecutionPolicy Bypass -File chatgpt-host\restore-shortcuts.ps1` 还原快捷方式（删除 `.chatgpt-wallpaper.bak` 备份）；
  3. 结束注入器进程：`Get-CimInstance Win32_Process | ? CommandLine -like '*injector.mjs*' | % { Stop-Process -Id $_.ProcessId -Force }`；宿主 24510 如不再供 Qoder 使用也可结束；
  4. 以后按普通方式（开始菜单快捷方式 / 任务栏 / 商店应用列表）启动 ChatGPT 即为原版界面。
- 注意：`restore-shortcuts.ps1` 会还原为包装前备份的原快捷方式（原目标可能是旧版本 Store 路径）；如果原快捷方式已失效，重新从开始菜单的 ChatGPT 条目创建，或直接启动 `%LOCALAPPDATA%\Microsoft\WindowsApps\chatgpt-desktop.exe`。

## 已验证环境

- Windows 11，ChatGPT / Codex 桌面端 Microsoft Store 包 `OpenAI.Codex` `26.1218.14179.0`（Electron，应用内显示 Codex），页面源 `app://-/index.html`，视口 2048×1104（2560×1380 @ DPR 1.25）。
- 真实账号 profile 实测（浅色主题，插件当前壁纸 `w3650880224` "Blue Archive | Kei"，网页壁纸）：聊天首页、长对话页均正常；主区完全透明，侧栏 / 激活会话项 / 用户气泡 / 输入框 / 项目 chip 呈毛玻璃；无白色 backing 面板、无顶部渐隐、无底部白条；**dot 页**主区透明、消息气泡与右上控件胶囊为毛玻璃；**资料空间 / 插件页**顶部白色表头条带与圆角底板已清除，仅留透明表头。
- 隔离 profile 实测（深色主题）：长对话、含表格 / 多代码块 / "已编辑文件" 卡片页面均正常，代码块与行内代码为毛玻璃卡片；模型 / 模式胶囊为 chip 玻璃。
- 设置页实测（真实 profile）：右侧 `electron:bg-surface` 实色壳与圆角 / 分隔线清除，主区露出壁纸；内容列 `[class*="group/settings"]` 为毛玻璃卡片；全部 23 个设置标签页逐一检查，除计费页粘性标签栏下方渐变带与限额实色面板（已改为透明 / 毛玻璃）及「应用快照」内嵌预览视频外，无大面积不透明表面。
- 配置独立实测（双向）：面板 `POST /__panel/host` / `play` / `settings` 只改 `chatgpt-host-bg.json` / `chatgpt-settings.json` 与 `/__wpbg/state?profile=chatgpt`、注入器 `/__cwp/state`，Qoder 的 `settings.json` / `host-bg.json` 与 `/__wpbg/state` 不变；反向临时修改 Qoder `host-bg.json` 时 ChatGPT 文件与状态不变；测试后四个文件精确恢复原值。
- 启动与恢复实测：完全退出 ChatGPT 后由 `reapply-wallpaper.ps1 -RestartChatGPT` 重新拉起，注入器等待应用外壳稳定后只 reload 一次，无 “ChatGPT failed to start / ERR_FAILED” 对话框；`/health` 显示 `attached:true`，`/__cwp/diag` 显示 `theme.wp="on"`、`css.loaded=true`、`frameStatus.status="web-ready"`，壁纸与毛玻璃正常。

## 开发辅助（仓库 `dev/`）

- `node dev/chatgpt-cdp.mjs <port> <outPng|-> [evalFileOrCode] [waitMs] [--reload]`：连接带调试端口的 ChatGPT 页面执行 JS / 截图（`Page.bringToFront` 后截图可用于真实窗口；后台窗口截图可能全黑）。
- `node dev/chatgpt-shot.mjs <port> <out.png> [waitMs]`：置前 + 等待 + 截图。
- `dev/chatgpt-probe-*.js`：DOM 探针（大面积不透明表面、覆盖层、侧栏项、渐隐 / 底栏、代码块 / 表格、次级页面白条与消息面板 `chatgpt-probe-secondary.js` 等），配合 `chatgpt-cdp.mjs` 的 `evalFileOrCode` 使用。
- `dev/inspect-chatgpt-links.ps1`：查看别名与 ChatGPT / Codex 快捷方式目标、参数、图标。
