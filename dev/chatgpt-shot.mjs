// Dev-only: bring ChatGPT target to front, wait, capture CDP screenshot.
import { writeFile } from "node:fs/promises"
const PORT = process.argv[2] || "24610"
const OUT = process.argv[3] || "dev/shots/chatgpt.png"
const WAIT = Number(process.argv[4] || 800)
const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
const page = list.find(t => t.type === "page" && /^app:\/\//.test(t.url)) || list.find(t => t.type === "page")
const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
let seq = 0; const pending = new Map()
ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id !== undefined && pending.has(m.id)) { const { resolve, reject } = pending.get(m.id); pending.delete(m.id); m.error ? reject(new Error(m.error.message)) : resolve(m.result) } }
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })) })
await send("Page.enable")
await send("Page.bringToFront")
await new Promise(r => setTimeout(r, WAIT))
let r
try { r = await send("Page.captureScreenshot", { format: "png", fromSurface: true }) } catch (e) { console.error("capture failed:", e.message); process.exit(1) }
await writeFile(OUT, Buffer.from(r.data, "base64"))
console.log("SHOT:", OUT, Buffer.from(r.data, "base64").length)
ws.close()
