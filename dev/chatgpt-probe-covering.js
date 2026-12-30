(() => {
  const X = 600, Y = 400
  const out = []
  const nodes = document.querySelectorAll('html, body, #root, #root *')
  for (const el of nodes) {
    if (el.id === 'chatgpt-wp-bg' || el.id === 'chatgpt-wp-scrim') continue
    const r = el.getBoundingClientRect()
    if (r.width <= 0 || r.height <= 0) continue
    if (!(r.left <= X && r.right >= X && r.top <= Y && r.bottom >= Y)) continue
    const cs = getComputedStyle(el)
    const cls = typeof el.className === 'string' ? el.className : el.getAttribute('class') || ''
    const entry = {
      tag: el.tagName.toLowerCase(),
      id: el.id || undefined,
      cls: cls.slice(0, 110),
      rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)],
      bg: cs.backgroundColor,
      img: cs.backgroundImage === 'none' ? undefined : cs.backgroundImage.slice(0, 80),
      op: cs.opacity,
      vis: cs.visibility,
      pe: cs.pointerEvents,
      z: cs.zIndex,
      pos: cs.position,
      bf: cs.backdropFilter === 'none' ? undefined : cs.backdropFilter,
      radius: cs.borderRadius,
      shadow: cs.boxShadow === 'none' ? undefined : cs.boxShadow.slice(0, 60),
      pse: [],
    }
    for (const pseudo of ['::before', '::after']) {
      const ps = getComputedStyle(el, pseudo)
      const pbg = ps.backgroundColor
      const pimg = ps.backgroundImage
      const content = ps.content
      if ((pbg && pbg !== 'rgba(0, 0, 0, 0)' && pbg !== 'transparent') || (pimg && pimg !== 'none') || (content && content !== 'none' && content !== 'normal')) {
        entry.pse.push({ pseudo, bg: pbg, img: pimg.slice(0, 80), content: String(content).slice(0, 30), w: ps.width, h: ps.height, pos: ps.position })
      }
    }
    out.push(entry)
  }
  return out
})()
