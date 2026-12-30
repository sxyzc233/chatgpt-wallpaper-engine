// Dev-only: probe a running ChatGPT/Codex Electron page via CDP.
// Usage: node dev/chatgpt-cdp.mjs <port> [outPng|-] [evalFileOrCode] [waitMs] [--reload]
import { readFile, writeFile } from "node:fs/promises"

const PORT = process.argv[2] || "24610"
const OUT = process.argv[3] || "-"
const CODE = process.argv[4] && process.argv[4] !== "-" ? process.argv[4] : ""
const WAIT = Number(process.argv[5] || 1500)
const RELOAD = process.argv.includes("--reload")
const sleep = ms => new Promise(r => setTimeout(r, ms))

const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
const page = list.find(t => t.type === "page" && /^app:\/\//.test(t.url)) || list.find(t => t.type === "page")
if (!page) { console.error("no ChatGPT page target"); process.exit(1) }
console.log("TARGET:", page.url, page.title)
const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
let seq = 0
const pending = new Map()
const logs = []
ws.onmessage = ev => {
  const m = JSON.parse(ev.data)
  if (m.id !== undefined && pending.has(m.id)) {
    const { resolve, reject } = pending.get(m.id); pending.delete(m.id)
    m.error ? reject(new Error(m.error.message)) : resolve(m.result)
  } else if (m.method === "Runtime.consoleAPICalled") {
    logs.push(`${m.params.type}: ${m.params.args.map(a => a.value ?? a.description ?? a.type).join(" ").slice(0, 500)}`)
  } else if (m.method === "Runtime.exceptionThrown") {
    logs.push(`EXCEPTION: ${(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text || "").slice(0, 800)}`)
  } else if (m.method === "Log.entryAdded") {
    const e = m.params.entry
    logs.push(`LOG[${e.level}/${e.source}]: ${(e.text || "").slice(0, 500)} ${e.url || ""}`)
  } else if (m.method === "Network.loadingFailed") {
    logs.push(`NETFAIL: ${m.params.errorText} ${m.params.type} ${m.params.requestId}`)
  }
}
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++seq; pending.set(id, { resolve, reject })
  ws.send(JSON.stringify({ id, method, params }))
})
await send("Runtime.enable")
await send("Page.enable")
await send("Log.enable")
await send("Network.enable")
if (RELOAD) {
  await send("Page.reload", { ignoreCache: false })
  await sleep(WAIT)
}
const ev = async expression => {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })
  if (r.exceptionDetails) return { __evalError: r.exceptionDetails.exception?.description || r.exceptionDetails.text }
  return r.result?.value
}
const DEFAULT_PROBE = `(() => ({
  href: location.href,
  title: document.title,
  readyState: document.readyState,
  htmlAttrs: Array.from(document.documentElement.attributes).map(a => a.name + '=' + a.value),
  bodyAttrs: document.body ? Array.from(document.body.attributes).map(a => a.name + '=' + a.value) : null,
  rootChildren: document.getElementById('root') ? document.getElementById('root').children.length : -1,
  bodyText: (document.body?.innerText || '').slice(0, 1200),
  loader: !!document.querySelector('.startup-loader'),
  scripts: Array.from(document.scripts).map(s => s.src || ('inline:' + (s.textContent || '').length)),
  styles: Array.from(document.querySelectorAll('link[rel=stylesheet]')).map(l => l.href),
  lsKeys: Object.keys(localStorage).slice(0, 40),
  ssKeys: Object.keys(sessionStorage).slice(0, 40),
}))()`
const code = CODE
  ? (CODE.endsWith(".js") || CODE.endsWith(".mjs") ? await readFile(CODE, "utf8").catch(() => CODE) : CODE)
  : DEFAULT_PROBE
const res = await ev(code)
console.log("EVAL:", typeof res === "string" ? res : JSON.stringify(res, null, 1))
if (OUT && OUT !== "-") {
  await sleep(300)
  const r = await send("Page.captureScreenshot", { format: "png" })
  await writeFile(OUT, Buffer.from(r.data, "base64"))
  console.log("SHOT:", OUT)
}
if (logs.length) console.log("LOGS:\n" + logs.slice(-40).join("\n"))
ws.close()
