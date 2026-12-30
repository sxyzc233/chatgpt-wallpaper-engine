// Standalone ChatGPT wallpaper panel (v1). Talks only to the local host server:
// GET /__panel/library, POST /__panel/{play,host,settings,hidden,import,remove,rescan}
(() => {
  const $ = sel => document.querySelector(sel)
  const $$ = sel => [...document.querySelectorAll(sel)]

  const TYPE_LABEL = { scene: "场景", web: "网页", video: "视频", image: "图片", gif: "GIF", slideshow: "幻灯片", preset: "预设", unknown: "未知", application: "应用" }
  const SOURCE_LABEL = { workshop: "创意工坊", default: "官方", project: "自制", custom: "自定义" }
  const FILTERS = [
    { key: "all", label: "全部" },
    { key: "scene", label: "场景" },
    { key: "web", label: "网页" },
    { key: "video", label: "视频" },
    { key: "image", label: "图片" },
    { key: "slideshow", label: "幻灯片" },
    { key: "custom", label: "自定义" },
  ]
  const ICON_EYE = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"></path><circle cx="12" cy="12" r="2.6"></circle></svg>'
  const ICON_EYE_OFF = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18"></path><path d="M10.6 6.2A10.6 10.6 0 0 1 12 6c6.4 0 10 6 10 6a17.7 17.7 0 0 1-3 3.7M6.3 7.9C3.7 9.5 2 12 2 12s3.6 6.5 10 6.5a10 10 0 0 0 3.8-.7"></path><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"></path></svg>'
  const ICON_TRASH = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16"></path><path d="M9 7V4.8A.8.8 0 0 1 9.8 4h4.4a.8.8 0 0 1 .8.8V7"></path><path d="M6.4 7l.8 12.2a1 1 0 0 0 1 .8h7.6a1 1 0 0 0 1-.8L17.6 7"></path><path d="M10 11v5M14 11v5"></path></svg>'

  const state = {
    library: [],
    settings: null,
    host: null,
    current: null,
    hidden: [],
    filter: "all",
    query: "",
    showHidden: false,
    importOpen: false,
    settingsOpen: false,
    pendingDelete: null,
    pendingDeleteTimer: null,
    hostHoldUntil: 0,
    hostSeq: 0,
    hostPatch: {},
    hostTimer: null,
    connected: true,
    lastActiveId: undefined,
  }

  const wpFrame = $("#wp-frame")
  const grid = $("#grid")
  const filtersEl = $("#filters")
  const searchEl = $("#search")
  const toastEl = $("#toast")
  const settingsPanel = $("#settings-panel")
  const libraryPanel = $("#library-panel")
  const btnSettings = $("#btn-settings")
  const btnEnabled = $("#btn-enabled")
  const btnEnabledLabel = $("#btn-enabled-label")
  const btnRescan = $("#btn-rescan")
  const btnImportToggle = $("#btn-import-toggle")
  const importBox = $("#import-box")
  const importPaths = $("#import-paths")
  const nowTitle = $("#now-title")
  const nowMeta = $("#now-meta")
  const nowDot = $("#now-dot")
  const libCount = $("#lib-count")
  const libEmpty = $("#lib-empty")
  const syncHint = $("#sync-hint")
  const carouselEnabled = $("#carousel-enabled")
  const carouselInterval = $("#carousel-interval")
  const carouselShuffle = $("#carousel-shuffle")
  const showHiddenEl = $("#show-hidden")
  const libraryPathsEl = $("#library-paths")
  const btnSavePaths = $("#btn-save-paths")

  let toastTimer = null
  function toast(msg, isError = false) {
    if (toastTimer) clearTimeout(toastTimer)
    toastEl.textContent = msg
    toastEl.classList.toggle("error", Boolean(isError))
    toastEl.classList.add("show")
    toastTimer = setTimeout(() => {
      toastEl.classList.remove("show")
      toastEl.classList.remove("error")
    }, 3000)
  }

  async function api(path, body) {
    const opts = body === undefined
      ? { cache: "no-store" }
      : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
    const res = await fetch(path, opts)
    let data = {}
    try { data = await res.json() } catch { /* ignore */ }
    if (!res.ok || data.ok === false) throw new Error(data.error || `请求失败 (${res.status})`)
    return data
  }

  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]))

  function isHidden(id) {
    return Array.isArray(state.hidden) && state.hidden.includes(id)
  }

  function matchesFilter(w, key) {
    if (key === "all") return true
    if (key === "scene") return w.type === "scene" || w.type === "preset"
    if (key === "image") return w.type === "image" || w.type === "gif"
    if (key === "custom") return w.source === "custom"
    return w.type === key
  }

  function visibleWallpapers() {
    const q = state.query.trim().toLowerCase()
    return state.library.filter(w => {
      if (!state.showHidden && isHidden(w.id)) return false
      if (!matchesFilter(w, state.filter)) return false
      if (!q) return true
      const hay = [w.title, w.id, ...(w.tags || [])].join(" ").toLowerCase()
      return hay.includes(q)
    })
  }

  function previewSrc(w) {
    if (!w.preview) return ""
    return `/w/${encodeURIComponent(w.id)}/${String(w.preview).split("/").map(encodeURIComponent).join("/")}`
  }

  function renderFilters() {
    filtersEl.innerHTML = FILTERS.map(f => `<button class="chip${state.filter === f.key ? " active" : ""}" type="button" data-filter="${f.key}">${f.label}</button>`).join("")
  }

  function renderGrid() {
    const list = visibleWallpapers()
    libCount.textContent = String(list.length)
    libEmpty.hidden = list.length > 0 || state.library.length === 0
    if (!list.length) {
      grid.innerHTML = ""
      return
    }
    const activeId = state.current && state.current.id
    grid.innerHTML = list.map(w => {
      const hidden = isHidden(w.id)
      const active = activeId === w.id
      const typeText = TYPE_LABEL[w.type] || w.type || "未知"
      const src = w.unsupported ? "" : previewSrc(w)
      const deleteMarkup = w.source === "custom"
        ? (state.pendingDelete === w.id
          ? `<button class="icon-btn danger confirm" type="button" data-action="delete" title="再次点击确认删除">确认删除</button>`
          : `<button class="icon-btn danger" type="button" data-action="delete" title="删除自定义壁纸">${ICON_TRASH}</button>`)
        : ""
      const hideIcon = hidden ? ICON_EYE : ICON_EYE_OFF
      const hideTitle = hidden ? "恢复显示" : "隐藏"
      return `<article class="card${active ? " active" : ""}${hidden ? " is-hidden" : ""}${w.unsupported ? " unsupported" : ""}" data-id="${esc(w.id)}" title="${esc(w.unsupported || w.title || w.id)}">
        <div class="thumb">
          <div class="thumb-fallback">${esc(typeText)}</div>
          ${src ? `<img loading="lazy" decoding="async" src="${esc(src)}" alt="" />` : ""}
          <span class="badge type">${esc(typeText)}</span>
          ${active ? '<span class="badge active">当前</span>' : ""}
          <div class="card-actions">
            <button class="icon-btn" type="button" data-action="hide" title="${hideTitle}" aria-label="${hideTitle}">${hideIcon}</button>
            ${deleteMarkup}
          </div>
        </div>
        <div class="card-meta">
          <div class="card-title">${esc(w.title || w.id)}</div>
          <div class="card-sub">${esc(SOURCE_LABEL[w.source] || w.source || "")}${w.presetOf ? " · 预设" : ""}${w.unsupported ? " · 不可用" : ""}</div>
        </div>
      </article>`
    }).join("")
  }

  function updateNow() {
    const w = state.current
    const h = state.host || {}
    const enabled = h.enabled !== false
    nowDot.classList.toggle("off", !enabled)
    if (w) {
      nowTitle.textContent = w.title || w.id
      const typeText = TYPE_LABEL[w.type] || w.type || "未知"
      const hostText = enabled ? (h.blur ? `毛玻璃预览 · 背景模糊 ${h.blur}px` : "清晰壁纸预览") : "壁纸效果已关闭"
      nowMeta.textContent = `${typeText} · ${hostText}`
    } else {
      nowTitle.textContent = "未选择壁纸"
      nowMeta.textContent = state.library.length ? "从左侧壁纸库选择一张" : "壁纸库为空，试试重新扫描或导入"
    }
  }

  function updateEnabledUI() {
    const enabled = state.host ? state.host.enabled !== false : true
    btnEnabled.setAttribute("aria-pressed", String(enabled))
    btnEnabledLabel.textContent = enabled ? "壁纸已开启" : "壁纸已关闭"
    const toggle = $('[data-host-toggle="enabled"]')
    if (toggle && document.activeElement !== toggle) toggle.checked = enabled
  }

  function applyHostVisual() {
    const h = state.host || {}
    const blur = Number(h.blur ?? 0)
    const brightness = Number(h.brightness ?? 0.92)
    const saturate = Number(h.saturate ?? 1.08)
    const dim = Number(h.dim ?? 0.12)
    wpFrame.style.filter = `blur(${blur}px) brightness(${brightness}) saturate(${saturate})`
    wpFrame.style.opacity = h.enabled === false ? "0.28" : "1"
    document.documentElement.style.setProperty("--dim", String(dim))
  }

  const RANGE_FMT = {
    panel: v => Number(v).toFixed(2),
    blur: v => String(Math.round(Number(v))),
    dim: v => Number(v).toFixed(2),
    brightness: v => Number(v).toFixed(2),
    saturate: v => Number(v).toFixed(2),
  }

  function syncHostControls() {
    const h = state.host || {}
    for (const el of $$("[data-host-range]")) {
      const name = el.dataset.hostRange
      if (document.activeElement === el) continue
      const val = Number(h[name])
      if (Number.isFinite(val)) el.value = String(val)
      const out = $(`[data-host-out="${name}"]`)
      if (out) out.textContent = (RANGE_FMT[name] || String)(el.value)
    }
    for (const el of $$("[data-host-toggle]")) {
      const name = el.dataset.hostToggle
      if (document.activeElement === el) continue
      if (name === "enabled") el.checked = h.enabled !== false
      else if (name === "videoMuted") el.checked = h.videoMuted !== false
    }
  }

  function syncSettingsControls() {
    const s = state.settings || {}
    const c = s.carousel || {}
    if (document.activeElement !== carouselEnabled) carouselEnabled.checked = Boolean(c.enabled)
    if (document.activeElement !== carouselInterval) carouselInterval.value = String(Number(c.intervalSec) || 300)
    if (document.activeElement !== carouselShuffle) carouselShuffle.checked = Boolean(c.shuffle)
    if (document.activeElement !== libraryPathsEl) libraryPathsEl.value = (s.libraryPaths || []).join("\n")
    if (document.activeElement !== showHiddenEl) showHiddenEl.checked = state.showHidden
  }

  function updateActiveCards() {
    const activeId = state.current && state.current.id
    for (const card of grid.children) {
      const id = card.dataset.id
      card.classList.toggle("active", id === activeId)
      const badge = card.querySelector(".badge.active")
      if (id === activeId && !badge) {
        const span = document.createElement("span")
        span.className = "badge active"
        span.textContent = "当前"
        card.querySelector(".thumb").appendChild(span)
      } else if (id !== activeId && badge) {
        badge.remove()
      }
    }
  }

  function reloadPreview() {
    try { wpFrame.contentWindow.location.reload() } catch { wpFrame.src = wpFrame.src }
  }

  async function playWallpaper(id) {
    const w = state.library.find(x => x.id === id)
    try {
      const d = await api("/__panel/play", { id })
      state.current = d.wallpaper
      if (state.host) state.host.wallpaperId = null
      updateNow()
      updateActiveCards()
      reloadPreview()
      toast(`已切换到「${(w && w.title) || id}」`)
    } catch (err) {
      toast(err.message, true)
    }
  }

  async function toggleHidden(w) {
    try {
      const d = await api("/__panel/hidden", { id: w.id, hidden: !isHidden(w.id) })
      state.hidden = d.hidden || []
      if (state.settings) state.settings.hidden = state.hidden
      renderGrid()
      toast(isHidden(w.id) ? `已隐藏「${w.title || w.id}」` : `已恢复「${w.title || w.id}」`)
    } catch (err) {
      toast(err.message, true)
    }
  }

  function render() {
    renderGrid()
    updateNow()
    updateEnabledUI()
  }

  function applyLibrary(d) {
    state.library = Array.isArray(d.wallpapers) ? d.wallpapers : []
    state.settings = d.settings || state.settings
    state.hidden = Array.isArray(d.hidden) ? d.hidden : (state.settings && state.settings.hidden) || []
    if (state.settings) state.settings.hidden = state.hidden
    if (d.host) state.host = d.host
    if (d.state && "wallpaper" in d.state) state.current = d.state.wallpaper
    state.pendingDelete = null
    renderFilters()
    syncSettingsControls()
    syncHostControls()
    applyHostVisual()
    render()
    state.lastActiveId = state.current && state.current.id
  }

  function queueHostPatch(patch) {
    Object.assign(state.hostPatch, patch)
    state.hostHoldUntil = Date.now() + 1500
    if (state.hostTimer) clearTimeout(state.hostTimer)
    state.hostTimer = setTimeout(flushHostPatch, 120)
  }

  async function flushHostPatch() {
    state.hostTimer = null
    const patch = state.hostPatch
    state.hostPatch = {}
    if (!Object.keys(patch).length) return
    const seq = ++state.hostSeq
    try {
      const d = await api("/__panel/host", patch)
      if (seq !== state.hostSeq) return
      state.host = d.host
      if (d.wallpaper !== undefined) state.current = d.wallpaper
      state.hostHoldUntil = Date.now() + 600
      syncHostControls()
      applyHostVisual()
      render()
    } catch (err) {
      toast(err.message, true)
    }
  }

  async function postHost(patch) {
    Object.assign(state.host, patch)
    state.hostHoldUntil = Date.now() + 1500
    applyHostVisual()
    updateEnabledUI()
    updateNow()
    try {
      const d = await api("/__panel/host", patch)
      state.host = d.host
      if (d.wallpaper !== undefined) state.current = d.wallpaper
      syncHostControls()
      applyHostVisual()
      render()
      return d
    } catch (err) {
      toast(err.message, true)
      throw err
    }
  }

  async function rescan(silent = false) {
    const original = btnRescan.innerHTML
    btnRescan.disabled = true
    btnRescan.textContent = "扫描中…"
    try {
      const d = await api("/__panel/rescan", {})
      applyLibrary(d)
      if (!silent) toast(`已重新扫描：共 ${state.library.length} 张壁纸`)
    } catch (err) {
      toast(err.message, true)
    } finally {
      btnRescan.disabled = false
      btnRescan.innerHTML = original
    }
  }

  async function saveCarousel() {
    const interval = Math.min(86400, Math.max(10, Math.round(Number(carouselInterval.value) || 300)))
    carouselInterval.value = String(interval)
    try {
      const d = await api("/__panel/settings", { carousel: { enabled: carouselEnabled.checked, intervalSec: interval, shuffle: carouselShuffle.checked } })
      state.settings = { ...(state.settings || {}), ...d.settings }
      toast(carouselEnabled.checked ? `轮播已开启，每 ${interval} 秒切换` : "轮播已关闭")
    } catch (err) {
      toast(err.message, true)
    }
  }

  async function savePaths() {
    const paths = libraryPathsEl.value.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
    btnSavePaths.disabled = true
    try {
      const d = await api("/__panel/settings", { libraryPaths: paths })
      state.settings = { ...(state.settings || {}), ...d.settings }
      await rescan(true)
      toast(`已保存 ${paths.length} 个自定义目录并重新扫描`)
    } catch (err) {
      toast(err.message, true)
    } finally {
      btnSavePaths.disabled = false
    }
  }

  async function runImport() {
    const paths = importPaths.value.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
    if (!paths.length) { toast("请先填写至少一个本地文件绝对路径", true); return }
    const btn = $("#btn-import-run")
    btn.disabled = true
    btn.textContent = "导入中…"
    try {
      const d = await api("/__panel/import", { paths })
      applyLibrary(d)
      const added = (d.added || []).length
      const errors = d.errors || []
      if (added) {
        importPaths.value = ""
        toast(errors.length ? `已导入 ${added} 个，失败 ${errors.length} 个：${errors[0].reason}` : `已导入 ${added} 个壁纸`, errors.length > 0)
      } else {
        toast(errors.length ? `导入失败：${errors[0].reason}` : "没有导入任何文件", true)
      }
    } catch (err) {
      toast(err.message, true)
    } finally {
      btn.disabled = false
      btn.textContent = "导入到壁纸库"
    }
  }

  function setSettingsOpen(open) {
    state.settingsOpen = open
    settingsPanel.hidden = !open
    btnSettings.setAttribute("aria-pressed", String(open))
    if (open) { syncHostControls(); syncSettingsControls() }
  }

  function setImportOpen(open) {
    state.importOpen = open
    importBox.hidden = !open
    btnImportToggle.textContent = open ? "收起导入" : "导入本地文件"
    if (open) importPaths.focus()
  }

  function bindEvents() {
    grid.addEventListener("click", event => {
      const card = event.target.closest(".card")
      if (!card) return
      const id = card.dataset.id
      const w = state.library.find(x => x.id === id)
      const actionBtn = event.target.closest("[data-action]")
      if (actionBtn) {
        event.stopPropagation()
        if (!w) return
        if (actionBtn.dataset.action === "hide") void toggleHidden(w)
        else if (actionBtn.dataset.action === "delete") {
          if (state.pendingDelete === w.id) {
            if (state.pendingDeleteTimer) clearTimeout(state.pendingDeleteTimer)
            state.pendingDelete = null
            void (async () => {
              try {
                const d = await api("/__panel/remove", { id: w.id })
                applyLibrary(d)
                toast(`已删除自定义壁纸「${w.title || w.id}」`)
              } catch (err) { toast(err.message, true) }
            })()
          } else {
            state.pendingDelete = w.id
            renderGrid()
            if (state.pendingDeleteTimer) clearTimeout(state.pendingDeleteTimer)
            state.pendingDeleteTimer = setTimeout(() => {
              state.pendingDelete = null
              renderGrid()
            }, 3200)
          }
        }
        return
      }
      if (!w) return
      if (w.unsupported) { toast(w.unsupported || "该壁纸不可用", true); return }
      void playWallpaper(id)
    })

    // preview images that 404 fall back to the gradient + type label
    grid.addEventListener("error", event => {
      const img = event.target
      if (img && img.tagName === "IMG") img.remove()
    }, true)

    filtersEl.addEventListener("click", event => {
      const chip = event.target.closest("[data-filter]")
      if (!chip) return
      state.filter = chip.dataset.filter
      renderFilters()
      renderGrid()
    })

    searchEl.addEventListener("input", () => {
      state.query = searchEl.value
      renderGrid()
    })

    btnEnabled.addEventListener("click", () => {
      const enabled = !(state.host && state.host.enabled !== false)
      postHost({ enabled }).then(() => toast(enabled ? "壁纸效果已开启" : "壁纸效果已关闭，ChatGPT 恢复原生界面")).catch(() => {})
    })

    btnRescan.addEventListener("click", () => void rescan(false))
    btnSettings.addEventListener("click", () => setSettingsOpen(!state.settingsOpen))
    $("#btn-settings-close").addEventListener("click", () => setSettingsOpen(false))
    btnImportToggle.addEventListener("click", () => setImportOpen(!state.importOpen))
    $("#btn-import-cancel").addEventListener("click", () => setImportOpen(false))
    $("#btn-import-run").addEventListener("click", () => void runImport())

    for (const el of $$("[data-host-range]")) {
      const name = el.dataset.hostRange
      el.addEventListener("input", () => {
        const value = Number(el.value)
        state.host = { ...(state.host || {}), [name]: value }
        const out = $(`[data-host-out="${name}"]`)
        if (out) out.textContent = (RANGE_FMT[name] || String)(value)
        applyHostVisual()
        updateNow()
        queueHostPatch({ [name]: value })
      })
    }
    for (const el of $$("[data-host-toggle]")) {
      const name = el.dataset.hostToggle
      el.addEventListener("change", () => {
        const value = name === "enabled" ? el.checked : el.checked
        postHost({ [name]: value }).then(() => {
          if (name === "enabled") toast(value ? "壁纸效果已开启" : "壁纸效果已关闭")
        }).catch(() => {})
      })
    }

    carouselEnabled.addEventListener("change", () => void saveCarousel())
    carouselInterval.addEventListener("change", () => void saveCarousel())
    carouselShuffle.addEventListener("change", () => void saveCarousel())
    showHiddenEl.addEventListener("change", () => {
      state.showHidden = showHiddenEl.checked
      renderGrid()
    })
    btnSavePaths.addEventListener("click", () => void savePaths())

    document.addEventListener("keydown", event => {
      if (event.key === "Escape") {
        if (state.importOpen) setImportOpen(false)
        else if (state.settingsOpen) setSettingsOpen(false)
        else if (searchEl.value) { searchEl.value = ""; state.query = ""; renderGrid() }
      } else if (event.key === "/" && document.activeElement !== searchEl && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) {
        event.preventDefault()
        searchEl.focus()
      }
    })
  }

  async function pollState() {
    try {
      const st = await api("/__wpbg/state?profile=chatgpt")
      if (st && st.ok) {
        if (!state.connected) { state.connected = true; syncHint.textContent = "主区为实时壁纸预览 · 更改会同步到 ChatGPT 窗口（约 1.5 秒）" }
        state.current = st.wallpaper || null
        if (st.host && Date.now() > state.hostHoldUntil) {
          state.host = st.host
          syncHostControls()
          applyHostVisual()
          updateEnabledUI()
        }
        updateNow()
        const activeId = state.current && state.current.id
        if (activeId !== state.lastActiveId) {
          state.lastActiveId = activeId
          renderGrid()
        }
      }
    } catch {
      if (state.connected) { state.connected = false; syncHint.textContent = "与本地宿主的连接中断，正在重试…" }
    }
    setTimeout(pollState, 1500)
  }

  async function init() {
    bindEvents()
    renderFilters()
    try {
      const d = await api("/__panel/library")
      applyLibrary(d)
    } catch (err) {
      toast(`加载壁纸库失败：${err.message}`, true)
    }
    void pollState()
  }

  void init()
})()
