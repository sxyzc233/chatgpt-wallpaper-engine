// Qoder host wallpaper bridge.
// Serves Qoder's renderer assets straight out of resources/app.asar (asar is never modified)
// and adds a wallpaper background layer + glass theme through index.html injection.
// Qoder is launched with ELECTRON_RENDERER_URL=http://127.0.0.1:<PORT> so its built-in
// qoder-cn-app:// protocol proxy pulls everything from this server.
import http from "node:http"
import path from "node:path"
import os from "node:os"
import crypto from "node:crypto"
import { fileURLToPath } from "node:url"
import {
  openSync, readSync, closeSync, existsSync, statSync, mkdirSync, readFileSync,
  appendFileSync, writeFileSync, createReadStream,
} from "node:fs"
import { readFile, writeFile, readdir, stat, rename, mkdir, copyFile, rm } from "node:fs/promises"
import { execFile } from "node:child_process"

const HOST_DIR = path.dirname(fileURLToPath(import.meta.url))
const WORKSPACE_DIR = path.dirname(HOST_DIR)
const PLUGIN_DIR = process.env.QODER_WP_PLUGIN || path.join(WORKSPACE_DIR, "qoder-wallpaper-engine")
const VENDOR_FILE = path.join(PLUGIN_DIR, "vendor", "webwallgl.global.min.js")
const DATA_DIR = path.join(process.env.APPDATA || os.homedir(), "qoder-wallpaper-engine")
const UPLOAD_DIR = path.join(DATA_DIR, "uploads")
const SETTINGS_FILE = path.join(DATA_DIR, "settings.json")
const HOST_CONFIG_FILE = path.join(DATA_DIR, "host-bg.json")
const CHATGPT_SETTINGS_FILE = path.join(DATA_DIR, "chatgpt-settings.json")
const CHATGPT_HOST_CONFIG_FILE = path.join(DATA_DIR, "chatgpt-host-bg.json")
const LOG_FILE = path.join(DATA_DIR, "host-bg.log")
const DIAG_FILE = path.join(DATA_DIR, "diag.json")
const PORT = Number(process.env.QODER_WP_PORT || 24510)
const HOST_VERSION = "1.0.0"

function defaultAsarPath() {
  if (process.platform === "win32") {
    const local = process.env.LOCALAPPDATA || ""
    return [
      process.env.QODER_ASAR,
      path.join(local, "Programs", "Qoder CN", "resources", "app.asar"),
      path.join(local, "Programs", "Qoder", "resources", "app.asar"),
    ].filter(Boolean).find(p => existsSync(p)) || path.join(local, "Programs", "Qoder CN", "resources", "app.asar")
  }
  if (process.platform === "darwin") {
    return [process.env.QODER_ASAR, "/Applications/Qoder CN.app/Contents/Resources/app.asar", "/Applications/Qoder.app/Contents/Resources/app.asar"]
      .filter(Boolean).find(p => existsSync(p)) || "/Applications/Qoder CN.app/Contents/Resources/app.asar"
  }
  return [process.env.QODER_ASAR, "/opt/Qoder CN/resources/app.asar", "/opt/Qoder/resources/app.asar", "/usr/share/qoder/resources/app.asar"]
    .filter(Boolean).find(p => existsSync(p)) || "/opt/Qoder/resources/app.asar"
}
const ASAR_FILE = defaultAsarPath()
const ASAR_UNPACKED = ASAR_FILE + ".unpacked"

// ---------------------------------------------------------------- logging

function ensureDataDir() {
  try { mkdirSync(DATA_DIR, { recursive: true }) } catch { /* ignore */ }
}
function log(...args) {
  const line = `[${new Date().toISOString()}] ${args.join(" ")}`
  try { ensureDataDir(); appendFileSync(LOG_FILE, line + "\n") } catch { /* ignore */ }
}
function truncateFile(file, maxLines) {
  try {
    const lines = readFileSync(file, "utf8").split("\n")
    if (lines.length > maxLines) writeFileSync(file, lines.slice(-maxLines).join("\n"))
  } catch { /* ignore */ }
}

// ---------------------------------------------------------------- settings / host config

const DEFAULT_SETTINGS = {
  volume: 0.5,
  muted: true,
  pauseWhenHidden: true,
  carousel: { enabled: false, intervalSec: 300, shuffle: true },
  scene: { scriptTrust: "isolated", fps: 60, fit: "cover", renderDpr: 0 },
  webSandbox: "strict",
  localAssets: "lazy",
  libraryPaths: [],
  hidden: [],
  lastWallpaperId: null,
}
const DEFAULT_HOST = {
  enabled: true,
  blur: 0,
  dim: 0.12,
  panel: 0.72,
  brightness: 0.92,
  saturate: 1.08,
  videoMuted: true,
  wallpaperId: null,
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const pickEnum = (v, allowed, fallback) => (allowed.includes(v) ? v : fallback)

function sanitizeSettings(raw) {
  const s = structuredClone(DEFAULT_SETTINGS)
  if (!raw || typeof raw !== "object") return s
  if (typeof raw.volume === "number") s.volume = clamp(raw.volume, 0, 1)
  if (typeof raw.muted === "boolean") s.muted = raw.muted
  if (typeof raw.pauseWhenHidden === "boolean") s.pauseWhenHidden = raw.pauseWhenHidden
  if (raw.carousel && typeof raw.carousel === "object") {
    if (typeof raw.carousel.enabled === "boolean") s.carousel.enabled = raw.carousel.enabled
    if (Number.isInteger(raw.carousel.intervalSec)) s.carousel.intervalSec = clamp(raw.carousel.intervalSec, 10, 86400)
    if (typeof raw.carousel.shuffle === "boolean") s.carousel.shuffle = raw.carousel.shuffle
  }
  if (raw.scene && typeof raw.scene === "object") {
    s.scene.scriptTrust = pickEnum(raw.scene.scriptTrust, ["off", "isolated", "trusted"], s.scene.scriptTrust)
    if (Number.isInteger(raw.scene.fps)) s.scene.fps = clamp(raw.scene.fps, 10, 120)
    s.scene.fit = pickEnum(raw.scene.fit, ["cover", "contain", "stretch"], s.scene.fit)
    if (typeof raw.scene.renderDpr === "number") s.scene.renderDpr = clamp(raw.scene.renderDpr, 0, 3)
  }
  s.webSandbox = pickEnum(raw.webSandbox, ["strict", "legacy"], s.webSandbox)
  s.localAssets = pickEnum(raw.localAssets, ["off", "fonts", "lazy", "all"], s.localAssets)
  if (Array.isArray(raw.libraryPaths)) {
    s.libraryPaths = raw.libraryPaths.filter(p => typeof p === "string" && path.isAbsolute(p)).slice(0, 16)
  }
  if (Array.isArray(raw.hidden)) s.hidden = raw.hidden.filter(id => typeof id === "string").slice(0, 2000)
  if (typeof raw.lastWallpaperId === "string" || raw.lastWallpaperId === null) s.lastWallpaperId = raw.lastWallpaperId
  return s
}

function sanitizeHost(raw) {
  const h = structuredClone(DEFAULT_HOST)
  if (!raw || typeof raw !== "object") return h
  if (typeof raw.enabled === "boolean") h.enabled = raw.enabled
  if (typeof raw.blur === "number") h.blur = clamp(raw.blur, 0, 60)
  if (typeof raw.dim === "number") h.dim = clamp(raw.dim, 0, 0.85)
  if (typeof raw.panel === "number") h.panel = clamp(raw.panel, 0.15, 0.98)
  if (typeof raw.brightness === "number") h.brightness = clamp(raw.brightness, 0.3, 1.6)
  if (typeof raw.saturate === "number") h.saturate = clamp(raw.saturate, 0, 2.5)
  if (typeof raw.videoMuted === "boolean") h.videoMuted = raw.videoMuted
  if (typeof raw.wallpaperId === "string" && raw.wallpaperId) h.wallpaperId = raw.wallpaperId
  return h
}

// Qoder (settings.json + host-bg.json) and ChatGPT/panel (chatgpt-settings.json +
// chatgpt-host-bg.json) keep fully independent config files and write chains.
function makeProfile(kind, settingsFile, hostFile) {
  return {
    kind,
    settingsFile,
    hostFile,
    settings: structuredClone(DEFAULT_SETTINGS),
    host: structuredClone(DEFAULT_HOST),
    settingsStamp: "",
    hostStamp: "",
    live: null,
    settingsChain: Promise.resolve(),
  }
}
const profileQoder = makeProfile("qoder", SETTINGS_FILE, HOST_CONFIG_FILE)
const profileChatgpt = makeProfile("chatgpt", CHATGPT_SETTINGS_FILE, CHATGPT_HOST_CONFIG_FILE)
const PROFILES = [profileQoder, profileChatgpt]
function profileFor(name) {
  return name === "chatgpt" ? profileChatgpt : profileQoder
}

async function loadSettingsFromDisk(file) {
  try {
    const raw = await readFile(file, "utf8")
    return sanitizeSettings(JSON.parse(raw))
  } catch { return structuredClone(DEFAULT_SETTINGS) }
}
async function loadHostFromDisk(file) {
  try {
    const raw = await readFile(file, "utf8")
    return sanitizeHost(JSON.parse(raw))
  } catch { return null }
}
function fileSig(file) {
  try { const st = statSync(file); return `${st.mtimeMs}:${st.size}` } catch { return "" }
}
async function writeHostConfig(profile) {
  try {
    ensureDataDir()
    const tmp = profile.hostFile + ".tmp"
    await writeFile(tmp, JSON.stringify(profile.host, null, 2), "utf8")
    await rename(tmp, profile.hostFile)
    profile.hostStamp = fileSig(profile.hostFile)
  } catch (err) { log(`${profile.kind} host config write failed:`, err.message) }
}
function writeSettings(profile) {
  const snapshot = JSON.stringify(profile.settings, null, 2)
  profile.settingsChain = profile.settingsChain.then(async () => {
    ensureDataDir()
    const tmp = profile.settingsFile + ".tmp"
    await writeFile(tmp, snapshot, "utf8")
    await rename(tmp, profile.settingsFile)
    profile.settingsStamp = fileSig(profile.settingsFile)
  }).catch(err => log(`${profile.kind} settings write failed:`, err.message))
  return profile.settingsChain
}

// ---------------------------------------------------------------- standalone panel API

const PANEL_IMPORT_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp", ".mp4", ".webm", ".m4v", ".mov"])
const PANEL_MAX_IMPORT_BYTES = 4 * 1024 * 1024 * 1024

function publicEntry(entry) {
  const { dir, ...rest } = entry
  return rest
}
function publicSettings(profile = profileChatgpt) {
  const { hidden, ...rest } = profile.settings
  return rest
}
function panelSnapshot() {
  const profile = profileChatgpt
  return {
    ok: true,
    wallpapers: wallpapers.map(publicEntry),
    hidden: profile.settings.hidden,
    host: { ...profile.host },
    settings: publicSettings(profile),
    state: {
      wallpaper: liveWallpaperCached(profile),
      libraryCount: wallpapers.length,
      weAssets: Boolean(weAssetsDir),
    },
  }
}
async function importPanelFiles(rawPaths) {
  const added = []
  const errors = []
  await mkdir(UPLOAD_DIR, { recursive: true })
  for (const raw of rawPaths.slice(0, 16)) {
    try {
      if (typeof raw !== "string" || !path.isAbsolute(raw)) throw new Error("需要绝对路径")
      const abs = path.resolve(raw)
      const st = await stat(abs)
      if (!st.isFile()) throw new Error("不是文件")
      if (st.size > PANEL_MAX_IMPORT_BYTES) throw new Error("超过 4 GiB 上限")
      const ext = path.extname(abs).toLowerCase()
      if (!PANEL_IMPORT_EXTS.has(ext)) throw new Error(`不支持的扩展名 ${ext}（支持 jpg/png/webp/gif/bmp/mp4/webm/m4v/mov）`)
      const id = hashId("c", abs)
      const targetDir = path.join(UPLOAD_DIR, id)
      const baseName = path.basename(abs)
      const targetFile = path.join(targetDir, baseName)
      await mkdir(targetDir, { recursive: true })
      if (!existsSync(targetFile) || (await stat(targetFile)).size !== st.size) await copyFile(abs, targetFile)
      const type = VIDEO_EXTS.has(ext) ? "video" : (ext === ".gif" ? "gif" : "image")
      const project = { title: path.basename(abs, ext), type, file: baseName, preview: type === "video" ? null : baseName, tags: ["自定义"] }
      await writeFile(path.join(targetDir, "project.json"), JSON.stringify(project, null, 2), "utf8")
      added.push(id)
    } catch (err) {
      errors.push({ path: String(raw), reason: err.message })
    }
  }
  return { added, errors }
}

// ---------------------------------------------------------------- steam / library scan

function execFileText(cmd, args) {
  return new Promise(resolve => {
    execFile(cmd, args, { windowsHide: true, timeout: 8000 }, (err, stdout) => resolve(err ? "" : String(stdout)))
  })
}

async function detectSteamRoots() {
  const roots = new Set()
  if (process.platform === "win32") {
    for (const [hive, value] of [
      ["HKCU\\Software\\Valve\\Steam", "SteamPath"],
      ["HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam", "InstallPath"],
    ]) {
      const out = await execFileText("reg", ["query", hive, "/v", value])
      const m = out.match(/REG_SZ\s+(.+)/)
      if (m) roots.add(m[1].trim().replace(/\//g, path.sep))
    }
    for (const drive of ["C", "D", "E", "F"]) {
      for (const cand of [`${drive}:\\Program Files (x86)\\Steam`, `${drive}:\\Steam`, `${drive}:\\SteamLibrary`, `${drive}:\\Program Files\\Steam`]) {
        if (existsSync(path.join(cand, "steamapps"))) roots.add(cand)
      }
    }
  } else if (process.platform === "darwin") {
    roots.add(path.join(os.homedir(), "Library", "Application Support", "Steam"))
  } else {
    for (const cand of [".local/share/Steam", ".steam/steam", ".steam/root"]) {
      roots.add(path.join(os.homedir(), cand))
    }
  }
  for (const root of [...roots]) {
    for (const vdf of [path.join(root, "steamapps", "libraryfolders.vdf"), path.join(root, "config", "libraryfolders.vdf")]) {
      try {
        const text = await readFile(vdf, "utf8")
        for (const m of text.matchAll(/"path"\s+"([^"]+)"/g)) roots.add(m[1].replace(/\\\\/g, path.sep))
      } catch { /* missing vdf is normal */ }
    }
  }
  return [...roots].filter(r => existsSync(path.join(r, "steamapps")))
}

let steamRoots = []
let weAssetsDir = null
let materialsIndex = null

async function discoverWeAssets() {
  for (const root of steamRoots) {
    const cand = path.join(root, "steamapps", "common", "wallpaper_engine", "assets")
    if (existsSync(cand)) { weAssetsDir = cand; return }
  }
  weAssetsDir = null
}

const hashId = (prefix, text) => prefix + crypto.createHash("sha1").update(text).digest("hex").slice(0, 12)

function readProjectJson(dir) {
  return readFile(path.join(dir, "project.json"), "utf8").then(raw => {
    if (raw.charCodeAt(0) === 0xfeff) raw = raw.slice(1)
    return JSON.parse(raw)
  }).catch(() => null)
}

const IMAGE_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp"])
const VIDEO_EXTS = new Set([".mp4", ".webm", ".m4v", ".mov"])

function inferType(project, dir) {
  const declared = String(project?.type || "").toLowerCase()
  if (["scene", "web", "video", "application", "preset", "picture", "image", "gif"].includes(declared)) return declared
  const file = String(project?.file || "").toLowerCase()
  if (file.endsWith(".pkg") || file.endsWith(".json")) return "scene"
  if (file.endsWith(".html") || file.endsWith(".htm")) return "web"
  if (VIDEO_EXTS.has(path.extname(file))) return "video"
  if (IMAGE_EXTS.has(path.extname(file))) return path.extname(file) === ".gif" ? "gif" : "image"
  if (project?.preset && project?.dependency) return "preset"
  if (existsSync(path.join(dir, "scene.pkg"))) return "scene"
  return "unknown"
}

async function listSlideImages(dir) {
  const found = []
  for (const sub of ["", "files", "images"]) {
    const target = sub ? path.join(dir, sub) : dir
    let names
    try { names = await readdir(target) } catch { continue }
    for (const name of names.sort()) {
      const ext = path.extname(name).toLowerCase()
      if (!IMAGE_EXTS.has(ext)) continue
      if (/^preview\./i.test(name)) continue
      const rel = sub ? `${sub}/${name}` : name
      if (await stat(path.join(dir, rel)).then(s => s.isFile()).catch(() => false)) found.push(rel)
    }
    if (found.length) break
  }
  return found
}

function presetProperties(preset) {
  const props = {}
  if (!preset || typeof preset !== "object") return props
  for (const [key, value] of Object.entries(preset)) {
    if (value === null || typeof value === "object") continue
    if (typeof value === "boolean" || typeof value === "number" || typeof value === "string") props[key] = value
  }
  return props
}

async function scanDir(dir, source, id) {
  const project = await readProjectJson(dir)
  if (!project && !existsSync(path.join(dir, "scene.pkg"))) return null
  const type = inferType(project, dir)
  if (type === "application") return null
  const entry = {
    id,
    source,
    title: String(project?.title || path.basename(dir)),
    type,
    file: project?.file ? String(project.file) : null,
    preview: project?.preview ? String(project.preview) : (existsSync(path.join(dir, "preview.jpg")) ? "preview.jpg" : (existsSync(path.join(dir, "preview.gif")) ? "preview.gif" : null)),
    tags: Array.isArray(project?.tags) ? project.tags.filter(t => typeof t === "string").slice(0, 12) : [],
    dir,
  }
  if (type === "preset") {
    entry.dependency = project?.dependency ? String(project.dependency) : null
    entry.properties = presetProperties(project?.preset)
    if (!entry.dependency) {
      const images = await listSlideImages(dir)
      if (images.length) {
        entry.type = images.length === 1 ? "image" : "slideshow"
        entry.images = images
        entry.file = images[0]
        entry.intervalSec = Number(project?.preset?.slideshow) > 0 ? Number(project.preset.slideshow) : 10
        delete entry.dependency
        delete entry.properties
      } else {
        entry.unsupported = "无法解析的 preset 项目"
      }
    }
  } else if (type === "picture") {
    const images = await listSlideImages(dir)
    if (images.length) {
      entry.type = images.length === 1 ? "image" : "slideshow"
      entry.images = images
      entry.file = images[0]
      entry.intervalSec = Number(project?.preset?.slideshow) > 0 ? Number(project.preset.slideshow) : 10
    } else {
      entry.unsupported = "图片目录为空"
    }
  } else if (type === "unknown") {
    const images = await listSlideImages(dir)
    if (images.length) {
      entry.type = images.length === 1 ? "image" : "slideshow"
      entry.images = images
      entry.file = images[0]
      entry.intervalSec = 10
    } else {
      entry.unsupported = "未知项目类型"
    }
  }
  if (type === "video" && !entry.file) entry.unsupported = "缺少视频文件声明"
  if ((type === "scene" || type === "web") && !entry.file) {
    entry.file = type === "scene" ? (existsSync(path.join(dir, "scene.pkg")) ? "scene.pkg" : "scene.json") : "index.html"
  }
  return entry
}

let wallpapers = []
let byId = new Map()
let scannedAt = 0
let scanChain = Promise.resolve()
let scanning = false
let lastRescanAt = 0

async function doScan() {
  if (scanning) return
  scanning = true
  try {
    if (!steamRoots.length) {
      steamRoots = await detectSteamRoots()
      await discoverWeAssets()
    }
    const entries = []
    const seenDirs = new Set()
    const push = async (dir, source, id) => {
      const key = path.resolve(dir).toLowerCase()
      if (seenDirs.has(key)) return
      seenDirs.add(key)
      const entry = await scanDir(dir, source, id)
      if (entry) entries.push(entry)
    }
    for (const root of steamRoots) {
      const workshop = path.join(root, "steamapps", "workshop", "content", "431960")
      try {
        for (const name of await readdir(workshop)) {
          if (!/^\d+$/.test(name)) continue
          await push(path.join(workshop, name), "workshop", "w" + name)
        }
      } catch { /* no workshop content */ }
      const projects = path.join(root, "steamapps", "common", "wallpaper_engine", "projects")
      for (const group of ["defaultprojects", "myprojects"]) {
        try {
          for (const name of await readdir(path.join(projects, group))) {
            const dir = path.join(projects, group, name)
            if (!(await stat(dir).then(s => s.isDirectory()).catch(() => false))) continue
            await push(dir, group === "defaultprojects" ? "default" : "project", hashId(group === "defaultprojects" ? "d" : "p", dir))
          }
        } catch { /* group missing */ }
      }
    }
    const libPaths = new Set()
    for (const profile of PROFILES) {
      for (const libPath of profile.settings.libraryPaths) libPaths.add(libPath)
    }
    for (const libPath of libPaths) {
      if (existsSync(path.join(libPath, "project.json"))) {
        await push(libPath, "project", hashId("p", libPath))
        continue
      }
      try {
        for (const name of await readdir(libPath)) {
          const dir = path.join(libPath, name)
          if (!(await stat(dir).then(s => s.isDirectory()).catch(() => false))) continue
          if (!existsSync(path.join(dir, "project.json")) && !existsSync(path.join(dir, "scene.pkg"))) continue
          await push(dir, "project", hashId("p", dir))
        }
      } catch { /* unreadable user path */ }
    }
    try {
      for (const name of await readdir(UPLOAD_DIR)) {
        const dir = path.join(UPLOAD_DIR, name)
        if (name.startsWith("c") && await stat(dir).then(s => s.isDirectory()).catch(() => false)) {
          await push(dir, "custom", name)
        }
      }
    } catch { /* no uploads yet */ }

    const workshopById = new Map(entries.filter(e => e.source === "workshop").map(e => [e.id.slice(1), e]))
    for (const entry of entries) {
      if (entry.type === "preset" && entry.dependency) {
        const base = workshopById.get(entry.dependency)
        if (base && !base.unsupported) {
          entry.presetOf = base.id
          entry.title = entry.title || base.title
        } else {
          entry.unsupported = `依赖的壁纸 ${entry.dependency} 未安装`
        }
      }
    }
    entries.sort((a, b) => a.title.localeCompare(b.title, "zh-Hans-CN"))
    const nextById = new Map(entries.map(e => [e.id, e]))
    wallpapers = entries
    byId = nextById
    scannedAt = Date.now()
    lastRescanAt = scannedAt
    for (const profile of PROFILES) {
      const prevWp = profile.live
      const nextWp = computeLiveWallpaper(profile)
      if (JSON.stringify(prevWp) !== JSON.stringify(nextWp)) {
        profile.live = nextWp
        log(`library(${profile.kind}): ${entries.length} wallpapers; live=${nextWp ? `${nextWp.id} (${nextWp.type})` : "none"}`)
      }
    }
  } catch (err) {
    log("scan failed:", err.stack || err.message)
  } finally {
    scanning = false
  }
}

function scheduleRescan() {
  scanChain = scanChain.then(doScan).catch(err => log("scan chain error:", err.message))
  return scanChain
}

function computeLiveWallpaper(profile) {
  const id = profile.host.wallpaperId || profile.settings.lastWallpaperId
  if (!id) return null
  const entry = byId.get(id)
  if (!entry || entry.unsupported) return null
  const base = entry.presetOf ? byId.get(entry.presetOf) : entry
  if (!base || base.unsupported) return null
  let file = base.file
  if (base.type === "unknown" && base.file == null) file = null
  return {
    id: entry.id,
    sourceId: base.id,
    type: base.type,
    title: entry.title || base.title,
    file: file || null,
    images: Array.isArray(base.images) ? base.images : null,
    intervalSec: Number(base.intervalSec) > 0 ? Number(base.intervalSec) : 10,
    preview: entry.preview || base.preview || null,
    properties: entry.properties || {},
    presetOf: entry.presetOf || null,
  }
}

// ---------------------------------------------------------------- dynamic refresh (settings / host config)

async function refreshDynamic() {
  let rescanNeeded = false
  for (const profile of PROFILES) {
    const sig = fileSig(profile.settingsFile)
    if (sig && sig !== profile.settingsStamp) {
      profile.settingsStamp = sig
      const next = await loadSettingsFromDisk(profile.settingsFile)
      const libChanged = JSON.stringify(next.libraryPaths) !== JSON.stringify(profile.settings.libraryPaths)
      profile.settings = next
      if (libChanged || (profile.settings.lastWallpaperId && !byId.has(profile.settings.lastWallpaperId))) rescanNeeded = true
    }
    const hsig = fileSig(profile.hostFile)
    if (hsig && hsig !== profile.hostStamp) {
      profile.hostStamp = hsig
      const next = await loadHostFromDisk(profile.hostFile)
      if (next) {
        const before = JSON.stringify(profile.host)
        profile.host = next
        if (before !== JSON.stringify(profile.host)) log(`${profile.kind} host config reloaded:`, JSON.stringify(profile.host))
      }
    }
    const wp = computeLiveWallpaper(profile)
    if (JSON.stringify(wp) !== JSON.stringify(profile.live)) {
      profile.live = wp
      log(`${profile.kind} live wallpaper ->`, wp ? `${wp.id} (${wp.type})` : "none")
    }
  }
  if (rescanNeeded) {
    lastRescanAt = Date.now() - 20000
    scheduleRescan()
  } else if (!scanning && Date.now() - lastRescanAt > 5000) {
    for (const profile of PROFILES) {
      if (profile.settings.lastWallpaperId && !byId.has(profile.settings.lastWallpaperId)) { scheduleRescan(); break }
    }
  }
}

// ---------------------------------------------------------------- asar reader / renderer proxy

let asar = { path: "", mtimeMs: 0, size: 0, base: 0, files: new Map(), error: null }

function readFull(fd, buf, length, position) {
  let done = 0
  while (done < length) {
    const n = readSync(fd, buf, done, length - done, position + done)
    if (n <= 0) break
    done += n
  }
  return done
}

function loadAsar() {
  let st
  try { st = statSync(ASAR_FILE) } catch (err) {
    asar = { path: ASAR_FILE, mtimeMs: 0, size: 0, base: 0, files: new Map(), error: `asar not found: ${ASAR_FILE}` }
    return asar
  }
  if (asar.mtimeMs === st.mtimeMs && asar.size === st.size && (asar.files.size || asar.error === null)) return asar
  try {
    const fd = openSync(ASAR_FILE, "r")
    try {
      const head = Buffer.alloc(16)
      readFull(fd, head, 16, 0)
      const pickleSize = head.readUInt32LE(4)
      const jsonLen = head.readUInt32LE(12)
      const hb = Buffer.alloc(jsonLen)
      readFull(fd, hb, jsonLen, 16)
      const header = JSON.parse(hb.toString("utf8"))
      const base = 8 + pickleSize
      const files = new Map()
      const walk = (node, prefix) => {
        for (const [k, v] of Object.entries(node.files || {})) {
          const rel = prefix ? prefix + "/" + k : k
          if (v.files) { walk(v, rel); continue }
          if (rel.startsWith("out/renderer/")) {
            files.set(rel, { rel, size: v.size || 0, offset: Number(v.offset || 0), unpacked: !!v.unpacked })
          }
        }
      }
      walk(header, "")
      asar = { path: ASAR_FILE, mtimeMs: st.mtimeMs, size: st.size, base, files, error: null }
      log(`asar loaded: ${files.size} renderer entries from ${ASAR_FILE}`)
      return asar
    } finally { closeSync(fd) }
  } catch (err) {
    asar = { path: ASAR_FILE, mtimeMs: st.mtimeMs, size: st.size, base: 0, files: new Map(), error: `asar parse failed: ${err.message}` }
    log(asar.error)
    return asar
  }
}

function readAsarEntry(entry) {
  if (entry.unpacked) {
    const rel = entry.rel || ""
    return readFileSyncSafe(path.join(ASAR_UNPACKED, rel))
  }
  const fd = openSync(asar.path, "r")
  try {
    const buf = Buffer.alloc(entry.size)
    const got = readFull(fd, buf, entry.size, asar.base + entry.offset)
    return got === entry.size ? buf : buf.subarray(0, got)
  } finally { closeSync(fd) }
}
function readFileSyncSafe(file) {
  try { return readFileSync(file) } catch { return null }
}

const RENDERER_MIME = {
  ".html": "text/html; charset=utf-8", ".htm": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".cjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif",
  ".webp": "image/webp", ".ico": "image/x-icon", ".bmp": "image/bmp", ".avif": "image/avif",
  ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf", ".otf": "font/otf", ".eot": "application/vnd.ms-fontobject",
  ".wasm": "application/wasm", ".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg", ".m4a": "audio/mp4",
  ".mp4": "video/mp4", ".webm": "video/webm", ".txt": "text/plain; charset=utf-8", ".map": "application/json; charset=utf-8",
  ".xml": "application/xml", ".webmanifest": "application/manifest+json",
}

const MIME = {
  ".html": "text/html; charset=utf-8", ".htm": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".gif": "image/gif",
  ".webp": "image/webp", ".bmp": "image/bmp", ".svg": "image/svg+xml", ".ico": "image/x-icon",
  ".mp4": "video/mp4", ".webm": "video/webm", ".m4v": "video/mp4", ".mov": "video/quicktime",
  ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".wav": "audio/wav", ".flac": "audio/flac",
  ".otf": "font/otf", ".ttf": "font/ttf", ".woff": "font/woff", ".woff2": "font/woff2",
  ".tex": "application/octet-stream", ".mdl": "application/octet-stream", ".pkg": "application/octet-stream",
  ".txt": "text/plain; charset=utf-8", ".md": "text/plain; charset=utf-8",
}

function fileStamp(name) {
  try {
    const buf = readFileSync(path.join(HOST_DIR, name))
    return crypto.createHash("sha1").update(buf).digest("hex").slice(0, 12)
  } catch { return "missing" }
}
let stamps = { frame: "", css: "", js: "", at: 0 }
function getStamps() {
  const now = Date.now()
  if (now - stamps.at < 400) return stamps
  stamps = { frame: fileStamp("frame.html") + fileStamp("frame.js") + fileStamp("frame.css"), css: fileStamp("theme.css"), js: fileStamp("theme.js"), at: now }
  return stamps
}

function injectAtHeadStart(html, snippet) {
  const meta = /<meta\b[^>]*charset[^>]*>/i.exec(html)
  if (meta) {
    const end = meta.index + meta[0].length
    return html.slice(0, end) + snippet + html.slice(end)
  }
  const head = /<head\b[^>]*>/i.exec(html)
  if (head) {
    const end = head.index + head[0].length
    return html.slice(0, end) + snippet + html.slice(end)
  }
  const doctype = /<!doctype[^>]*>/i.exec(html)
  if (doctype) {
    const end = doctype.index + doctype[0].length
    return html.slice(0, end) + snippet + html.slice(end)
  }
  return snippet + html
}

function injectBeforeHeadClose(html, snippet) {
  const i = html.search(/<\/head\s*>/i)
  if (i >= 0) return html.slice(0, i) + snippet + html.slice(i)
  return injectAtHeadStart(html, snippet)
}

const WEB_SHIM = `<script data-qwp-web-shim="1">(function(){
if(window.__qwpWebShim)return;window.__qwpWebShim=true;
var mp=window.wallpaperPropertyListener;
if(!mp) mp=window.wallpaperPropertyListener={};
try{var props=window.__qwpProps||{};if(typeof mp.applyUserProperties==="function")mp.applyUserProperties(props);if(typeof mp.setProperties==="function")mp.setProperties(props);}catch(e){}
try{window.wallpaperMediaIntegration=window.wallpaperMediaIntegration||{PLAYBACK_STOPPED:0,PLAYBACK_PLAYING:1,PLAYBACK_PAUSED:2,getSupportedMediaTypes:function(){return[]},getStatus:function(){return 1},play:function(){},pause:function(){},next:function(){},previous:function(){}};}catch(e){}
var audioFn=null,spec=new Float32Array(64);
try{window.wallpaperRegisterAudioListener=function(fn){audioFn=typeof fn==="function"?fn:null;};}catch(e){}
try{setInterval(function(){if(!audioFn)return;for(var i=0;i<64;i++)spec[i]=Math.max(0,Math.min(1,spec[i]*0.72+Math.random()*0.28*(1-i/90)));try{audioFn(spec);}catch(e){}},100);}catch(e){}
try{window.wallpaperRegisterMediaPropertiesListener=function(){};window.wallpaperRegisterMediaThumbnailListener=function(){};}catch(e){}
try{window.wallpaperPluginListener=window.wallpaperPluginListener||{onPluginLoaded:function(){}};}catch(e){}
try{window.__weSetVolume=function(){};}catch(e){}
})();</script>`

// ---------------------------------------------------------------- helpers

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
function sendText(res, code, text, type = "text/plain; charset=utf-8", cache = "no-store") {
  res.writeHead(code, {
    "Content-Type": type,
    "Content-Length": Buffer.byteLength(text),
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": cache,
  })
  res.end(text)
}
function safeJoin(root, relPath) {
  if (typeof relPath !== "string" || relPath.includes("\0")) return null
  let decoded
  try { decoded = decodeURIComponent(relPath) } catch { return null }
  if (decoded.split(/[\\/]/).some(seg => seg === "..") || path.isAbsolute(decoded)) return null
  const resolved = path.resolve(root, decoded)
  if (resolved !== path.resolve(root) && !resolved.startsWith(path.resolve(root) + path.sep)) return null
  return resolved
}

function serveFile(req, res, absPath, cacheable, transform) {
  stat(absPath).then(st => {
    if (!st.isFile()) return sendJson(res, 404, { error: "not found" })
    const ext = path.extname(absPath).toLowerCase()
    const headers = {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Access-Control-Allow-Origin": "*",
      "Accept-Ranges": "bytes",
      "Cache-Control": cacheable ? "private, max-age=3600" : "no-store",
    }
    if (transform && st.size < 32 * 1024 * 1024) {
      return readFile(absPath).then(buf => {
        let out = transform(buf.toString("utf8"), ext)
        const body = Buffer.from(out, "utf8")
        headers["Content-Type"] = MIME[ext] || "text/html; charset=utf-8"
        headers["Content-Length"] = body.length
        res.writeHead(200, headers)
        if (req.method === "HEAD") return res.end()
        res.end(body)
      }).catch(() => sendJson(res, 500, { error: "read failed" }))
    }
    const range = req.headers.range
    if (range) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim())
      if (!m || (m[1] === "" && m[2] === "")) {
        res.writeHead(416, { "Content-Range": `bytes */${st.size}`, ...headers })
        return res.end()
      }
      let start, end
      if (m[1] === "") {
        const suffix = Math.min(Number(m[2]), st.size)
        start = st.size - suffix
        end = st.size - 1
      } else {
        start = Number(m[1])
        end = m[2] === "" ? st.size - 1 : Math.min(Number(m[2]), st.size - 1)
      }
      if (start > end || start >= st.size) {
        res.writeHead(416, { "Content-Range": `bytes */${st.size}`, ...headers })
        return res.end()
      }
      headers["Content-Range"] = `bytes ${start}-${end}/${st.size}`
      headers["Content-Length"] = end - start + 1
      res.writeHead(206, headers)
      if (req.method === "HEAD") return res.end()
      const stream = createReadStreamSafe(absPath, { start, end })
      if (stream) { stream.on("error", () => res.destroy()); stream.pipe(res) }
      return
    }
    headers["Content-Length"] = st.size
    res.writeHead(200, headers)
    if (req.method === "HEAD") return res.end()
    const stream = createReadStreamSafe(absPath)
    if (stream) { stream.on("error", () => res.destroy()); stream.pipe(res) }
  }).catch(() => sendJson(res, 404, { error: "not found" }))
}
function createReadStreamSafe(file, opts) {
  try { return createReadStream(file, opts) } catch { return null }
}

async function getMaterialsIndex() {
  if (materialsIndex) return materialsIndex
  const names = []
  const walk = async rel => {
    const abs = path.join(weAssetsDir, "materials", rel)
    let items
    try { items = await readdir(abs, { withFileTypes: true }) } catch { return }
    for (const item of items) {
      const childRel = rel ? `${rel}/${item.name}` : item.name
      if (item.isDirectory()) await walk(childRel)
      else if (item.name.toLowerCase().endsWith(".tex")) names.push(childRel.slice(0, -4))
    }
  }
  await walk("")
  materialsIndex = { names }
  return materialsIndex
}

// ---------------------------------------------------------------- state endpoint

async function buildState(profile) {
  const wp = liveWallpaperCached(profile)
  const s = profile.settings
  const plugin = {
    muted: !!s.muted,
    volume: s.volume,
    scene: s.scene,
    webSandbox: s.webSandbox,
    localAssets: s.localAssets,
  }
  const st = getStamps()
  const frameKey = crypto.createHash("sha1").update(JSON.stringify({
    wp, videoMuted: profile.host.videoMuted, scene: s.scene, webSandbox: s.webSandbox,
    localAssets: s.localAssets,
  })).digest("hex").slice(0, 12)
  const stateKey = crypto.createHash("sha1").update(JSON.stringify({ host: profile.host, plugin, wp })).digest("hex").slice(0, 12)
  return {
    ok: true,
    hostVersion: HOST_VERSION,
    profile: profile.kind,
    host: { ...profile.host, wallpaperId: profile.host.wallpaperId || null },
    wallpaper: wp,
    plugin,
    weAssets: Boolean(weAssetsDir),
    libraryCount: wallpapers.length,
    frameKey,
    stateKey,
    frameVersion: st.frame,
    cssVersion: st.css,
    jsVersion: st.js,
  }
}
function liveWallpaperCached(profile = profileQoder) {
  return profile.live
}

// ---------------------------------------------------------------- http server

let lastFrameReport = null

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

function serverHandler(req, res) {
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, HEAD, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Range, Content-Type",
      "Access-Control-Max-Age": "86400",
    })
    return res.end()
  }
  let pathname
  try { pathname = new URL(req.url, "http://127.0.0.1").pathname.replace(/\/{2,}/g, "/") }
  catch { return sendJson(res, 400, { error: "bad url" }) }

  if (req.method === "POST") {
    if (pathname === "/__wpbg/diag") {
      return readBody(req).then(text => {
        let data = null
        try { data = JSON.parse(text) } catch { data = { raw: text.slice(0, 20000) } }
        try {
          ensureDataDir()
          writeFileSync(DIAG_FILE, JSON.stringify({ ts: new Date().toISOString(), ...data }, null, 2), "utf8")
        } catch (err) { log("diag write failed:", err.message) }
        log("diag received", data?.reason || data?.source || "")
        return sendJson(res, 200, { ok: true })
      }).catch(err => sendJson(res, 400, { error: err.message }))
    }
    if (pathname === "/__wpbg/report") {
      return readBody(req, 256 * 1024).then(text => {
        let data = null
        try { data = JSON.parse(text) } catch { data = null }
        if (data) {
          lastFrameReport = { ts: new Date().toISOString(), ...data }
          log("frame report:", JSON.stringify(data).slice(0, 1200))
        }
        return sendJson(res, 200, { ok: true })
      }).catch(err => sendJson(res, 400, { error: err.message }))
    }
    if (pathname.startsWith("/__panel/")) {
      return readBody(req, 256 * 1024).then(async text => {
        let body = {}
        try { body = text ? JSON.parse(text) : {} } catch { return sendJson(res, 400, { error: "bad json" }) }
        if (!body || typeof body !== "object") body = {}
        const profile = profileChatgpt
        await refreshDynamic()
        if (pathname === "/__panel/play") {
          const id = typeof body.id === "string" ? body.id : ""
          const entry = byId.get(id)
          if (!entry || entry.unsupported) return sendJson(res, 404, { error: "壁纸不存在或不支持" })
          profile.settings.lastWallpaperId = id
          profile.host.wallpaperId = null
          await Promise.all([writeSettings(profile), writeHostConfig(profile)])
          profile.live = computeLiveWallpaper(profile)
          log("panel play:", id)
          return sendJson(res, 200, { ok: true, wallpaper: profile.live })
        }
        if (pathname === "/__panel/host") {
          const patch = {}
          for (const k of ["enabled", "blur", "dim", "panel", "brightness", "saturate", "videoMuted"]) {
            if (k in body) patch[k] = body[k]
          }
          const next = sanitizeHost({ ...profile.host, ...patch })
          if (body.wallpaperId === null || body.wallpaperId === "") next.wallpaperId = null
          else if (typeof body.wallpaperId === "string" && byId.has(body.wallpaperId)) next.wallpaperId = body.wallpaperId
          profile.host = next
          await writeHostConfig(profile)
          profile.live = computeLiveWallpaper(profile)
          return sendJson(res, 200, { ok: true, host: { ...profile.host }, wallpaper: profile.live })
        }
        if (pathname === "/__panel/settings") {
          const patch = {}
          for (const k of ["carousel", "muted", "volume", "pauseWhenHidden", "scene", "webSandbox", "localAssets", "libraryPaths"]) {
            if (k in body) patch[k] = body[k]
          }
          const merged = { ...profile.settings, ...patch }
          if (patch.carousel && typeof patch.carousel === "object") merged.carousel = { ...profile.settings.carousel, ...patch.carousel }
          if (patch.scene && typeof patch.scene === "object") merged.scene = { ...profile.settings.scene, ...patch.scene }
          profile.settings = sanitizeSettings(merged)
          await writeSettings(profile)
          if (Array.isArray(patch.libraryPaths)) scheduleRescan()
          log("panel settings updated")
          return sendJson(res, 200, { ok: true, settings: publicSettings(profile) })
        }
        if (pathname === "/__panel/hidden") {
          const id = typeof body.id === "string" ? body.id : ""
          if (!byId.has(id)) return sendJson(res, 404, { error: "壁纸不存在" })
          const hidden = new Set(profile.settings.hidden)
          if (body.hidden) hidden.add(id)
          else hidden.delete(id)
          profile.settings.hidden = [...hidden]
          await writeSettings(profile)
          return sendJson(res, 200, { ok: true, hidden: profile.settings.hidden })
        }
        if (pathname === "/__panel/import") {
          if (!Array.isArray(body.paths)) return sendJson(res, 400, { error: "paths 必须是数组" })
          const paths = body.paths.filter(p => typeof p === "string" && p.trim()).map(p => p.trim())
          if (!paths.length) return sendJson(res, 400, { error: "请至少填写一个本地文件绝对路径" })
          const result = await importPanelFiles(paths)
          if (result.added.length) await scheduleRescan()
          profile.live = computeLiveWallpaper(profile)
          return sendJson(res, 200, {
            ok: true,
            added: result.added.map(id => publicEntry(byId.get(id))).filter(Boolean),
            errors: result.errors,
            ...panelSnapshot(),
          })
        }
        if (pathname === "/__panel/remove") {
          const id = typeof body.id === "string" ? body.id : ""
          const entry = byId.get(id)
          if (!entry || entry.source !== "custom") return sendJson(res, 400, { error: "只能删除自定义导入的壁纸" })
          await rm(entry.dir, { recursive: true, force: true })
          profile.settings.hidden = profile.settings.hidden.filter(h => h !== id)
          if (profile.settings.lastWallpaperId === id) profile.settings.lastWallpaperId = null
          if (profile.host.wallpaperId === id) profile.host.wallpaperId = null
          await Promise.all([writeSettings(profile), writeHostConfig(profile)])
          await scheduleRescan()
          profile.live = computeLiveWallpaper(profile)
          log("panel removed custom:", id)
          return sendJson(res, 200, { ok: true, removed: id, ...panelSnapshot() })
        }
        if (pathname === "/__panel/rescan") {
          await scheduleRescan()
          profile.live = computeLiveWallpaper(profile)
          return sendJson(res, 200, panelSnapshot())
        }
        return sendJson(res, 404, { error: "unknown panel api" })
      }).catch(err => sendJson(res, 500, { error: err.message }))
    }
    return sendJson(res, 405, { error: "method not allowed" })
  }
  if (req.method !== "GET" && req.method !== "HEAD") return sendJson(res, 405, { error: "method not allowed" })

  // --- wallpaper host API / assets

  if (pathname === "/panel" || pathname === "/panel/" || pathname === "/panel/index.html") {
    return serveFile(req, res, path.join(HOST_DIR, "panel.html"), false)
  }
  if (pathname === "/panel/panel.css") {
    return serveFile(req, res, path.join(HOST_DIR, "panel.css"), false)
  }
  if (pathname === "/panel/panel.js") {
    return serveFile(req, res, path.join(HOST_DIR, "panel.js"), false)
  }
  if (pathname === "/__panel/library") {
    return refreshDynamic().then(() => {
      const profile = profileChatgpt
      profile.live = computeLiveWallpaper(profile)
      return sendJson(res, 200, panelSnapshot())
    }).catch(err => sendJson(res, 500, { error: err.message }))
  }

  if (pathname === "/health") {
    const brief = entry => entry ? { id: entry.id, type: entry.type } : null
    return sendJson(res, 200, {
      ok: true, name: "qoder-wallpaper-host", version: HOST_VERSION, port: PORT,
      asar: asar.path, asarEntries: asar.files.size, library: wallpapers.length,
      wallpaper: brief(profileQoder.live),
      profiles: {
        qoder: { wallpaper: brief(profileQoder.live), settingsFile: path.basename(profileQoder.settingsFile), hostFile: path.basename(profileQoder.hostFile) },
        chatgpt: { wallpaper: brief(profileChatgpt.live), settingsFile: path.basename(profileChatgpt.settingsFile), hostFile: path.basename(profileChatgpt.hostFile) },
      },
    })
  }

  if (pathname === "/__wpbg/state") {
    let profile = profileQoder
    try {
      if (new URL(req.url, "http://127.0.0.1").searchParams.get("profile") === "chatgpt") profile = profileChatgpt
    } catch { /* default qoder */ }
    return refreshDynamic().then(() => buildState(profile)).then(st => sendJson(res, 200, st)).catch(err => {
      log("state failed:", err.message)
      return sendJson(res, 500, { ok: false, error: err.message })
    })
  }

  if (pathname === "/__wpbg/diag") {
    return readFile(DIAG_FILE, "utf8").then(t => sendText(res, 200, t, "application/json; charset=utf-8"))
      .catch(() => sendJson(res, 200, { ok: true, empty: true }))
  }

  if (pathname === "/__wpbg/frame" || pathname === "/__wpbg/frame.html") {
    return readFile(path.join(HOST_DIR, "frame.html")).then(buf => {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Length": buf.length, "Cache-Control": "no-store" })
      res.end(req.method === "HEAD" ? undefined : buf)
    }).catch(err => sendJson(res, 500, { error: err.message }))
  }
  if (pathname === "/__wpbg/frame.js" || pathname === "/__wpbg/frame.css" || pathname === "/__wpbg/theme.js" || pathname === "/__wpbg/theme.css") {
    const name = pathname.slice("/__wpbg/".length)
    return readFile(path.join(HOST_DIR, name)).then(buf => {
      let body = buf
      if (name === "theme.js") body = Buffer.from(buf.toString("utf8").replaceAll("__QODER_WP_PORT__", String(PORT)), "utf8")
      res.writeHead(200, {
        "Content-Type": name.endsWith(".css") ? "text/css; charset=utf-8" : "text/javascript; charset=utf-8",
        "Content-Length": body.length,
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "no-store",
      })
      res.end(req.method === "HEAD" ? undefined : body)
    }).catch(err => sendText(res, 404, `/* missing ${name}: ${err.message} */`))
  }

  if (pathname === "/api/local-assets") {
    return sendJson(res, 200, weAssetsDir ? { ok: true, roots: [{ id: "we" }] } : { ok: false, roots: [] })
  }
  if (pathname.startsWith("/api/local-assets/we/")) {
    if (!weAssetsDir) return sendJson(res, 404, { error: "WE assets not installed" })
    const rel = pathname.slice("/api/local-assets/we/".length)
    if (rel === "materials/index.json") {
      return getMaterialsIndex().then(index => sendJson(res, 200, index)).catch(() => sendJson(res, 500, { error: "index failed" }))
    }
    const abs = safeJoin(weAssetsDir, rel)
    if (!abs) return sendJson(res, 403, { error: "forbidden path" })
    return serveFile(req, res, abs, true)
  }

  if (pathname === "/vendor/webwallgl.js") {
    return serveFile(req, res, VENDOR_FILE, true)
  }

  if (pathname.startsWith("/w/")) {
    const rest = pathname.slice("/w/".length)
    const slash = rest.indexOf("/")
    if (slash <= 0) return sendJson(res, 404, { error: "not found" })
    const id = decodeURIComponent(rest.slice(0, slash))
    const entry = byId.get(id)
    if (!entry) return sendJson(res, 404, { error: "unknown wallpaper" })
    const relRaw = rest.slice(slash + 1)
    const abs = safeJoin(entry.dir, relRaw)
    if (!abs) return sendJson(res, 403, { error: "forbidden path" })
    const ext = path.extname(abs).toLowerCase()
    if (ext === ".html" || ext === ".htm") {
      return serveFile(req, res, abs, false, html => injectAtHeadStart(html, WEB_SHIM))
    }
    return serveFile(req, res, abs, true)
  }

  // --- renderer asset proxy from app.asar

  if (!asar.files.size) loadAsar()
  if (!asar.files.size) {
    return sendText(res, 500, `qoder-wallpaper-host: cannot read ${asar.error || ASAR_FILE}`, "text/plain; charset=utf-8")
  }
  let rel
  try { rel = decodeURIComponent(pathname).replace(/^\/+/, "") } catch { return sendText(res, 400, "bad path") }
  if (!rel) rel = "index.html"
  if (rel.endsWith("/")) rel += "index.html"
  if (rel.split(/[\\/]/).some(seg => seg === "..")) return sendText(res, 403, "forbidden")
  const key = "out/renderer/" + rel
  const entry = asar.files.get(key)
  if (!entry) {
    // assets requested relative to nested file paths may not exist; plain 404
    return sendText(res, 404, "not found")
  }
  let buf
  try { buf = readAsarEntry(entry) } catch (err) {
    log("asar read failed:", key, err.message)
    return sendText(res, 500, "asset read failed")
  }
  if (!buf) return sendText(res, 404, "not found")
  const ext = path.extname(key).toLowerCase()
  if (key === "out/renderer/index.html") {
    const st = getStamps()
    const html = buf.toString("utf8")
    const snippet = `<link rel="stylesheet" href="/__wpbg/theme.css?v=${st.css}" data-qoder-wp="1" /><script src="/__wpbg/theme.js?v=${st.js}" data-qoder-wp="1"></script>`
    buf = Buffer.from(injectBeforeHeadClose(html, snippet), "utf8")
  }
  res.writeHead(200, {
    "Content-Type": RENDERER_MIME[ext] || "application/octet-stream",
    "Content-Length": buf.length,
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": key === "out/renderer/index.html" ? "no-store" : "public, max-age=3600",
  })
  if (req.method === "HEAD") return res.end()
  res.end(buf)
}

// ---------------------------------------------------------------- startup

async function main() {
  ensureDataDir()
  truncateFile(LOG_FILE, 600)
  log(`starting qoder-wallpaper-host v${HOST_VERSION} on 127.0.0.1:${PORT}; asar=${ASAR_FILE}`)
  // load Qoder config (settings.json + host-bg.json)
  profileQoder.settingsStamp = fileSig(SETTINGS_FILE)
  profileQoder.settings = await loadSettingsFromDisk(SETTINGS_FILE)
  let hraw = await loadHostFromDisk(HOST_CONFIG_FILE)
  if (!hraw) { profileQoder.host = structuredClone(DEFAULT_HOST); await writeHostConfig(profileQoder) }
  else { profileQoder.host = hraw; profileQoder.hostStamp = fileSig(HOST_CONFIG_FILE) }
  // load ChatGPT / panel config (chatgpt-settings.json + chatgpt-host-bg.json);
  // seed once from the Qoder files on first run, then never share or sync writes
  if (existsSync(CHATGPT_SETTINGS_FILE)) {
    profileChatgpt.settings = await loadSettingsFromDisk(CHATGPT_SETTINGS_FILE)
    profileChatgpt.settingsStamp = fileSig(CHATGPT_SETTINGS_FILE)
  } else {
    profileChatgpt.settings = structuredClone(profileQoder.settings)
    await writeSettings(profileChatgpt)
    log("seeded chatgpt-settings.json from Qoder settings")
  }
  if (existsSync(CHATGPT_HOST_CONFIG_FILE)) {
    profileChatgpt.host = (await loadHostFromDisk(CHATGPT_HOST_CONFIG_FILE)) || structuredClone(DEFAULT_HOST)
    profileChatgpt.hostStamp = fileSig(CHATGPT_HOST_CONFIG_FILE)
  } else {
    profileChatgpt.host = structuredClone(profileQoder.host)
    await writeHostConfig(profileChatgpt)
    log("seeded chatgpt-host-bg.json from Qoder host config")
  }
  loadAsar()
  // initial scan
  steamRoots = await detectSteamRoots()
  await discoverWeAssets()
  log(`steam roots: ${steamRoots.length}; we assets: ${weAssetsDir || "none"}`)
  await scheduleRescan()
  for (const profile of PROFILES) profile.live = computeLiveWallpaper(profile)

  const server = http.createServer((req, res) => {
    try { serverHandler(req, res) } catch (err) {
      log("handler error:", err.stack || err.message)
      try { if (!res.headersSent) sendJson(res, 500, { error: "internal error" }) } catch { /* ignore */ }
    }
  })
  server.on("clientError", (err, socket) => { if (socket.writable) socket.end("HTTP/1.1 400 Bad Request\r\n\r\n") })
  server.on("error", err => {
    if (err.code === "EADDRINUSE") {
      log(`port ${PORT} already in use; another host server is running, exiting quietly`)
      process.exit(0)
    }
    log("server error:", err.message)
    process.exit(1)
  })
  await new Promise((resolve, reject) => {
    server.listen(PORT, "127.0.0.1", resolve)
    server.once("error", reject)
  }).catch(err => {
    if (err.code === "EADDRINUSE") { log(`port ${PORT} already in use; exiting quietly`); process.exit(0) }
    throw err
  })
  log(`listening on http://127.0.0.1:${PORT}`)

  // keep library fresh for uploads / Steam changes, and watch config through polling
  setInterval(() => { scheduleRescan().catch(() => {}) }, 20000).unref?.()
  setInterval(() => { if (Date.now() - lastRescanAt > 15000) scheduleRescan().catch(() => {}) }, 5000).unref?.()

  // carousel driven by the host for the ChatGPT / panel profile only
  let lastCarouselAt = Date.now()
  setInterval(() => {
    refreshDynamic().then(async () => {
      const profile = profileChatgpt
      if (!profile.settings.carousel.enabled) { lastCarouselAt = Date.now(); return }
      const interval = Math.max(10, Number(profile.settings.carousel.intervalSec) || 300) * 1000
      if (Date.now() - lastCarouselAt < interval) return
      lastCarouselAt = Date.now()
      const hidden = new Set(profile.settings.hidden)
      const cands = wallpapers.filter(e => !e.unsupported && !hidden.has(e.id))
      if (cands.length < 2) return
      const curId = profile.host.wallpaperId || profile.settings.lastWallpaperId
      let next
      if (profile.settings.carousel.shuffle) {
        let idx = Math.floor(Math.random() * cands.length)
        if (cands[idx].id === curId) idx = (idx + 1) % cands.length
        next = cands[idx]
      } else {
        const i = cands.findIndex(e => e.id === curId)
        next = cands[(i + 1 + cands.length) % cands.length]
      }
      if (!next || next.id === curId) return
      profile.settings.lastWallpaperId = next.id
      profile.host.wallpaperId = null
      profile.live = computeLiveWallpaper(profile)
      await Promise.all([writeSettings(profile), writeHostConfig(profile)])
      log("chatgpt carousel ->", next.id)
    }).catch(() => {})
  }, 5000).unref?.()
}

main().catch(err => {
  log("fatal:", err.stack || err.message)
  process.exit(1)
})
