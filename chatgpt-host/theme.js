// Injected into ChatGPT's renderer at document-start via CDP (Page.addScriptToEvaluateOnNewDocument).
// Mounts a fixed wallpaper iframe behind #root, links the glass theme, keeps variables in sync
// with the ChatGPT profile config (chatgpt-host-bg.json), hot-reloads CSS, and uploads DOM diagnostics.
(() => {
  if (window.__chatgptWpTheme) return
  window.__chatgptWpTheme = true

  let started = false
  function start() {
    if (started) return true
    const html = document.documentElement
    if (!html) return false
    started = true

    const INJECTOR_PORT = Number("__CHATGPT_WP_PORT__") || 24620
    const HOST_PORT = Number("__QODER_WP_PORT__") || 24510
    const BASE = `http://127.0.0.1:${INJECTOR_PORT}`
    const STATE_URL = `${BASE}/__cwp/state`
    const CSS_URL = `${BASE}/__cwp/theme.css`
    const FRAME_URL = `http://127.0.0.1:${HOST_PORT}/__wpbg/frame?profile=chatgpt`

    let link = null
    let bg = null
    let scrim = null
    let frame = null
    let cssVer = null
    let cssLoaded = false
    let cssRetryAt = 0
    let lastState = null
    let lastStateKey = ""
    let lastHostSig = ""
    let diagTimer = null
    let diagScheduledAt = 0
    let initialDiagSent = false
    const pageErrors = []
    const frameStatus = { status: "", key: "" }

    window.addEventListener("error", event => {
      if (pageErrors.length < 30) pageErrors.push(`error: ${String(event.message || "").slice(0, 300)} @${String(event.filename || "").slice(-80)}:${event.lineno || 0}`)
    })
    window.addEventListener("unhandledrejection", event => {
      if (pageErrors.length < 30) pageErrors.push(`rejection: ${String(event.reason?.message || event.reason || "").slice(0, 300)}`)
    })
    window.addEventListener("message", event => {
      const d = event.data
      if (d && d.__qwpFrame === true && frame && event.source === frame.contentWindow) {
        if (d.type === "pong" || d.type === "ready") {
          frameStatus.status = d.status || ""
          frameStatus.key = d.key || ""
        }
      }
    })

    function reloadCss(ver) {
      if (!link) ensureLink()
      if (!link) return
      cssLoaded = false
      cssRetryAt = Date.now() + 1500
      link.href = CSS_URL + `?v=${encodeURIComponent(ver || "0")}&r=${Date.now()}`
    }
    function ensureLink() {
      if (link && link.isConnected) return link
      link = document.querySelector('link[data-chatgpt-wp]')
      if (!link) {
        link = document.createElement("link")
        link.rel = "stylesheet"
        link.setAttribute("data-chatgpt-wp", "1")
        link.addEventListener("load", () => { cssLoaded = true })
        link.addEventListener("error", () => { cssLoaded = false; cssRetryAt = Date.now() + 1500 })
        link.href = CSS_URL + (cssVer ? `?v=${encodeURIComponent(cssVer)}` : "")
        const parent = document.head || html
        parent.appendChild(link)
      }
      return link
    }
    function placeLink() {
      if (link && document.head && link.parentNode !== document.head) document.head.appendChild(link)
    }
    document.addEventListener("DOMContentLoaded", placeLink, { once: true })

    function mount() {
      if (bg) return
      if (!link) ensureLink()
      placeLink()
      bg = document.createElement("div")
      bg.id = "chatgpt-wp-bg"
      bg.setAttribute("aria-hidden", "true")
      frame = document.createElement("iframe")
      frame.setAttribute("src", FRAME_URL)
      frame.setAttribute("title", "wallpaper")
      frame.setAttribute("frameborder", "0")
      frame.setAttribute("tabindex", "-1")
      frame.setAttribute("aria-hidden", "true")
      frame.setAttribute("allow", "autoplay")
      bg.appendChild(frame)
      scrim = document.createElement("div")
      scrim.id = "chatgpt-wp-scrim"
      scrim.setAttribute("aria-hidden", "true")
      html.appendChild(bg)
      html.appendChild(scrim)
    }

    function disable() {
      html.removeAttribute("data-chatgpt-wp")
      if (bg) bg.style.display = "none"
      if (scrim) scrim.style.display = "none"
    }

    function applyHost(host) {
      if (!host || host.enabled === false) { disable(); return }
      mount()
      if (bg) bg.style.display = ""
      if (scrim) scrim.style.display = ""
      const panel = Math.min(0.98, Math.max(0.15, Number(host.panel ?? 0.72)))
      const blur = Math.min(60, Math.max(0, Number(host.blur ?? 0)))
      const dim = Math.min(0.85, Math.max(0, Number(host.dim ?? 0.12)))
      const brightness = Math.min(1.6, Math.max(0.3, Number(host.brightness ?? 0.92)))
      const saturate = Math.min(2.5, Math.max(0, Number(host.saturate ?? 1.08)))
      html.style.setProperty("--chatgpt-wp-panel", panel.toFixed(3))
      html.style.setProperty("--chatgpt-wp-blur", `${blur}px`)
      html.style.setProperty("--chatgpt-wp-dim", String(dim))
      html.style.setProperty("--chatgpt-wp-brightness", String(brightness))
      html.style.setProperty("--chatgpt-wp-saturate", String(saturate))
      html.setAttribute("data-chatgpt-wp", "on")
    }

    function colorAlpha(color) {
      const c = String(color || "").trim()
      if (!c || c === "transparent") return 0
      const m = /^rgba?\(([^)]+)\)/.exec(c)
      if (m) {
        const parts = m[1].split(/[,/\s]+/).filter(Boolean)
        return parts.length >= 4 ? Number(parts[3]) : 1
      }
      const slash = /\/([^)]+)\)/.exec(c)
      if (slash) {
        const a = slash[1].trim()
        if (a.endsWith("%")) return Number(a.slice(0, -1)) / 100
        const n = Number(a)
        if (Number.isFinite(n)) return n
      }
      return 1
    }

    function collectDomDiag() {
      const vw = window.innerWidth || 1
      const vh = window.innerHeight || 1
      const vpArea = vw * vh
      const items = []
      const nodes = document.querySelectorAll("body *")
      for (const el of nodes) {
        if (bg && (el === bg || bg.contains(el))) continue
        if (scrim && el === scrim) continue
        const rect = el.getBoundingClientRect()
        if (rect.width <= 0 || rect.height <= 0) continue
        const area = rect.width * rect.height
        if (area < vpArea * 0.015) continue
        const cs = getComputedStyle(el)
        const color = cs.backgroundColor || ""
        const image = cs.backgroundImage || "none"
        const alpha = colorAlpha(color)
        const hasImage = image && image !== "none"
        if (alpha < 0.04 && !hasImage) continue
        const cls = typeof el.className === "string" ? el.className : (el.getAttribute("class") || "")
        items.push({
          tag: el.tagName.toLowerCase(),
          id: el.id || undefined,
          cls: cls.slice(0, 180),
          rect: [Math.round(rect.left), Math.round(rect.top), Math.round(rect.width), Math.round(rect.height)],
          bg: color,
          img: hasImage ? image.slice(0, 120) : undefined,
          pos: cs.position,
          z: cs.zIndex,
          op: cs.opacity,
          radius: cs.borderRadius,
          overflow: cs.overflow,
        })
        if (items.length >= 160) break
      }
      items.sort((a, b) => (b.rect[2] * b.rect[3]) - (a.rect[2] * a.rect[3]))
      const st = lastState
      return {
        href: location.href,
        theme: { attr: html.getAttribute("data-theme"), cls: html.className, wp: html.getAttribute("data-chatgpt-wp"), preset: html.getAttribute("data-appearance-preset") },
        viewport: [vw, vh],
        state: st ? {
          host: st.host, wallpaper: st.wallpaper ? { id: st.wallpaper.id, sourceId: st.wallpaper.sourceId, type: st.wallpaper.type, file: st.wallpaper.file, title: st.wallpaper.title } : null,
          frameKey: st.frameKey, stateKey: st.stateKey, cssVersion: st.cssVersion, jsVersion: st.jsVersion, libraryCount: st.libraryCount, weAssets: st.weAssets,
        } : null,
        frameStatus,
        css: { loaded: cssLoaded, ver: cssVer, href: link ? link.href : null },
        errors: pageErrors.slice(0, 30),
        nodes: items.slice(0, 90),
      }
    }

    function sendDiag(reason) {
      if (!frame || !frame.contentWindow) return
      try {
        frame.contentWindow.postMessage({ __qwp: true, type: "ping" }, "*")
        const data = { reason, at: Date.now(), ...collectDomDiag() }
        fetch(`${BASE}/__cwp/diag`, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=UTF-8" },
          body: JSON.stringify(data),
        }).catch(() => {})
      } catch { /* frame gone */ }
    }
    function scheduleDiag(reason, delay = 1200) {
      const now = Date.now()
      if (diagTimer && now - diagScheduledAt < 600) return
      if (diagTimer) clearTimeout(diagTimer)
      diagScheduledAt = now
      diagTimer = setTimeout(() => { diagTimer = null; sendDiag(reason) }, delay)
    }

    async function poll() {
      let st = null
      try {
        const res = await fetch(STATE_URL, { cache: "no-store" })
        if (res.ok) {
          const data = await res.json()
          if (data && data.ok) st = data
        }
      } catch { /* retry */ }
      if (st) {
        lastState = st
        if (cssVer == null) cssVer = st.cssVersion
        if (st.cssVersion && st.cssVersion !== cssVer) {
          cssVer = st.cssVersion
          reloadCss(cssVer)
        }
        const hostSig = JSON.stringify(st.host)
        if (hostSig !== lastHostSig) {
          lastHostSig = hostSig
          applyHost(st.host)
          if (initialDiagSent) scheduleDiag("host-config", 1600)
        }
        if (st.stateKey !== lastStateKey) {
          lastStateKey = st.stateKey
          if (initialDiagSent) scheduleDiag("state-change", 1800)
        }
      }
      // Startup-stage requests can be blocked before CSP bypass is active; retry the
      // stylesheet on its own schedule even if the state fetch is still failing.
      if (!cssLoaded && Date.now() >= cssRetryAt) {
        reloadCss(cssVer || String(Date.now()))
      }
      setTimeout(poll, 1500)
    }

    ensureLink()
    applyHost({ enabled: true })
    void poll()
    setTimeout(() => {
      initialDiagSent = true
      if (bg && bg.style.display !== "none") {
        try { frame?.contentWindow?.postMessage({ __qwp: true, type: "ping" }, "*") } catch { /* ignore */ }
      }
      sendDiag("boot")
    }, 4500)
    setTimeout(() => { scheduleDiag("settled", 200) }, 12000)

    window.__chatgptWp = { sendDiag, state: () => lastState }
    return true
  }

  if (!start()) {
    const tryStart = () => {
      if (!start()) return
      observer.disconnect()
      document.removeEventListener("DOMContentLoaded", tryStart)
    }
    const observer = new MutationObserver(tryStart)
    observer.observe(document, { childList: true })
    document.addEventListener("DOMContentLoaded", tryStart)
  }
})()
