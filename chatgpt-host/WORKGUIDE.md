# ChatGPT（Codex 桌面端）壁纸界面改造工作指导（留档）

本文记录把 Windows 上 ChatGPT / Codex 桌面端改造成「清晰壁纸 + 分层毛玻璃」界面的完整方法、诊断过程、样式分层、启动链、踩坑与恢复方式，和 `qoder-host/WORKGUIDE.md` 配套阅读。

## 1. 最终目标视觉（与 Qoder 一致）

| 区域 | 处理 | 效果 |
| --- | --- | --- |
| 主对话区 / 设置 / 插件页 / 空白页 | 完全透明 | 清晰露出壁纸，无面板圆角、无边框、无阴影 |
| 设置页内容列 `[class*="group/settings"]` | 毛玻璃卡片（blur 16px、圆角 20px、内边距 20/24px） | 壁纸仍透出，设置行文字保持可读 |
| 设置页右侧实色壳 `[class*="electron:bg-surface"]` | 透明清除 | 去掉设置页专属的 `bg-surface` 实色与左上圆角 |
| 设置页粘性标签栏 `::after` / 计费限额面板 | 透明 / 毛玻璃 chip | 去掉标签栏下方深色渐变带与实色 info 面板 |
| 顶部应用菜单栏（文件 / 编辑 / 视图 / 帮助） | 透明 | 仅保留文字图标 |
| 左侧栏整体背景 | 毛玻璃（blur 22px） | 壁纸透过，不糊主区 |
| 左侧栏激活 / 悬停会话项 | 毛玻璃 chip（blur 16px） | 去掉原生灰色平涂 |
| 用户消息气泡 | 半透明蓝色毛玻璃 | 保留可读对比度 |
| 行内代码 / 小色块 chip、模型 / 模式胶囊 | 轻毛玻璃 chip（blur 10px） | 半透明底 + 细内高光 |
| 代码块 / 卡片（含表格容器等 surface-card） | 毛玻璃卡片（blur 16px） | `pre/code` 本身透明，避免叠加 |
| 输入框主体 | 毛玻璃（blur 24px） | 半透明、细边高光、投影 |
| 顶部渐隐 / 底部 footer 白条 / backing 白底 | 透明清除 | 不遮挡壁纸 |
| 菜单 / 对话框 / 列表 / Tooltip | 高不透明毛玻璃 0.94 + blur 18px | 保证可读 |

- 浅色主题表面基色 `255,255,255`，深色 `20,24,22`（按 `html[data-theme*="dark"]` / `html.dark` 自动切换，深色下各层不透明度整体调高）。
- 所有规则都限定在 `html[data-chatgpt-wp="on"]:not(#cwp-never)` 下：属性移除即恢复原生界面；`:not(#cwp-never)` 只用来提高选择器优先级，不会匹配任何真实元素。

## 2. 总体架构与原理

```
ChatGPT.lnk
  └─ wscript.exe chatgpt-host\launch-chatgpt-wallpaper.vbs
       ├─ 确保共享宿主  qoder-host\host-server.mjs   127.0.0.1:24510  (壁纸库/播放/两套独立配置)
       ├─ 确保注入器    chatgpt-host\injector.mjs     127.0.0.1:24620  (CDP 注入 + 主题 HTTP)
       ├─ 启动 chatgpt-desktop.exe --remote-debugging-port=24610
       └─ （可选）独立面板：open-wallpaper-panel.vbs → 确保宿主 → Edge --app=http://127.0.0.1:24510/panel
            └─ injector 轮询 http://127.0.0.1:24610/json/list
                 ├─ 连接 page target 的 CDP WebSocket
                 ├─ Page.enable / Runtime.enable
                 ├─ Page.setBypassCSP({enabled:true})       ← 绕过 default-src 'none' 的严格 CSP（只对新文档生效）
                 ├─ Page.addScriptToEvaluateOnNewDocument(theme.js)
                 └─ 等待页面外壳 stable（readyState=complete + #root 有内容 + 侧栏/main 已渲染）
                      ├─ 当前文档里 window.__chatgptWp.state() 已可用 → 跳过重载（避免循环刷新）
                      └─ 否则再等 ~0.9s → Page.reload() 一次
                           └─ theme.js 在 document-start 运行
                                ├─ 轮询 /__cwp/state（注入器代理宿主 /__wpbg/state?profile=chatgpt + 主题版本）
                                ├─ 设置 html[data-chatgpt-wp="on"] 与 --chatgpt-wp-* 变量
                                ├─ 挂 <link data-chatgpt-wp> → /__cwp/theme.css（失败自动重试，独立于 state 轮询）
                                ├─ 挂 #chatgpt-wp-bg > iframe(24510/__wpbg/frame?profile=chatgpt) 与 #chatgpt-wp-scrim
                                ├─ CSS 版本变化时刷新 link href（热更新）
                                └─ 上传 DOM 诊断 → /__cwp/diag → %APPDATA%\qoder-wallpaper-engine\chatgpt-diag.json
```

独立控制面板（不依赖 Qoder 应用，由共享宿主直接提供）：

```
ChatGPT 壁纸面板.lnk
  └─ wscript.exe chatgpt-host\open-wallpaper-panel.vbs
       └─ PowerShell 隐藏执行 open-wallpaper-panel.ps1
            ├─ 检查 http://127.0.0.1:24510/health，不健康则找 Node 隐藏启动 qoder-host\host-server.mjs
            └─ Edge --app=http://127.0.0.1:24510/panel --window-size=1440,920（无 Edge 则默认浏览器）
面板页面 panel.html/css/js（宿主静态提供）
  ├─ 主区 iframe /__wpbg/frame?profile=chatgpt 实时预览壁纸 + #scrim 压暗
  ├─ GET  /__panel/library                       初始快照（ChatGPT 配置：壁纸库 / 隐藏 / host / settings / state）
  ├─ POST /__panel/{play,host,settings,hidden,import,remove,rescan}
  └─ 每 1.5s GET /__wpbg/state?profile=chatgpt   刷新 ChatGPT 当前壁纸与宿主状态
宿主配置按 profile 隔离：
  Qoder   ↔ settings.json          + host-bg.json
  ChatGPT ↔ chatgpt-settings.json  + chatgpt-host-bg.json   （面板 / 注入器 / 独立轮播定时器）
```

为什么不能像 Qoder 一样用 `ELECTRON_RENDERER_URL` 代理页面：ChatGPT 桌面端页面源是 `app://-/index.html`，由应用内协议直接提供，不经过本地 HTTP 服务；因此改用 Electron 自带的远程调试端口，由本机注入器经 CDP 注入。

关键点：

- `theme.js` 在 document-start 时 `document.documentElement` 可能尚未创建，因此用 `start()` 尝试 + `MutationObserver(childList)` + `DOMContentLoaded` 兜底；`link` 先挂在 `<html>`，`DOMContentLoaded` 时移到 `<head>`。
- `Page.setBypassCSP`、`addScriptToEvaluateOnNewDocument` 绑定当前 CDP 会话 / 目标；注入器必须常驻并保持连接。`injector.mjs` 的 `tick()` 每秒检查 `/json/list`，目标消失或 WebSocket 断开时自动重新 attach，`theme.js` 文件变化时自动重注入并重载一次。
- **CSP 绕过必须配一次 reload**：原地 `Runtime.evaluate(theme.js)` 注入虽然能执行脚本（并挂上 `wp=on` / link / iframe），但当前文档仍是严格 CSP，`fetch(/__cwp/state)`、`theme.css`、壁纸 iframe 全被拒（`connect-src` / `frame-src` violation），界面保持原生白色。`Page.setBypassCSP` 只对之后新建的文档生效，因此首次 attach 后要对已加载文档 reload 一次。
- **reload 时机的两难（关键坑）**：启动早期（CDP 目标刚出现 1–3 秒内）立刻 `Page.reload` 会打断 Electron 的主加载，弹出 “ChatGPT failed to start. ERR_FAILED (-2) loading …text/html…” 对话框，之后 CDP 目标消失。正确做法是 `reloadWhenSettled()` 轮询 `pageSettled()`（`readyState==='complete'`、`#root` 子节点 > 0、存在 `aside.app-shell-left-panel` 或 `main`、`body.innerText` 非空），稳定后再等 ~0.9s 才 reload；reload 前再检查 `window.__chatgptWp.state()` 是否已可用（说明脚本已在文档开始运行且状态可达），可用则跳过，避免 WebSocket 重连 / 目标 id 变化时反复刷新。等待超时（40s）则标记 `cdp.needsReload`，由后续 tick 每秒重试。
- 注入器在从未见过目标 120 秒或目标消失 5 分钟后空闲退出；启动器每次会先做健康检查再补起。
- 共享宿主 CORS 为 `*`，因此 `app://-` 页面可以 fetch `http://127.0.0.1:24620` 与嵌入 `http://127.0.0.1:24510/__wpbg/frame?profile=chatgpt`。
- **双 profile 配置**（`host-server.mjs`）：`makeProfile(kind, settingsFile, hostFile)` 为 `qoder`（`settings.json` + `host-bg.json`）与 `chatgpt`（`chatgpt-settings.json` + `chatgpt-host-bg.json`）各自维护 `settings / host / live / fileSig`；`refreshDynamic()` 分别监听两边文件变化并更新各自 `live`；`buildState(profile)` 由 `/__wpbg/state?profile=chatgpt` 选择（缺省 `qoder`）；面板 `/__panel/*` 与后台轮播固定操作 `profileChatgpt`。首次启动时仅在 `chatgpt-*.json` 不存在时从 Qoder 当前值复制一次初值。

## 3. 文件结构

```
chatgpt-host/
├── injector.mjs                   # CDP 注入器 + 主题服务（:24620，CDP :24610，宿主 :24510）
├── theme.js                       # 注入脚本（挂载、变量、轮询、CSS 重试、诊断）
├── theme.css                      # 分层毛玻璃样式
├── launch-chatgpt-wallpaper.vbs   # 快捷方式入口（健康检查、补起服务、带调试端口启动）
├── open-wallpaper-panel.vbs       # 独立控制面板入口（开始菜单「ChatGPT 壁纸面板」）
├── open-wallpaper-panel.ps1       # 补起宿主 24510，用 Edge 应用窗口打开 /panel
├── install-shortcuts.ps1          # 包装 ChatGPT / Codex 快捷方式，并创建「ChatGPT 壁纸面板」快捷方式
├── restore-shortcuts.ps1          # 还原快捷方式并移除面板快捷方式
├── reapply-wallpaper.ps1          # 更新后一键重新应用（服务 / 快捷方式 / 注入检查，-RestartChatGPT 可重启）
├── reapply-wallpaper.cmd          # 双击入口（调用 ps1，结束后 pause）
├── README.md                      # 使用 / 配置 / 排障
└── WORKGUIDE.md                   # 本文档
```

独立面板相关文件（仓库 `qoder-host/`，由共享宿主直接托管）：

- `panel.html` / `panel.css` / `panel.js`：独立控制面板页面与逻辑（分层毛玻璃 + 主区透明实时预览，iframe 与状态轮询带 `profile=chatgpt`）；
- `host-server.mjs`：新增 `/panel*` 静态路由、`/__panel/*` JSON API、双 profile 独立配置、`writeSettings(profile)` 串行原子写入、后台轮播定时器（只操作 ChatGPT profile）。

数据文件（`%APPDATA%\qoder-wallpaper-engine\`）：

- `settings.json` + `host-bg.json`：**Qoder 专用**配置，由主机与 Qoder 插件读写，ChatGPT 面板不触碰。
- `chatgpt-settings.json` + `chatgpt-host-bg.json`：**ChatGPT / 面板专用**配置（`lastWallpaperId / 轮播 / 隐藏 / libraryPaths` 与 `enabled / panel / blur / dim / brightness / saturate / wallpaperId / videoMuted`）；首次启动宿主且文件不存在时从 Qoder 当时配置复制初值，之后独立演进。
- `chatgpt-host.log`：注入器日志（attach / reload / theme refreshed / diag received）。
- `chatgpt-diag.json`：`theme.js` 上传的最近一次 DOM 诊断（主题、视口、状态、iframe 状态、CSS 加载状态、大面积带背景节点列表）。
- `launcher.log`：快捷方式启动日志，ChatGPT 行以 `[chatgpt]` 开头。

## 4. 改造步骤（可复现）

### 步骤 1：确认环境

- Store 包：`Get-AppxPackage -Name OpenAI.Codex`，版本 `26.1218.14179.0`（x64），安装位置 `C:\Program Files\WindowsApps\OpenAI.Codex_*`，实际可执行文件 `...\app\ChatGPT.exe`。
- 执行别名：`%LOCALAPPDATA%\Microsoft\WindowsApps\chatgpt-desktop.exe`（0 字节 reparse point），可直接带参数启动：`chatgpt-desktop.exe --remote-debugging-port=24610`。
- 真实用户 profile：`%APPDATA%\Codex\web\Codex`，登录态保存在其中；不要直接清空或替换。
- 应用是 Electron（productName Codex，`openai-codex-electron`），页面 URL `app://-/index.html`（带 `?restoreLastRoute=1` 启动后恢复上次路由）。

### 步骤 2：确认 CDP 可用并隔离调试

- 启动带 `--remote-debugging-port=24610` 的实例（先完全退出已有实例，否则单实例转发不会带调试端口）。
- 访问 `http://127.0.0.1:24610/json/list`：存在 `type:"page"`、`url:"app://-/index.html..."` 的目标（启动早期目标标题可能先是“插件”或空白，随后加载出侧栏；另有 `chatgpt.com/api/auth/session` 的 `webview` target，不要 attach 它）。
- 调试期间可把 `%APPDATA%\Codex` 复制到独立 profile 目录，用 `--user-data-dir=...` 启动隔离实例，避免影响真实账号；但最终仍需在真实 profile 上验证一次（第三方启动参数可能影响登录态加载路径，需实测）。

### 步骤 3：注入器（`injector.mjs`）

- HTTP 服务 `127.0.0.1:24620`：`/health`、`/__cwp/state`、`/__cwp/theme.css`、`/__cwp/theme.js`、`/__cwp/diag`（POST 写入 `chatgpt-diag.json`）。
- `tick()` 每秒：
  1. `refreshTheme()`：比较 `theme.css` / `theme.js` 的 mtime，重算 sha1 前 12 位作为版本，变化时记录日志；
  2. `fetch http://127.0.0.1:24610/json/list`，选 `type=page` 且 `url` 以 `app://` 开头（或 `about:blank`）的目标；
  3. 目标 id 未变且 WS 已连接：若 `themeJsHash` 变了则 `sendDetachAndReconnect(page)`（`forceReload:true`）；否则若上次等待 settle 超时留下的 `needsReload` 为真，则异步重试 `retryPendingReload()`；
  4. 目标变化或未连接：`attachTo(page)`。
- `attachTo(page)`：连接目标 WS → `Page.enable` / `Runtime.enable` → `Page.setBypassCSP({enabled:true})` → `Page.addScriptToEvaluateOnNewDocument({source: theme.js 替换端口占位符})` → `reloadWhenSettled(ws, send, reason, force)`：等 `pageSettled` →（非强制时）若 `isThemeWorking()` 即 `window.__chatgptWp.state()` 非空则跳过 → 否则再等 900ms → `Page.reload({ignoreCache:false})`，`reloadCount++` 并记日志。**不再做原地 `Runtime.evaluate` 注入**（见第 2 节与第 6 节）。
- `/__cwp/state` 代理宿主 `/__wpbg/state?profile=chatgpt` 并附加 `cssVersion`（注入器 theme.css hash）、`jsVersion`、`sourceCssVersion`（宿主 Qoder 主题版本）、`injector` 信息；因此注入器读到的始终是 ChatGPT 配置。
- `theme.css` / `theme.js` 响应均带 `Access-Control-Allow-Origin: *`、`Cache-Control: no-store`。
- 端口可用环境变量覆盖：`CHATGPT_WP_PORT`（默认 24620）、`CHATGPT_CDP_PORT`（24610）、`QODER_WP_PORT`（24510）。
- 注入器为常驻后台进程：由启动器用 `shell.Run(..., 0, False)` 隐藏启动，或手动 `Start-Process -WindowStyle Hidden`。它自身在无目标超时后退出，属于正常回收。

### 步骤 4：`theme.js`（挂载 + 同步 + 重试）

核心逻辑：

```js
// 1) 挂载与激活（host.enabled===false 时 disable() 移除属性）
html.style.setProperty("--chatgpt-wp-panel", panel.toFixed(3))
html.style.setProperty("--chatgpt-wp-blur", `${blur}px`)
html.style.setProperty("--chatgpt-wp-dim", String(dim))
html.style.setProperty("--chatgpt-wp-brightness", String(brightness))
html.style.setProperty("--chatgpt-wp-saturate", String(saturate))
html.setAttribute("data-chatgpt-wp", "on")

// 2) 背景层
bg = div#chatgpt-wp-bg，内含 iframe[src=http://127.0.0.1:24510/__wpbg/frame?profile=chatgpt]
scrim = div#chatgpt-wp-scrim
html.appendChild(bg); html.appendChild(scrim)

// 3) CSS 链接与失败重试（见第 6 节踩坑）
link = link[rel=stylesheet][data-chatgpt-wp]
link.addEventListener("load", () => { cssLoaded = true })
link.addEventListener("error", () => { cssLoaded = false; cssRetryAt = Date.now() + 1500 })
// poll 中：版本变化 → reloadCss(cssVer)；!cssLoaded 且到达重试时间 → reloadCss(...)
// reloadCss 设置 href = CSS_URL + `?v=${ver}&r=${Date.now()}`
```

`poll()` 每 1.5 秒拉 `/__cwp/state`：

- 首次成功：记录 `cssVer`；
- `st.cssVersion` 变化：更新 `cssVer` 并 `reloadCss`；
- `host` 配置签名变化：重新 `applyHost(st.host)`（面板 / 模糊 / 压暗 / 亮度 / 饱和度即时热更新，并可触发 `host-config` 诊断）；
- `stateKey` 变化（切壁纸 / 轮播）：宿主 iframe 自己热切，`theme.js` 额外上传一次诊断；
- **无论 state 请求成功还是失败**，末尾都会检查 `!cssLoaded && Date.now() >= cssRetryAt` 并 `reloadCss(cssVer || String(Date.now()))`——早期修复曾把重试放在 `if (res.ok)` 分支里，结果原地注入时 state 被 CSP 拦死、CSS 重试也永远不触发；现在两者解耦。

诊断：`sendDiag(reason)` 遍历 `body *` 中面积 ≥ 视口 1.5% 且带不透明背景 / 背景图的节点，连同 `theme / viewport / state / frameStatus / css / errors` 以 `text/plain` POST 到 `/__cwp/diag`。`window.__chatgptWp` 暴露 `sendDiag` 与 `state()` 便于 CDP 调试。

### 步骤 5：`theme.css` 分层样式

变量体系：

```css
html[data-chatgpt-wp="on"] {
  --chatgpt-wp-input: calc(var(--chatgpt-wp-panel) * 0.45);
  --chatgpt-wp-sidebar: calc(var(--chatgpt-wp-panel) * 0.42);
  --chatgpt-wp-glass: calc(var(--chatgpt-wp-panel) * 0.36);
  --chatgpt-wp-glass-strong: calc(var(--chatgpt-wp-panel) * 0.5);
  --chatgpt-wp-card: calc(var(--chatgpt-wp-panel) * 0.34);
  --chatgpt-wp-chip: calc(var(--chatgpt-wp-panel) * 0.18);
  --chatgpt-wp-card-blur: 16px;
  --chatgpt-wp-chip-blur: 10px;
}
/* 深色：glass 0.5 / glass-strong 0.68 / input 0.6 / sidebar 0.55 / card 0.46 / chip 0.28 */
```

规则分组：

1. **背景层**：`#chatgpt-wp-bg` 固定铺满、`z-index:0`、`pointer-events:none`；内部 iframe `left/top:-3%`、`width/height:106%`，`filter: blur() brightness() saturate()`；`#chatgpt-wp-scrim` 固定铺满叠加 `rgba(0,0,0,dim)`。
2. **根节点透明**：`html / body / #root / [data-app-shell-frame] / main.bg-surface / main.bg-surface > .pointer-events-none / .startup-loader` 全透明；`#root { position:relative; z-index:1 }`。
3. **主面板去边界**：`main[data-app-shell-main-surface] / main.bg-surface / [data-app-shell-frame] / header.h-toolbar / aside.app-shell-left-panel` 去掉 border / shadow / radius。
4. **backing 层**：`[class*="backing-"]` 及其 `::before / ::after` 全透明、去圆角——这是主区白色背景的真正来源（见第 6 节）。
5. **渐隐与 footer**：`[class*="app-shell-content-fade"][class*="bg-[image"]` 与 `div[class*="footer-"][class*="shiftWithTranscript"]` 及其伪元素去掉渐变 / 白色背景图。
6. **顶部菜单栏**：`header.h-toolbar` 及子元素透明、底边透明。
7. **侧栏**：`aside.app-shell-left-panel` → `rgba(surface, sidebar)` + `blur(22px) saturate(1.35)`，`border-radius:0`；`nav / nav>div / [role=navigation]` 透明。
8. **侧栏项**：只匹配 `aside.app-shell-left-panel .sidebar-item[aria-current="page"]`、`[aria-current="true"]` 与 `:hover` → `rgba(surface, glass)` + `blur(16px)` + 内描边 / 轻投影。**不要**用 `[class*="bg-secondary-ghost-hover"]` 之类的子串选择器，Tailwind 的 `hover:` 变体类会命中每一行。
9. **输入区**：
   - `[class*="ComposerLayoutRoot"]` 透明；
   - `[class*="bg-background-composer-action-bar"]` → chip 玻璃；
   - `[class*="ComposerLayoutBody"]` → `rgba(surface, input)` + `blur(24px) saturate(1.5)` + 边高光 + 投影；
   - `[class*="ComposerSurface"]` 去掉背景图（原生渐变）。
10. **模型 / 模式胶囊**：`[class*="composer-layout-surface-background"]` → chip 玻璃 + 内描边（原生为不透明圆角胶囊）。
11. **消息与代码**：
    - 用户气泡 `.bg-user-message` → `rgba(30,76,145,0.78)` + `blur(16px)` + 内高光 / 投影；
    - 行内代码 `[class*="InlineCode-"] / [data-markdown-copy="inline-code"] / [class*="composer"] code:not(pre code)` → chip 玻璃 + 内描边；
    - 代码块 `[class*="CodeBlock-"] / [class*="UnwrappedCodeBlock"] / [class*="CodeBlockPlaceholder"]` → `rgba(surface, card)` + `blur(16px)`；
    - 代码块内部 `pre / pre code` 透明，避免二次叠加；
    - 通用 `.bg-surface-elevated / .bg-surface-card / .bg-surface-secondary / .bg-surface-tertiary` → 卡片玻璃；`.bg-surface / .bg-surface-canvas` 透明。
12. **菜单 / 弹层**：`[role=menu] / [role=listbox] / [role=dialog] / [role=alertdialog] / [role=tooltip]` → `rgba(surface, 0.94)` + `blur(18px)`。
13. **次级页面（dot / 资料空间 / 插件）**：
    - 顶部表头白条：`[class*="shell-"][class*="productTopInset-"]` 自身透明但 `::before` 画了不透明 `oklab(0.9999…)` 圆角表面板（sticky、z=30）。对整个 shell 及其 `::before / ::after` 设 `background: transparent / background-image: none / box-shadow: none`。
    - dot 消息面板：`.messaging-root`、`.messaging-embedded`、`.thread-pane`、`main.thread-pane` 原生为不透明白底 → 透明；`.message-bubble`（原生 `rgba(26,28,31,0.05)` 半径 22px）→ `rgba(surface, card)` + `blur(16px) saturate(1.25)` + 内高光 / 轻投影；`.working-indicator` → chip 玻璃。
    - dot 右上控件胶囊 `[class*="capsule-"]`：自身透明但 `::before` 是白色渐变圆角底 → 胶囊加 `blur(chip)` 毛玻璃，`::before` 改成 `rgba(surface, chip)` + 细内高光、去掉渐变。
    - 次级页面哈希类名（如 `shell-yWQKe6`、`capsule-xxxx`）会随版本变化，因此用 `[class*="shell-"][class*="productTopInset-"]`、`[class*="capsule-"]` 这类不依赖具体 hash 的稳定前缀匹配；`.messaging-root / .thread-pane / .message-bubble / .working-indicator` 为语义类名。
14. **设置页（Settings）**：
    - 右侧大壳不是 `main.bg-surface`，而是 `div[class*="electron:bg-surface"]`（opaque `oklab` surface + 左上圆角）；把它及其 `::before / ::after` 透明、去圆角去边框，`main[class*="border-l-hairline"]` 边框透明；
    - 内容列 `[class*="group/settings"]`（`max-w-3xl`）本身无背景，直接叠在壁纸上文字可读性差 → 改为毛玻璃卡片：`rgba(surface, card)` + `blur(card-blur) saturate(1.25)` + 圆角 20px + 内边距 20/24px + 细内高光 / 投影；实测内容宽度从 768 缩到 720，布局不溢出（应用快照页视频预览仍在卡片内）；
    - 计费 / 用量页的粘性标签栏 `[class*="group/settings"] .sticky::after` 画了 `to-b from-surface` 深色渐变带（高 32px，正好在标签下方形成黑带）→ `background-image: none`；该条不能只查节点背景，必须在 `::after` 上找；
    - 计费限额面板 `[class*="group/settings"] [class*="rounded-2xl"][class*="ring-border-subtle"]` 自身为不透明 `oklab(0.256…)` → 改为毛玻璃 chip（`rgba(surface, chip)` + `blur(chip-blur)` + 内描边）；
    - 其余 22 个标签页逐一扫描无面积 > 3% 视口的半透明以上背景；`应用快照` 页仅剩 `<video>` 预览元素自身背景（媒体内容，保留）；
    - 验证后记得清掉调试时可能留在 `[class*="group/settings"]` 上的内联 `style`（如临时 `backdrop-filter:none`），否则 CSS 热重载不会覆盖内联 `!important`。

### 步骤 6：启动器与快捷方式

`launch-chatgpt-wallpaper.vbs`：

1. `IsHealthy(24510)` 不健康且 `..\qoder-host\host-server.mjs` 存在 → 找 Node（`%QODER_WP_NODE%` → `%LOCALAPPDATA%\Programs\nodejs\node.exe` → `%ProgramFiles%\nodejs\node.exe` → `node.exe`）隐藏启动并最多等 ~7 秒；
2. `IsHealthy(24620)` 不健康且宿主健康 → 同样隐藏启动 `injector.mjs` 并最多等 ~5 秒；
3. 解析目标：`%CHATGPT_WP_TARGET%` → `%LOCALAPPDATA%\Microsoft\WindowsApps\chatgpt-desktop.exe` → PowerShell 读 `Get-AppxPackage OpenAI.Codex` 安装位置 + `\app\ChatGPT.exe`；
4. 宿主健康 → `target --remote-debugging-port=24610 [透传参数]`；不健康 → 原版无调试端口启动（保证可用）。

`install-shortcuts.ps1` 扫描桌面、用户 / 公共开始菜单、任务栏固定目录下的 `.lnk`，匹配名称 `ChatGPT|Codex` 或目标 / 参数含 `ChatGPT|OpenAI\.Codex|chatgpt-desktop`（跳过 `open-wallpaper-panel.vbs`，避免把独立面板快捷方式改写掉）；已包装则只修正工作目录；首次包装前备份 `*.lnk.chatgpt-wallpaper.bak`；把 Target 设为 `C:\Windows\System32\wscript.exe`、Arguments 设为 `"<仓库目录>\chatgpt-host\launch-chatgpt-wallpaper.vbs"`；若图标为空 / 以逗号开头 / 原图标路径不存在，则修正为解析到的 `ChatGPT.exe,0`。脚本随后在用户开始菜单创建 `ChatGPT 壁纸面板.lnk` 指向 `open-wallpaper-panel.vbs`。`restore-shortcuts.ps1` 反向还原、删除 `.bak` 并移除面板快捷方式。

**更新后一键重新应用**：`reapply-wallpaper.ps1`（`reapply-wallpaper.cmd` 双击入口）依次：
1. 检查 / 隐藏启动宿主 24510（`Invoke-WebRequest /health` 判 `"ok":true`，最多等 8s）；
2. 检查 / 隐藏启动注入器 24620（环境变量传入端口，最多等 5s）；
3. 调用 `install-shortcuts.ps1` 重新包装快捷方式并修正跨版本后失效的图标路径；
4. 用 `Get-CimInstance Win32_Process` 查正在运行的 `ChatGPT.exe` / `chatgpt-desktop.exe`：命令行无 `remote-debugging-port` → 提示需重启；有但 CDP 未响应 → 提示启动中；CDP 正常但注入器未 attach → 等 3s 复查；并打印 `status: host=… injector=… attached=… target=…`；
5. 带 `-RestartChatGPT` 时：对每个相关进程 `taskkill /PID … /T /F`（不打印已退出子进程报错），等 2s，`wscript.exe launch-chatgpt-wallpaper.vbs` 重新拉起，最多等 30s 直到注入器 `attached` 且目标为 `app://`。
日志写入 `%APPDATA%\qoder-wallpaper-engine\launcher.log`（前缀 `[reapply]`）。

### 步骤 7：独立控制面板（不依赖 Qoder 应用）

目标：不启动 Qoder 应用也能选壁纸、调外观、管壁纸库与轮播；同时 ChatGPT 与 Qoder 配置完全独立，面板只面向 ChatGPT：

0. **配置隔离**（`host-server.mjs`）：
   - `CHATGPT_SETTINGS_FILE = <DATA>/chatgpt-settings.json`、`CHATGPT_HOST_CONFIG_FILE = <DATA>/chatgpt-host-bg.json`；
   - `makeProfile(kind, settingsFile, hostFile)` 生成 `profileQoder`（`settings.json` + `host-bg.json`）与 `profileChatgpt`；`PROFILES = [profileQoder, profileChatgpt]`；
   - `refreshDynamic()` 遍历两个 profile，各自按 `fileSig = mtimeMs:size` 检测 settings / host 文件变化，重载并更新 `profile.live`；`doScan()` 扫描后为两个 profile 重新计算 `live`；
   - `buildState(profile)` 被 `/__wpbg/state` 按 query `profile=chatgpt` 选择（缺省 `profileQoder`），响应带 `profile` 字段；
   - 启动时若 `chatgpt-settings.json` / `chatgpt-host-bg.json` 不存在，从 Qoder 当前配置复制一份初值并打印 `seeded ...` 日志；已有文件直接加载，不覆盖。
1. **宿主 API**（`qoder-host/host-server.mjs`，全部固定在 `profileChatgpt`）：
   - `GET /panel`、`/panel/panel.css`、`/panel/panel.js` 直接 `serveFile` 返回仓库内面板文件；
   - `GET /__panel/library`：先 `refreshDynamic()` 再返回 `panelSnapshot()`（ChatGPT profile：`wallpapers` 去掉内部 `dir`、`hidden`、`host`、`settings` 去掉 `hidden`、`state.wallpaper`）；
   - `POST /__panel/play`：校验 `byId` 存在且非 `unsupported`，写 `profileChatgpt.settings.lastWallpaperId = id` 并清空 `profileChatgpt.host.wallpaperId`，串行写 `chatgpt-settings.json` + `chatgpt-host-bg.json`；
   - `POST /__panel/host`：只接受白名单字段 `enabled / blur / dim / panel / brightness / saturate / videoMuted / wallpaperId`，经 `sanitizeHost` 后写 `chatgpt-host-bg.json`；
   - `POST /__panel/settings`：只接受 `carousel / muted / volume / pauseWhenHidden / scene / webSandbox / localAssets / libraryPaths`，嵌套合并后写 `chatgpt-settings.json`；传 `libraryPaths` 时触发 `scheduleRescan()`；
   - `POST /__panel/hidden`：改 ChatGPT `settings.hidden` 并写 `chatgpt-settings.json`（不删文件、不影响当前壁纸，仅列表与轮播过滤）；
   - `POST /__panel/import`：`paths` 逐条校验绝对路径、存在、扩展名白名单（jpg/jpeg/png/webp/gif/bmp/mp4/webm/m4v/mov）与 4GB 上限，`hashId("c", abs)` 复制到 `UPLOAD_DIR/<id>/<文件名>` 并写 `project.json`（`source: "custom"`），随后 `await scheduleRescan()`；
   - `POST /__panel/remove`：仅允许 `source === "custom"`，`rm(dir, {recursive:true, force:true})` 并清理 ChatGPT 的 `hidden / lastWallpaperId / host.wallpaperId`；
   - `POST /__panel/rescan`：`await scheduleRescan()` 返回新快照；
   - `writeSettings(profile)` 对每个 profile 各自使用 `settingsChain` 串行 + `.tmp` 重命名（`writeHostConfig(profile)` 同理），避免轮播定时器和面板并发写坏文件；写入后更新对应 `*Stamp`；
   - **宿主后台轮播**：`main()` 里 5 秒间隔的 `setInterval`，只读 `profileChatgpt` 的 `carousel`，到 `intervalSec` 后从 `!unsupported && !hidden` 候选中按顺序或随机选下一张（跳过当前），写 `profileChatgpt.settings.lastWallpaperId` 并清空其 `host.wallpaperId`；不依赖 Qoder 插件页面是否打开。
2. **面板页面**（`panel.html/css/js`）：`#wp-frame` 嵌入 `/__wpbg/frame?profile=chatgpt` 作为背景预览，`#scrim` 叠加压暗，顶栏 / 壁纸库 / 设置 / 状态栏为悬浮毛玻璃。`panel.js` 维护 `library/settings/host/current/hidden/filter/query/showHidden`，负责卡片渲染、搜索筛选（`preset` 归入「场景」筛选）、播放、隐藏、两次确认删除、导入、目录保存、外观滑块 120ms 防抖、轮播设置、`/__wpbg/state?profile=chatgpt` 1.5 秒轮询；预览缩略图用 `/w/<id>/<preview>`，加载失败移除 `<img>` 回退到渐变 + 类型文字。
3. **启动入口**：`open-wallpaper-panel.ps1` 检查 `/health`（`"ok":true`），不健康则按 `%QODER_WP_NODE%` → `%LOCALAPPDATA%\Programs\nodejs\node.exe` → `%ProgramFiles%\nodejs\node.exe` → `node.exe` 找 Node 隐藏启动宿主并最多等 ~10 秒；随后用 Edge `--app=http://127.0.0.1:24510/panel --window-size=1440,920` 打开，找不到 Edge 用默认浏览器。`open-wallpaper-panel.vbs` 无黑框拉起 ps1，日志前缀 `[panel]`。
4. **快捷方式**：`install-shortcuts.ps1` 在包装 ChatGPT 快捷方式时跳过参数命中 `open-wallpaper-panel\.vbs` 的链接，并在用户开始菜单创建 `ChatGPT 壁纸面板.lnk`（Target `wscript.exe`，Args 指向 `open-wallpaper-panel.vbs`，图标解析 `ChatGPT.exe,0`）；`restore-shortcuts.ps1` 同步移除它。

## 5. 诊断与验证方法

- 健康：`curl http://127.0.0.1:24620/health`（`attached`、`targetUrl`、`attachCount`、`reloadCount`、`themeCssHash`、`themeJsHash`）。
- 注入器日志：`%APPDATA%\qoder-wallpaper-engine\chatgpt-host.log`。
- 诊断 JSON：`curl http://127.0.0.1:24620/__cwp/diag`，重点看 `theme.wp`、`css.loaded`、`css.href`、`frameStatus.status`、`nodes` 中是否仍残留大面积不透明节点。
- CDP 探测（开发用）：
  - `node dev/chatgpt-cdp.mjs 24610 - - 800`：默认探测（URL / 标题 / html 属性 / root 子节点 / 文本 / 样式链接）；
  - `node dev/chatgpt-cdp.mjs 24610 <out.png> <probe.js>`：截图 + 探针；后台窗口截图可能全黑，脚本会先 `Page.bringToFront`（`dev/chatgpt-shot.mjs` 单独截图更稳）。
  - 现有探针：`chatgpt-probe-surfaces.js`（大面积带背景表面）、`chatgpt-probe-covering.js`（覆盖某点的元素含伪元素）、`chatgpt-probe-root.js`、`chatgpt-probe-sidebar.js`、`chatgpt-probe-fades.js`、`chatgpt-probe-bottom.js`、`chatgpt-probe-code.js`、`chatgpt-probe-css.js`、`chatgpt-probe-codecss.js`、`chatgpt-probe-secondary.js`（次级页面：覆盖点、大面积不透明含伪元素、main 子节点、webview/iframe、shadow root）、`chatgpt-diag.js`。
- 注意坐标换算：CDP 截图为物理像素（DPR 1.25），DOM `getBoundingClientRect` / `elementsFromPoint` 为 CSS 像素，需除以 DPR 对齐。

## 6. 踩坑与注意事项

1. **CSP 拦截**：应用带 `meta http-equiv="Content-Security-Policy" content="default-src 'none'; ..."`。仅 `Page.addScriptToEvaluateOnNewDocument` 可以执行脚本，但页面内的 `fetch / link / iframe` 会被 CSP 拦；必须 `Page.setBypassCSP({enabled:true})` 并重载页面。`Page.setBypassCSP` 属于 CDP 会话，注入器断开 / 退出后新加载内容会恢复拦截。
2. **启动期请求被拦截（关键坑）**：在真实 profile 启动早期，`theme.js` 的首次 `fetch(/__cwp/state)` 与 `<link href=theme.css>` 被以 `ERR_BLOCKED_BY_CLIENT` 拒绝（资源计时段 `status=0`、`encodedBodySize=0`），几秒后同样请求返回 200。旧逻辑只在“版本变化”时刷新 `href`，且首次成功时把 `cssVer` 记为当前值但不重设 `href`，导致样式表永久停在失败状态——界面保持原生白色，但 `html[data-chatgpt-wp="on"]` 与变量都在，容易误判。修复：`theme.js` 监听 link 的 `load/error`，未确认加载成功时每 1.5 秒重试（带 `&r=<timestamp>` 防缓存）；`/__cwp/diag` 中增加 `css.loaded / css.ver / css.href` 便于确认。
3. **主区白色面板不是来自 `main`**：隐藏 `#root` 后壁纸全露，说明白色来自页面内节点。`main` 计算样式已透明但主区仍白，最终用“覆盖某点元素 + 伪元素”探针发现 `<div class="backing-* pointer-events-none absolute inset-y-0 end-0 rounded-s-xl-base">` 的 `::before` 画了不透明 `oklab(0.9999...)` 白色并带左上 12px 圆角。`pointer-events:none` 的元素不会出现在 `elementsFromPoint`，必须查 DOM / 伪元素。
4. **顶部白色渐隐**：`div.pointer-events-none.absolute.inset-x-0.top-0.z-20.h-(--app-shell-content-fade-height).bg-[image:var(--app-shell-content-fade)]` 的 `background-image` 渐变；设 `background-image:none`。
5. **底部白色条带**：`div.footer-* .shiftWithTranscript-*` 的 `::before` 渐变与 `::after` 实色。不能简单隐藏 footer（输入框在其中），只把 footer 及其伪元素透明即可。
6. **侧栏每行都变毛玻璃**：Tailwind 类名里带 `hover:bg-secondary-ghost-hover`，用 `[class*="bg-secondary-ghost-hover"]` 会全匹配。改为 `.sidebar-item` + `[aria-current]` / `:hover`。
7. **模型胶囊不透明**：`[class*="composer-layout-surface-background"]` 是独立的不透明圆角胶囊，需要单独 chip 玻璃规则。
8. **代码块内部 `pre` 双层背景**：外层 `CodeBlock-*` 加毛玻璃后，`Source-* > pre` 等内部节点要显式透明。
9. **CDP 截图全黑 / 过小**：窗口在后台时 `Page.captureScreenshot` 可能返回全黑（18KB 左右）；先 `Page.bringToFront` 并等待 1–2 秒再截。
10. **单实例**：ChatGPT 已在运行时再带调试端口启动不会让已运行实例开启 CDP 端口，需要先完全退出（包括托盘）。旧实例 `CloseMainWindow()` 后进程可能仍驻留托盘，确认无 `ChatGPT.exe` 或结束进程树后再启动。
11. **主题 CSS 自定义属性热更新**：只改 `theme.css` 时注入器发现 hash 变化后会更新 `/__cwp/theme.css?v=`，`theme.js` 在下一次 state 轮询中替换 `link.href`；改 `theme.js` 则注入器重新 attach 并重载一次页面。
12. **CORS / 跨源样式表**：`app://-` 引入 `http://127.0.0.1:24620/__cwp/theme.css` 属于跨源样式表，`link.sheet.cssRules` 读取会抛 `SecurityError` 属正常，样式本身仍生效；不要用“能否读 cssRules”判断是否加载，用 `load/error` 事件与计算样式判断。
13. **原地注入 ≠ CSP 绕过**：`Page.setBypassCSP({enabled:true})` 只对之后创建的文档生效。曾为避免启动期 reload 竞争改为 `Runtime.evaluate(theme.js)` 原地注入且不 reload，结果页面出现 `wp=on`、link、iframe 的假象，但 `fetch(/__cwp/state)` 报 CSP `connect-src`、iframe 报 `frame-src`、`theme.css` 资源计时 `status=0`，界面全白；`window.__chatgptWp.state()` 为 `null`（也正可用它判断当前文档是否真正被绕过 CSP）。结论：必须 reload 一次，且用“等 settled 再 reload”避免 ERR_FAILED。
14. **启动早期 reload 竞态**：CDP 目标出现后 1–3 秒内立即 `Page.reload` 会使 Electron 主加载失败并弹 “ChatGPT failed to start. ERR_FAILED (-2) …”；此后 `/json/list` 变空。实测 `pageSettled()` 在启动后约 15 秒才为真，等待逻辑（含 0.9s 缓冲）能稳定避开该竞态。
15. **CSS 重试不能依赖 state 成功**：`theme.js` 的 `reloadCss` 重试若写在 `if (res.ok)` 内，state 被拦时 CSS 也永不重试；应放在 poll 末尾独立判断。
16. **次级页面选择器**：`productTopInset` 的白条来自 `::before` 而非节点本身（节点计算背景为透明）；dot 主区白底来自 `.messaging-root` / `.thread-pane` 语义类；胶囊底同样在 `::before`。`elementsFromPoint` 对 `pointer-events:none` 与伪元素无效，需查 DOM 与 `getComputedStyle(el, '::before')`。
17. **设置页的三个坑**：
    - 主区实色不是 `main.bg-surface`，而是 `div[class*="electron:bg-surface"]`；只清 `main` 会让设置页仍是整块深色。
    - 计费页标签下方深色带来自 `[class*="group/settings"] .sticky::after` 的 `linear-gradient(from-surface → transparent)`，高度 32px；节点列表 / `elementsFromPoint` 都查不到（伪元素），要查 `.sticky` 的 `::after`。
    - `oklab(... / 0.92)` 的 alpha 不能按 `rgba()` 解析；扫描不透明度时统一取 `/` 后数值（支持 `%`）。计费限额面板本身是 `oklab(0.256…)` 实色，需改为毛玻璃 chip。
    - 面板点击「设置」后用 JS `el.click()` 切换标签有效，但侧栏标签用 CDP 真实点击偶尔不生效（可能被上层关闭层拦截）；验证时先关掉浮层或直接用 JS click。

## 7. 关闭、恢复与升级适配

- 临时关闭：`chatgpt-host-bg.json` 中 `"enabled": false`（1.5 秒内移除 `data-chatgpt-wp`，页面恢复原生界面；壁纸 iframe 隐藏；不影响 Qoder 的 `host-bg.json`）。
- 彻底恢复：
  1. 完全退出 ChatGPT；
  2. `powershell -ExecutionPolicy Bypass -File chatgpt-host\restore-shortcuts.ps1`（同时移除开始菜单的「ChatGPT 壁纸面板」快捷方式；面板页面本身由宿主提供，宿主停掉后即不可访问）；
  3. 结束 `injector.mjs`（与不再需要的 `host-server.mjs`）；
  4. 正常启动 ChatGPT。
- ChatGPT / Codex 更新后：
  - Store 包版本与路径会变（`OpenAI.Codex_<version>_x64__…`）。快捷方式指向 `wscript.exe` + 仓库内 vbs，启动器每次动态用执行别名 / `Get-AppxPackage OpenAI.Codex` 解析可执行文件，所以核心启动链能跨版本；但快捷方式图标存的是旧版本 exe 绝对路径，更新后会失效，需要刷新。
  - 主题与脚本都在仓库 `chatgpt-host/` 与 `qoder-host/` 内，不在安装目录，商店更新不会覆盖。
  - 更新后双击 `chatgpt-host\reapply-wallpaper.cmd`：补起服务、重新包装快捷方式并修正图标、检查运行中实例与注入状态；若当前 ChatGPT 是更新前遗留 / 不带调试端口启动的实例，用 `powershell -ExecutionPolicy Bypass -File chatgpt-host\reapply-wallpaper.ps1 -RestartChatGPT` 自动结束进程树并通过壁纸启动器重新拉起。
  - 若新版本改动了页面结构或 CSS 模块哈希导致局部变白，按第 5 节用 `dev/chatgpt-probe-*.js` 找新节点，更新 `theme.css`；`theme.css` 改完 1.5 秒内热更新（hash 变化），`theme.js` 改完注入器会强制 reload 一次。

## 8. 验收清单

- [x] `curl 127.0.0.1:24620/health`：`attached:true`，`targetUrl` 为 `app://-` 页面，`themeCssHash / themeJsHash` 与文件一致。
- [x] `/__cwp/diag`：`theme.wp="on"`、`css.loaded=true`、`frameStatus.status="web-ready"`、`nodes` 无大面积不透明残留。
- [x] 真实 profile 启动后（浅色主题）：主区透明露壁纸；侧栏毛玻璃；激活项 / 输入框 / 项目 chip 为毛玻璃；无白色 backing、顶部渐隐、底部白条；模型胶囊为 chip 玻璃。
- [x] 隔离 profile（深色主题）：长对话、表格、多代码块、文件卡片正常，代码块 / 行内代码为毛玻璃，文本可读。
- [x] `ChatGPT.lnk` 已包装：Target `wscript.exe`，Args 指向 `launch-chatgpt-wallpaper.vbs`，图标为解析到的 `ChatGPT.exe,0`，原快捷方式备份为 `ChatGPT.lnk.chatgpt-wallpaper.bak`。
- [x] 注入器已作为隐藏常驻进程启动（不依赖当前终端会话）；关闭 ChatGPT 后空闲自行退出，下次快捷方式启动自动补起。
- [x] 次级页面：dot 主区透明、气泡 / working-indicator / 胶囊毛玻璃；资料空间 / 插件页顶部白色表头条带与圆角底板清除，无残留大块白色面板（CDP 截图 + 探针确认）。
- [x] 更新后重应用：`reapply-wallpaper.ps1` 普通模式（服务健康、快捷方式包装检查、运行状态报告）通过；`-RestartChatGPT` 模式重启后无 ERR_FAILED 对话框，注入器等待页面 settled（约 15s）后 reload #1，`/health` `attached:true`，`/__cwp/diag` `theme.wp="on"`、`css.loaded=true`、`frameStatus.status="web-ready"`，主区透明、侧栏 `rgba(255,255,255,0.3)` + `blur(22px)`、壁纸 iframe 2171×1170，截图正常。
- [x] 独立控制面板（不启动 Qoder 应用）：`GET /panel`、`/panel/panel.css`、`/panel/panel.js` 均 200；`/__panel/library` 返回 97 张壁纸快照；POST `play / host / settings / hidden / import / remove / rescan` 均可用且只写回 `chatgpt-host-bg.json` / `chatgpt-settings.json`，`/__wpbg/state?profile=chatgpt` 实时反映（切换后当前壁纸与 `host.dim` 同步；隐藏 / 恢复不删文件；测试后恢复原状）。Edge 无头实测：97 张卡片、0 破图、搜索「蔚蓝」8 张、筛选 全部 97 / 场景 45 / 网页 29 / 视频 23 / 图片 0 / 幻灯片 0 / 自定义 0；点击卡片切换后当前标记与顶栏同步，切回后恢复；隐藏按钮生效并可恢复；设置面板、导入框展开正常，圆形滑块与开关数值与宿主一致；`ChatGPT 壁纸面板.lnk` 已创建，`install-shortcuts.ps1` 再次运行不会改坏它。
- [x] 独立面板视觉（Edge 1440×900 无头截图）：主区实时壁纸清晰、无边界线；顶栏 / 壁纸库 / 设置 / 状态栏 / 卡片为分层毛玻璃；卡片预览正常加载，类型 / 来源 / 当前标记可读。
- [x] 配置独立（双 profile）：
  - 文件：`chatgpt-settings.json` 与 `chatgpt-host-bg.json` 已由宿主首次启动时从 Qoder 值播种创建，Qoder 的 `settings.json` / `host-bg.json` 未改动；
  - 正向：`POST /__panel/host {dim:0.21,panel:0.6}` 后仅 `chatgpt-host-bg.json` 变化，`/__wpbg/state?profile=chatgpt` 与注入器 `/__cwp/state` 变为 0.21/0.6，Qoder `/__wpbg/state` 与两个 Qoder 文件保持 0.12/0.72；`POST /__panel/play` 切换 ChatGPT 壁纸（`w3310916211`）时 Qoder 状态与文件仍为 `w3650880224`；`POST /__panel/settings {carousel.intervalSec:321}` 只改 `chatgpt-settings.json`；
  - 反向：临时把 Qoder `host-bg.json` 的 `dim` 改为 0.33，仅 Qoder `/__wpbg/state` 变为 0.33，ChatGPT 文件与状态保持 0.12；
  - 恢复：四个文件内容与初始逐字节一致，双 profile 状态与当前壁纸 `w3650880224` 恢复；`/health` 的 `profiles.qoder / profiles.chatgpt` 显示各自壁纸与配置文件名。
- [x] 设置页（真实 profile，深色主题）：`electron:bg-surface` 实色壳清除，主区露出壁纸；内容列毛玻璃卡片；23 个标签页逐一扫描通过——计费页粘性标签渐变带已去除、限额面板已改毛玻璃 chip；外观 / 账户 / 云电脑 / 应用快照等页面截图确认；仅「应用快照」内嵌 `<video>` 保留自身背景。
