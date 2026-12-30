# ChatGPT 桌面端 Wallpaper Engine 壁纸背景

把本机 Wallpaper Engine 壁纸库（WebGL 场景 / 网页 / 视频 / 图片）作为 Windows 上 ChatGPT / Codex 桌面端（Microsoft Store 包 `OpenAI.Codex`，进程 `ChatGPT.exe`）的界面背景，并把界面改成「清晰壁纸 + 分层毛玻璃」风格：

- 主对话区、侧栏、输入框底部透明，清晰露出壁纸；侧栏背景、会话项、气泡、代码块、输入框等为分层毛玻璃；去掉区域边界线；
- 覆盖 dot、资料空间 / 插件、设置页全部 23 个标签页等次级页面；
- 自带独立控制面板 `http://127.0.0.1:24510/panel`（搜索 / 筛选 / 切换 / 隐藏 / 导入 / 删除壁纸、外观滑块、后台轮播、实时预览），不需要打开 Qoder；
- 非官方改造：不修改 `C:\Program Files\WindowsApps\OpenAI.Codex_*` 安装目录内的任何文件，也不改应用 asar。通过包装快捷方式带 `--remote-debugging-port=24610` 启动 ChatGPT，由本机注入器经 CDP 在页面文档开始时注入 `theme.js` / `theme.css` 并挂载壁纸 iframe。

> 本仓库只包含 **ChatGPT 相关部分**：`chatgpt-host/` 注入器与主题、`qoder-host/` 共享本机宿主与独立控制面板、`qoder-wallpaper-engine/vendor/` WebGL 场景引擎。Qoder 应用侧的主题 / 插件未包含；宿主与配置文件名沿用 `qoder-host` / `qoder-wallpaper-engine` 路径，脚本依赖该目录结构。

## 快速开始

环境要求：Windows 10/11、Node.js 18+、Steam / Wallpaper Engine 壁纸库、已安装 ChatGPT 桌面端与「ChatGPT 壁纸面板」快捷方式（由脚本创建）。

1. 克隆或下载本仓库到任意目录（路径不要含中文空格更佳）。
2. 运行一次 `chatgpt-host\reapply-wallpaper.cmd`（或 `powershell -ExecutionPolicy Bypass -File chatgpt-host\reapply-wallpaper.ps1`），它会：
   - 确保宿主 `qoder-host\host-server.mjs`（24510）与注入器 `chatgpt-host\injector.mjs`（24620）在后台运行；
   - 执行 `chatgpt-host\install-shortcuts.ps1` 包装开始菜单 / 桌面 / 任务栏的 ChatGPT / Codex 快捷方式（首次包装前备份为 `*.lnk.chatgpt-wallpaper.bak`），并创建「ChatGPT 壁纸面板」快捷方式；
   - 检查注入状态。加 `-RestartChatGPT` 会自动关闭并重新打开 ChatGPT。
3. 完全退出 ChatGPT（含托盘后台进程），然后通过开始菜单的 **ChatGPT** 快捷方式启动。
4. 双击 `chatgpt-host\open-wallpaper-panel.vbs` 或访问 `http://127.0.0.1:24510/panel` 选择壁纸、调参数、开关轮播。

恢复原版：运行 `chatgpt-host\restore-shortcuts.ps1` 还原快捷方式并移除面板快捷方式，退出 ChatGPT 后按普通方式启动即可。也可以在面板里关闭「壁纸已开启」，或把 `%APPDATA%\qoder-wallpaper-engine\chatgpt-host-bg.json` 的 `enabled` 改为 `false` 临时关闭。

## 配置

数据目录：`%APPDATA%\qoder-wallpaper-engine\`

| 文件 | 说明 |
| --- | --- |
| `chatgpt-host-bg.json` | 外观与开关：`enabled`、`blur`、`dim`、`panel`、`brightness`、`saturate`、`videoMuted`、`wallpaperId`（`null` 时跟随 `lastWallpaperId`） |
| `chatgpt-settings.json` | `lastWallpaperId`、轮播 `carousel`、隐藏 `hidden`、自定义目录 `libraryPaths`、场景 / 沙箱设置等 |
| `chatgpt-host.log` / `chatgpt-diag.json` / `launcher.log` | 注入器 / 页面诊断 / 启动日志 |

宿主健康检查：`http://127.0.0.1:24510/health`；ChatGPT 状态：`http://127.0.0.1:24510/__wpbg/state?profile=chatgpt`；注入器状态：`http://127.0.0.1:24620/health`。

## 目录结构

```
chatgpt-host/                  # ChatGPT 侧：注入器、主题、启动 / 重应用 / 还原脚本与完整文档
├── injector.mjs               # CDP 注入器（24620）：附加页面、绕过 CSP、注入 theme.js、热重载 CSS
├── theme.js                   # 文档开始注入：壁纸 iframe、CSS 链接、状态轮询、失败重试、诊断上传
├── theme.css                  # 分层毛玻璃主题（仅 html[data-chatgpt-wp="on"] 生效）
├── launch-chatgpt-wallpaper.vbs  # 带调试端口启动 ChatGPT（快捷方式指向它）
├── open-wallpaper-panel.vbs/.ps1 # 打开独立控制面板
├── install-shortcuts.ps1 / restore-shortcuts.ps1
├── reapply-wallpaper.ps1 / .cmd  # 商店更新后一键重新应用
├── README.md                  # 使用、配置、排障
└── WORKGUIDE.md               # 原理、DOM 诊断、样式分层、踩坑、验收留档
qoder-host/                    # 共享本机宿主（24510）与独立控制面板
├── host-server.mjs            # 壁纸库扫描、播放状态、/__panel/* API、后台轮播、静态资源
├── frame.html / frame.css / frame.js   # 背景 iframe（WebGL 场景 / 网页 / 视频 / 图片）
└── panel.html / panel.css / panel.js   # 独立控制面板页面
qoder-wallpaper-engine/vendor/ # WebGL 场景引擎（MIT 许可，见 WEBWALLGL-LICENSE）
dev/                           # ChatGPT 侧开发辅助：CDP 截图 / 探针 / 诊断脚本
```

## 文档

- 使用说明：[chatgpt-host/README.md](chatgpt-host/README.md)
- 改造原理与复现：[chatgpt-host/WORKGUIDE.md](chatgpt-host/WORKGUIDE.md)

## 免责声明

本项目为个人非官方改造，与 OpenAI、Wallpaper Engine 官方无关。仅适用于 Windows 上的 ChatGPT / Codex 桌面端（`OpenAI.Codex`）；应用更新后页面结构或类名可能变化，届时需按 WORKGUIDE 更新 `theme.css` 并重跑 `reapply-wallpaper.cmd`。
