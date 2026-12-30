(() => {
  const pts = [[600, 1002], [600, 1030], [400, 800], [1500, 60], [700, 75]]
  const describe = el => {
    const cs = getComputedStyle(el)
    const r = el.getBoundingClientRect()
    const cls = typeof el.className === 'string' ? el.className : el.getAttribute('class') || ''
    return {
      tag: el.tagName.toLowerCase(),
      cls: cls.slice(0, 150),
      rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)],
      bg: cs.backgroundColor,
      img: cs.backgroundImage === 'none' ? undefined : cs.backgroundImage.slice(0, 110),
      pe: cs.pointerEvents,
      z: cs.zIndex,
      pos: cs.position,
      op: cs.opacity,
      bf: cs.backdropFilter === 'none' ? undefined : cs.backdropFilter,
    }
  }
  const res = pts.map(([X, Y]) => {
    const covering = []
    for (const el of document.querySelectorAll('html, body, #root, #root *')) {
      if (el.closest('#chatgpt-wp-bg')) continue
      const r = el.getBoundingClientRect()
      if (r.width <= 0 || r.height <= 0) continue
      if (!(r.left <= X && r.right >= X && r.top <= Y && r.bottom >= Y)) continue
      const cs = getComputedStyle(el)
      const bgOk = cs.backgroundColor && cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent'
      const imgOk = cs.backgroundImage && cs.backgroundImage !== 'none'
      const bfOk = cs.backdropFilter && cs.backdropFilter !== 'none'
      let pse = null
      for (const p of ['::before', '::after']) {
        const ps = getComputedStyle(el, p)
        const pbg = ps.backgroundColor
        const pimg = ps.backgroundImage
        const pc = ps.content
        if ((pbg && pbg !== 'rgba(0, 0, 0, 0)' && pbg !== 'transparent') || (pimg && pimg !== 'none')) {
          pse = { pseudo: p, bg: pbg, img: pimg.slice(0, 100), w: ps.width, h: ps.height, op: ps.opacity }
        }
      }
      if (!bgOk && !imgOk && !bfOk && !pse) continue
      covering.push({ ...describe(el), pse })
    }
    return { p: [X, Y], covering: covering.slice(0, 30) }
  })
  return res
})()
