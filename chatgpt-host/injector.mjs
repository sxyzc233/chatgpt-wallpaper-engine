// ChatGPT wallpaper injector + theme server.
// Attaches to the ChatGPT (Codex desktop) Electron page over CDP (launched with
// --remote-debugging-port=24610), bypasses its strict CSP, injects theme.js at
// document-start, and serves the glass theme assets. Wallpaper playback/state is
// reused from qoder-host on 127.0.0.1:24510.
import http from "node:http"
import path from "node:path"
import os from "node:os"
import crypto from "node:crypto"
import { fileURLToPath } from "node:url"
import { mkdirSync, appendFileSync, readFileSync, writeFileSync, existsSync } from "node:fs"
import { readFile, stat } from "node:fs/promises"

const HOST_DIR = path.dirname(fileURLToPath(import.meta.url))
const DATA_DIR = path.join(process.env.APPDATA || os.homedir(), "qoder-wallpaper-engine")
const LOG_FILE = path.join(DATA_DIR, "chatgpt-host.log")
const DIAG_FILE = path.join(DATA_DIR, "chatgpt-diag.json")
const INJECTOR_PORT = Number(process.env.CHATGPT_WP_PORT || 24620)
const CDP_PORT = Number(process.env.CHATGPT_CDP_PORT || 24610)
const HOST_PORT = Number(process.env.QODER_WP_PORT || 24510)
const THEME_JS_FILE = path.join(HOST_DIR, "theme.js")
const THEME_CSS_FILE = path.join(HOST_DIR, "theme.css")
const VERSION = "1.0.0"
const sleep = ms => new Promise(r => setTimeout(r, ms))

function ensureDataDir() { try { mkdirSync(DATA_DIR, { recursive: true }) } catch { /* ignore */ } }
function log(...args) {
  const line = `[${new Date().toISOString()}] ${args.join(" ")}`
  try { ensureDataDir(); appendFileSync(LOG_FILE, line + "\n") } catch { /* ignore */ }
}

async function readThemeCss() { return readFile(THEME_CSS_FILE, "utf8") }
async function readThemeJsSource() {
  const raw = await readFile(THEME_JS_FILE, "utf8")
  return raw
    .replaceAll("__CHATGPT_WP_PORT__", String(INJECTOR_PORT))
    .replaceAll("__QODER_WP_PORT__", String(HOST_PORT))
}
const hashText = text => crypto.createHash("sha1").update(text, "utf8").digest("hex").slice(0, 12)

let themeCssHash = "init"
let themeJsHash = "init"
let themeCssText = ""
let themeJsSource = ""
let themeStamp = { cssMtime: 0, jsMtime: 0 }
async function refreshTheme(force = false) {
  try {
    const [cs, js] = await Promise.all([stat(THEME_CSS_FILE), stat(THEME_JS_FILE)])
    if (!force && cs.mtimeMs === themeStamp.cssMtime && js.mtimeMs === themeStamp.jsMtime) return false
    themeStamp = { cssMtime: cs.mtimeMs, jsMtime: js.mtimeMs }
    const [css, src] = await Promise.all([readThemeCss(), readThemeJsSource()])
    const nextCssHash = hashText(css)
    const nextJsHash = hashText(src)
    const changed = nextCssHash !== themeCssHash || nextJsHash !== themeJsHash
    themeCssText = css
    themeJsSource = src
    themeCssHash = nextCssHash
    themeJsHash = nextJsHash
    if (changed) log(`theme refreshed css=${themeCssHash} js=${themeJsHash}`)
    return changed
  } catch (err) {
    log("theme refresh failed:", err.message)
    return false
  }
}

// ---------------------------------------------------------------- CDP attach

let cdp = null
let attachCount = 0
let reloadCount = 0
let lastCdpError = ""
let lastCdpLogAt = 0
let seenTarget = false
let lastSeenAt = 0
const startedAt = Date.now()
let injecting = false

function closeCdp(reason = "") {
  if (!cdp) return
  const old = cdp
  cdp = null
  try { old.ws.close() } catch { /* ignore */ }
  log(`cdp detached${reason ? " (" + reason + ")" : ""}`)
}

function connectWs(url, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url)
    let done = false
    const timer = setTimeout(() => { if (!done) { done = true; try { ws.close() } catch { /* ignore */ } ; reject(new Error("ws connect timeout")) } }, timeoutMs)
    ws.onopen = () => { if (done) return; done = true; clearTimeout(timer); resolve(ws) }
    ws.onerror = () => { if (done) return; done = true; clearTimeout(timer); reject(new Error("ws connect failed")) }
  })
}

async function pageSettled(send) {
  try {
    const r = await send("Runtime.evaluate", {
      expression: "(() => { const d = document; if (!d || d.readyState !== 'complete') return false; const root = d.getElementById('root'); if (!root || root.children.length === 0) return false; if (!d.querySelector('aside.app-shell-left-panel, main')) return false; return !!d.body && d.body.innerText.trim().length > 0; })()",
      returnByValue: true,
    })
    return r?.result?.value === true
  } catch { return false }
}

async function isThemeWorking(send) {
  try {
    const r = await send("Runtime.evaluate", {
      expression: "(() => { try { return !!(window.__chatgptWp && window.__chatgptWp.state && window.__chatgptWp.state()); } catch { return false; } })()",
      returnByValue: true,
    })
    return r?.result?.value === true
  } catch { return false }
}

// CSP bypass only takes effect on a fresh document, so the page must be reloaded once
// after the app shell has settled. Reloading during Electron's boot load causes
// "ChatGPT failed to start" (ERR_FAILED), and our document-start script still runs on
// the reloaded document, so one reload per boot is enough.
async function reloadWhenSettled(ws, send, reason, force = false, timeoutMs = 40000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (!cdp || cdp.ws !== ws || ws.readyState !== 1) return "aborted"
    if (await pageSettled(send)) {
      if (!cdp || cdp.ws !== ws || ws.readyState !== 1) return "aborted"
      if (!force && await isThemeWorking(send)) {
        log(`theme already active in current document (${reason}); no reload needed`)
        return "active"
      }
      await sleep(900)
      if (!cdp || cdp.ws !== ws || ws.readyState !== 1) return "aborted"
      try {
        await send("Page.reload", { ignoreCache: false })
        reloadCount++
        log(`reloaded settled page to apply CSP bypass + theme (${reason}, reload #${reloadCount})`)
        return "reloaded"
      } catch (err) {
        log("reload failed:", err.message)
        return "failed"
      }
    }
    await sleep(500)
  }
  log(`page not settled within ${Math.round(timeoutMs / 1000)}s (${reason}); will retry`)
  return "timeout"
}

async function attachTo(page, opts = {}) {
  closeCdp("reattach")
  const ws = await connectWs(page.webSocketDebuggerUrl)
  let seq = 0
  const pending = new Map()
  ws.onmessage = ev => {
    let m
    try { m = JSON.parse(ev.data) } catch { return }
    if (m.id !== undefined && pending.has(m.id)) {
      const { resolve, reject } = pending.get(m.id)
      pending.delete(m.id)
      m.error ? reject(new Error(m.error.message)) : resolve(m.result)
    }
  }
  ws.onclose = () => { if (cdp && cdp.ws === ws) { cdp = null; log("cdp websocket closed") } }
  ws.onerror = () => { /* handled by close/next tick */ }
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq
    pending.set(id, { resolve, reject })
    try { ws.send(JSON.stringify({ id, method, params })) } catch (err) { pending.delete(id); reject(err) }
  })
  await send("Page.enable")
  await send("Runtime.enable")
  await send("Page.setBypassCSP", { enabled: true })
  const src = themeJsSource || await readThemeJsSource()
  await send("Page.addScriptToEvaluateOnNewDocument", { source: src })
  cdp = { ws, pageId: page.id, url: page.url, send, jsHash: themeJsHash, needsReload: false, reloading: false }
  attachCount++
  log(`attached to ${page.url} target=${page.id} bypassCSP=on (attach #${attachCount})`)
  const res = await reloadWhenSettled(ws, send, opts.reason || "attach", Boolean(opts.forceReload))
  if (res === "timeout" && cdp && cdp.ws === ws) cdp.needsReload = true
}

async function retryPendingReload() {
  if (!cdp || !cdp.needsReload || cdp.reloading) return
  const { ws, send } = cdp
  cdp.reloading = true
  try {
    const phase = cdp
    const res = await reloadWhenSettled(ws, send, "retry", false)
    if (cdp === phase) {
      phase.reloading = false
      phase.needsReload = res === "timeout"
    }
  } catch (err) {
    if (cdp) { cdp.reloading = false }
    log("retry reload error:", err.message)
  }
}

async function tick() {
  if (injecting) return
  injecting = true
  try {
    await refreshTheme()
    let list
    try {
      const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`, { signal: AbortSignal.timeout(1500) })
      list = await res.json()
    } catch (err) {
      lastCdpError = err.message
      if (Date.now() - lastCdpLogAt > 30000) {
        lastCdpLogAt = Date.now()
        log(`CDP unavailable on :${CDP_PORT} (${err.message}); waiting for ChatGPT`)
      }
      if (cdp) closeCdp("port gone")
      checkIdleExit()
      return
    }
    const page = list.find(t => t.type === "page" && (/^app:\/\//.test(t.url || "") || (t.url || "").startsWith("about:blank")))
    if (!page) {
      if (cdp) closeCdp("no page target")
      checkIdleExit()
      return
    }
    seenTarget = true
    lastSeenAt = Date.now()
    if (cdp && cdp.ws.readyState === 1 && cdp.pageId === page.id) {
      if (cdp.jsHash !== themeJsHash) {
        log("theme.js changed; re-injecting")
        await sendDetachAndReconnect(page)
      } else if (cdp.needsReload && !cdp.reloading) {
        retryPendingReload().catch(() => {})
      }
      return
    }
    if (cdp) closeCdp("target changed")
    await attachTo(page)
  } catch (err) {
    lastCdpError = err.message
    log("tick error:", err.message)
    closeCdp("error")
  } finally {
    injecting = false
  }
}

async function sendDetachAndReconnect(page) {
  closeCdp("theme js update")
  await attachTo(page, { forceReload: true, reason: "theme.js update" })
}

function checkIdleExit() {
  const now = Date.now()
  if (seenTarget && now - lastSeenAt > 300000) {
    log("no ChatGPT page target for 5 minutes; exiting idle injector")
    process.exit(0)
  }
  if (!seenTarget && now - startedAt > 120000) {
    log("ChatGPT debug target never appeared; exiting injector")
    process.exit(0)
  }
}

// ---------------------------------------------------------------- HTTP server

function sendJson(res, code, obj) {
  const body = JSON.stringify(obj)
  res.writeHead(code, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": "no-store",
  })
  res.end(body)
}
function sendText(res, code, text, type = "text/plain; charset=utf-8") {
  res.writeHead(code, {
    "Content-Type": type,
    "Content-Length": Buffer.byteLength(text),
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": "no-store",
  })
  res.end(text)
}

async function proxyState() {
  const res = await fetch(`http://127.0.0.1:${HOST_PORT}/__wpbg/state?profile=chatgpt`, { signal: AbortSignal.timeout(2500) })
  if (!res.ok) throw new Error(`host state HTTP ${res.status}`)
  const st = await res.json()
  return {
    ...st,
    cssVersion: themeCssHash,
    jsVersion: themeJsHash,
    sourceCssVersion: st.cssVersion,
    sourceJsVersion: st.jsVersion,
    injector: { port: INJECTOR_PORT, cdpPort: CDP_PORT, attached: Boolean(cdp && cdp.ws.readyState === 1), attachCount, reloadCount, themeJsHash },
  }
}

function readBody(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let total = 0
    const chunks = []
    req.on("data", chunk => {
      total += chunk.length
      if (total > limit) { reject(new Error("body too large")); req.destroy(); return }
      chunks.push(chunk)
    })
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")))
    req.on("error", reject)
  })
}

async function serverHandler(req, res) {
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, HEAD, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "86400",
    })
    return res.end()
  }
  let pathname
  try { pathname = new URL(req.url, "http://127.0.0.1").pathname.replace(/\/{2,}/g, "/") }
  catch { return sendJson(res, 400, { error: "bad url" }) }

  if (req.method === "POST") {
    if (pathname === "/__cwp/diag") {
      try {
        const text = await readBody(req)
        let data = null
        try { data = JSON.parse(text) } catch { data = { raw: text.slice(0, 20000) } }
        ensureDataDir()
        writeFileSync(DIAG_FILE, JSON.stringify({ ts: new Date().toISOString(), ...data }, null, 2), "utf8")
        log("diag received", data?.reason || data?.source || "")
        return sendJson(res, 200, { ok: true })
      } catch (err) { return sendJson(res, 400, { error: err.message }) }
    }
    return sendJson(res, 405, { error: "method not allowed" })
  }
  if (req.method !== "GET" && req.method !== "HEAD") return sendJson(res, 405, { error: "method not allowed" })

  if (pathname === "/health") {
    return sendJson(res, 200, {
      ok: true, name: "chatgpt-wallpaper-injector", version: VERSION, port: INJECTOR_PORT,
      cdpPort: CDP_PORT, hostPort: HOST_PORT,
      attached: Boolean(cdp && cdp.ws.readyState === 1), targetUrl: cdp?.url || null,
      attachCount, reloadCount, themeCssHash, themeJsHash, lastCdpError,
    })
  }
  if (pathname === "/__cwp/state") {
    try {
      await refreshTheme()
      return sendJson(res, 200, await proxyState())
    } catch (err) {
      return sendJson(res, 503, { ok: false, error: err.message })
    }
  }
  if (pathname === "/__cwp/theme.css") {
    await refreshTheme()
    return sendText(res, 200, themeCssText, "text/css; charset=utf-8")
  }
  if (pathname === "/__cwp/theme.js") {
    await refreshTheme()
    return sendText(res, 200, themeJsSource || await readThemeJsSource(), "text/javascript; charset=utf-8")
  }
  if (pathname === "/__cwp/diag") {
    try { return sendText(res, 200, await readFile(DIAG_FILE, "utf8"), "application/json; charset=utf-8") }
    catch { return sendJson(res, 200, { ok: true, empty: true }) }
  }
  return sendJson(res, 404, { error: "not found" })
}

async function main() {
  ensureDataDir()
  await refreshTheme(true)
  if (!themeCssText || !themeJsSource) log("warning: theme files missing or unreadable")
  log(`starting chatgpt-wallpaper-injector v${VERSION} http=:${INJECTOR_PORT} cdp=:${CDP_PORT} host=:${HOST_PORT}`)
  const server = http.createServer((req, res) => {
    serverHandler(req, res).catch(err => {
      log("http handler error:", err.message)
      try { if (!res.headersSent) sendJson(res, 500, { error: "internal error" }) } catch { /* ignore */ }
    })
  })
  server.on("error", err => {
    if (err.code === "EADDRINUSE") { log(`port ${INJECTOR_PORT} already in use; existing injector running`); process.exit(0) }
    log("server error:", err.message)
    process.exit(1)
  })
  await new Promise((resolve, reject) => {
    server.listen(INJECTOR_PORT, "127.0.0.1", resolve)
    server.once("error", reject)
  })
  log(`listening on http://127.0.0.1:${INJECTOR_PORT}`)
  await tick()
  setInterval(() => { tick().catch(() => {}) }, 1000)
  setInterval(() => { refreshTheme().then(changed => { if (changed) { /* attached target reloads via tick */ } }).catch(() => {}) }, 2000)
  process.on("SIGINT", () => { closeCdp("sigint"); process.exit(0) })
  process.on("SIGTERM", () => { closeCdp("sigterm"); process.exit(0) })
}

main().catch(err => { log("fatal:", err.stack || err.message); process.exit(1) })
