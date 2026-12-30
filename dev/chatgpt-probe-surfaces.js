(() => {
  const vw = innerWidth, vh = innerHeight, vp = vw * vh
  const alpha = c => {
    const s = String(c || '').trim()
    if (!s || s === 'transparent') return 0
    const m = /^rgba?\(([^)]+)\)/.exec(s)
    if (m) { const p = m[1].split(/[,/\s]+/).filter(Boolean); return p.length >= 4 ? Number(p[3]) : 1 }
    const sl = /\/([^)]+)\)/.exec(s)
    if (sl) { const a = sl[1].trim(); if (a.endsWith('%')) return Number(a.slice(0, -1)) / 100; const n = Number(a); if (Number.isFinite(n)) return n }
    return 1
  }
  const out = []
  for (const el of document.querySelectorAll('body *')) {
    if (el.closest('#chatgpt-wp-bg')) continue
    const r = el.getBoundingClientRect()
    if (r.width <= 0 || r.height <= 0) continue
    const area = r.width * r.height
    if (area < vp * 0.0008) continue
    const cs = getComputedStyle(el)
    const a = alpha(cs.backgroundColor)
    const hasImg = cs.backgroundImage && cs.backgroundImage !== 'none'
    const hasBf = cs.backdropFilter && cs.backdropFilter !== 'none'
    if (a < 0.04 && !hasImg && !hasBf) continue
    const cls = typeof el.className === 'string' ? el.className : el.getAttribute('class') || ''
    out.push({
      tag: el.tagName.toLowerCase(),
      cls: cls.slice(0, 150),
      rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)],
      bg: cs.backgroundColor,
      img: hasImg ? cs.backgroundImage.slice(0, 90) : undefined,
      bf: hasBf ? cs.backdropFilter : undefined,
      radius: cs.borderRadius !== '0px' ? cs.borderRadius : undefined,
      shadow: cs.boxShadow !== 'none' ? cs.boxShadow.slice(0, 80) : undefined,
      op: cs.opacity !== '1' ? cs.opacity : undefined,
    })
  }
  out.sort((x, y) => (y.rect[2] * y.rect[3]) - (x.rect[2] * x.rect[3]))
  return out.slice(0, 90)
})()
