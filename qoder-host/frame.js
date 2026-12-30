// Renders the active plugin wallpaper as a full-viewport background inside the host iframe.
(() => {
  const STAGE = document.getElementById("stage")
  const FALLBACK = document.getElementById("fallback")
  const encRel = rel => String(rel).split("/").map(encodeURIComponent).join("/")
  const PROFILE = new URLSearchParams(location.search).get("profile") === "chatgpt" ? "chatgpt" : "qoder"
  const STATE_URL = PROFILE === "chatgpt" ? "/__wpbg/state?profile=chatgpt" : "/__wpbg/state"

  let state = null
  let frameKey = null
  let frameVer = null
  let currentToken = 0
  let engine = null
  let engineBox = null
  let slideTimer = null
  let status = "idle"
  let statusDetail = ""
  let lastReport = null
  let enginePromise = null

  function setStatus(next, detail = "") {
    status = next
    statusDetail = detail
  }

  function report(type, extra = {}) {
    const body = { type, key: frameKey, wallpaper: state?.wallpaper?.id || null, status, detail: statusDetail, ...extra }
    lastReport = { ts: Date.now(), ...body }
    fetch("/__wpbg/report", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => {})
  }

  function showFallback(w, title = "") {
    FALLBACK.replaceChildren()
    if (w && w.preview) {
      const img = new Image()
      img.className = "fb-img"
      img.decoding = "async"
      img.src = `/w/${encodeURIComponent(w.sourceId || w.id)}/${encRel(w.preview)}`
      img.addEventListener("error", () => img.remove(), { once: true })
      FALLBACK.appendChild(img)
    }
    if (title) FALLBACK.title = title
  }

  function clearCurrent() {
    currentToken++
    if (slideTimer) { clearInterval(slideTimer); slideTimer = null }
    if (engine) {
      try { engine.destroy({ releasePkgCache: false }) } catch { /* already gone */ }
      engine = null
    }
    if (engineBox) { try { engineBox.remove() } catch { /* ignore */ } engineBox = null }
    STAGE.replaceChildren()
  }

  function makeLayer(tag, className, url) {
    const el = document.createElement(tag)
    el.className = `layer ${className || ""}`.trim()
    if (url != null) el.src = url
    return el
  }

  function mountImage(w, url) {
    const img = makeLayer("img", "wp-image", url)
    img.alt = ""
    img.decoding = "async"
    img.addEventListener("load", () => {
      setStatus("image-ready")
      report("ready", { type: w.type })
    }, { once: true })
    img.addEventListener("error", () => {
      setStatus("image-error")
      showFallback(w)
      report("error", { type: w.type, error: "image load failed" })
    }, { once: true })
    STAGE.appendChild(img)
  }

  function mountSlideshow(w, urlFor) {
    const images = (w.images || []).filter(Boolean)
    if (!images.length) { setStatus("slideshow-empty"); return }
    const box = document.createElement("div")
    box.className = "layer slideshow"
    const slides = images.map((rel, index) => {
      const img = document.createElement("img")
      img.className = index === 0 ? "slide active" : "slide"
      img.alt = ""
      img.decoding = "async"
      img.src = urlFor(rel)
      box.appendChild(img)
      return img
    })
    STAGE.appendChild(box)
    setStatus("slideshow-ready")
    report("ready", { type: "slideshow", count: images.length })
    if (slides.length < 2) return
    let index = 0
    const interval = Math.max(1000, Number(w.intervalSec || 10) * 1000)
    slideTimer = setInterval(() => {
      slides[index].classList.remove("active")
      index = (index + 1) % slides.length
      slides[index].classList.add("active")
    }, interval)
  }

  function mountVideo(w, url, plugin, host) {
    const video = makeLayer("video", "wp-video")
    video.autoplay = true
    video.loop = true
    video.playsInline = true
    video.preload = "auto"
    video.disablePictureInPicture = true
    const wantAudio = host && host.videoMuted === false && plugin && plugin.muted === false
    video.muted = true
    if (wantAudio) {
      video.muted = false
      video.volume = Math.max(0, Math.min(1, Number(plugin.volume) || 0.5))
    }
    video.src = url
    video.addEventListener("loadeddata", () => {
      setStatus("video-ready")
      report("ready", { type: "video", muted: video.muted })
    }, { once: true })
    video.addEventListener("error", () => {
      setStatus("video-error")
      showFallback(w)
      report("error", { type: "video", error: "media load failed" })
    }, { once: true })
    STAGE.appendChild(video)
    const tryPlay = () => video.play().catch(err => {
      if (!video.muted) {
        video.muted = true
        video.play().then(() => report("autoplay", { type: "video", fallbackMuted: true })).catch(err2 => {
          setStatus("video-blocked", String(err2?.message || err2))
          report("error", { type: "video", error: String(err2?.message || err2) })
        })
        return
      }
      setStatus("video-blocked", String(err?.message || err))
      report("error", { type: "video", error: String(err?.message || err) })
    })
    tryPlay()
  }

  function mountWeb(w, url) {
    const iframe = makeLayer("iframe", "wp-web", url)
    iframe.setAttribute("allow", "autoplay; fullscreen")
    iframe.setAttribute("scrolling", "no")
    iframe.addEventListener("load", () => {
      setStatus("web-ready")
      report("ready", { type: "web" })
    }, { once: true })
    STAGE.appendChild(iframe)
    setStatus("web-loading")
  }

  function loadEngine() {
    if (window.WebWallGL) return Promise.resolve(window.WebWallGL)
    if (!enginePromise) {
      enginePromise = new Promise((resolve, reject) => {
        const script = document.createElement("script")
        script.src = "/vendor/webwallgl.js"
        script.onload = () => window.WebWallGL ? resolve(window.WebWallGL) : reject(new Error("WebWallGL global missing after load"))
        script.onerror = () => reject(new Error("WebWallGL script failed to load"))
        document.head.appendChild(script)
      })
      enginePromise.catch(() => { enginePromise = null })
    }
    return enginePromise
  }

  async function mountScene(w, srcId, plugin, host, token) {
    setStatus("scene-loading")
    let WebWallGL
    try { WebWallGL = await loadEngine() } catch (err) {
      if (token !== currentToken) return
      setStatus("scene-engine-error", String(err?.message || err))
      showFallback(w)
      report("error", { type: "scene", error: String(err?.message || err) })
      return
    }
    if (token !== currentToken) return
    const box = document.createElement("div")
    box.className = "layer scene"
    STAGE.appendChild(box)
    engineBox = box
    const finishError = msg => {
      if (token !== currentToken) return
      setStatus("scene-error", msg)
      showFallback(w)
      report("error", { type: "scene", error: msg })
    }
    const opts = {
      source: WebWallGL.httpSource(`${location.origin}/w/${encodeURIComponent(srcId)}/`),
      fit: plugin?.scene?.fit || "cover",
      fps: plugin?.scene?.fps || 60,
      renderDpr: plugin?.scene?.renderDpr || undefined,
      volume: plugin?.muted === false && host?.videoMuted === false ? (Number(plugin?.volume) || 0) : 0,
      scriptTrust: plugin?.scene?.scriptTrust || "isolated",
      webSandbox: plugin?.webSandbox || "strict",
      localAssets: state?.weAssets ? (plugin?.localAssets || "lazy") : "off",
      properties: w.properties || {},
      autoplay: true,
      fadeIn: true,
      mountTimeoutMs: 90000,
      onReady: () => {
        if (token !== currentToken) return
        setStatus("scene-ready")
        report("ready", { type: "scene" })
      },
      onError: err => {
        finishError(String(err?.message || err))
      },
      onDiagnostic: (msg, level) => {
        if (level === "error") report("diagnostic", { level, msg: String(msg).slice(0, 500) })
      },
    }
    try {
      const maybePromise = WebWallGL.mount(box, opts)
      const instance = maybePromise && typeof maybePromise.then === "function" ? await maybePromise : maybePromise
      if (token !== currentToken) {
        try { instance?.destroy?.({ releasePkgCache: true }) } catch { /* ignore */ }
        return
      }
      engine = instance
    } catch (err) {
      try { if (err?.instance) err.instance.destroy?.({ releasePkgCache: true }) } catch { /* ignore */ }
      if (engineBox === box) { try { box.remove() } catch { /* ignore */ } engineBox = null }
      finishError(String(err?.message || err))
    }
  }

  function applyWallpaper(st) {
    const w = st.wallpaper
    const plugin = st.plugin || {}
    const host = st.host || {}
    clearCurrent()
    const token = currentToken
    if (!w) {
      showFallback(null)
      setStatus("no-wallpaper")
      return
    }
    showFallback(w)
    const srcId = w.sourceId || w.id
    const urlFor = rel => `/w/${encodeURIComponent(srcId)}/${encRel(rel)}`
    if (w.type === "video" && w.file) { mountVideo(w, urlFor(w.file), plugin, host); return }
    if ((w.type === "image" || w.type === "gif") && w.file) { mountImage(w, urlFor(w.file)); return }
    if (w.type === "slideshow" && Array.isArray(w.images) && w.images.length) { mountSlideshow(w, urlFor); return }
    if (w.type === "web" && w.file) { mountWeb(w, urlFor(w.file)); return }
    if (w.type === "scene") { void mountScene(w, srcId, plugin, host, token); return }
    setStatus("unsupported", w.type)
  }

  async function poll() {
    try {
      const res = await fetch(STATE_URL, { cache: "no-store" })
      if (res.ok) {
        const st = await res.json()
        if (st && st.ok) {
          if (frameVer && st.frameVersion && st.frameVersion !== frameVer) {
            location.reload()
            return
          }
          frameVer = st.frameVersion
          state = st
          if (st.frameKey !== frameKey) {
            frameKey = st.frameKey
            try { applyWallpaper(st) } catch (err) {
              setStatus("apply-error", String(err?.message || err))
              showFallback(st.wallpaper)
              report("error", { type: "apply", error: String(err?.message || err) })
            }
            report("mount", { type: st.wallpaper?.type || "none", title: st.wallpaper?.title || null })
          }
        }
      }
    } catch { /* server momentarily unavailable; keep polling */ }
    setTimeout(poll, 1500)
  }

  window.addEventListener("message", event => {
    const d = event.data
    if (d && d.__qwpFrame) { /* outgoing marker only; ignore */ }
    if (!d || d.__qwp !== true || event.source !== window.parent) return
    if (d.type === "diag") {
      fetch("/__wpbg/diag", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: "host",
          ...d.data,
          frame: {
            key: frameKey,
            status,
            detail: statusDetail,
            lastReport,
            wallpaper: state?.wallpaper ? { id: state.wallpaper.id, sourceId: state.wallpaper.sourceId, type: state.wallpaper.type, file: state.wallpaper.file } : null,
          },
        }),
      }).catch(() => {})
    } else if (d.type === "ping") {
      try { window.parent.postMessage({ __qwpFrame: true, type: "pong", status, key: frameKey }, "*") } catch { /* ignore */ }
    }
  })

  try { window.parent.postMessage({ __qwpFrame: true, type: "ready" }, "*") } catch { /* ignore */ }
  void poll()
})()
