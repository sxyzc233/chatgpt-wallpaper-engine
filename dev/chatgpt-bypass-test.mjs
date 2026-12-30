const list = await (await fetch('http://127.0.0.1:24610/json/list')).json()
const page = list.find(t => t.type === 'page' && /^app:\/\//.test(t.url))
const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
let seq = 0; const pending = new Map(); const logs = []
ws.onmessage = ev => {
  const m = JSON.parse(ev.data)
  if (m.id !== undefined && pending.has(m.id)) { const { resolve, reject } = pending.get(m.id); pending.delete(m.id); m.error ? reject(new Error(m.error.message)) : resolve(m.result) }
  else if (m.method === 'Log.entryAdded') logs.push(`LOG[${m.params.entry.level}]: ${m.params.entry.text.slice(0,300)}`)
  else if (m.method === 'Runtime.exceptionThrown') logs.push('EXC: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).slice(0,300))
}
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })) })
await send('Runtime.enable'); await send('Page.enable'); await send('Log.enable')
const ev = async expression => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) return { err: r.exceptionDetails.exception?.description || r.exceptionDetails.text }; return r.result?.value }
const fetchExpr = `fetch('http://127.0.0.1:24510/health',{mode:'cors'}).then(r=>'OK '+r.status).catch(e=>'FAIL '+e.message)`
const iframeExpr = `new Promise(res => { const f=document.createElement('iframe'); f.src='http://127.0.0.1:24510/__wpbg/frame'; f.style.cssText='position:fixed;left:0;top:0;width:200px;height:120px;opacity:0.01;z-index:999999'; let done=false; f.onload=()=>{done=true;res('IFRAME LOADED')}; f.onerror=()=>{done=true;res('IFRAME ERROR')}; document.body.appendChild(f); setTimeout(()=>{ if(!done) res('IFRAME TIMEOUT') }, 4000) })`
console.log('before bypass fetch:', await ev(fetchExpr))
await send('Page.setBypassCSP', { enabled: true })
console.log('after bypass fetch (no reload):', await ev(fetchExpr))
console.log('after bypass iframe (no reload):', await ev(iframeExpr))
await send('Page.reload'); await new Promise(r=>setTimeout(r,5000))
console.log('after reload fetch:', await ev(fetchExpr))
console.log('after reload iframe:', await ev(iframeExpr))
console.log('doc CSP metas:', await ev(`JSON.stringify(Array.from(document.querySelectorAll('meta[http-equiv]')).map(m=>m.getAttribute('http-equiv')+':'+m.content.slice(0,200)))`))
if (logs.length) console.log('LOGS:\n' + logs.slice(-20).join('\n'))
ws.close()
