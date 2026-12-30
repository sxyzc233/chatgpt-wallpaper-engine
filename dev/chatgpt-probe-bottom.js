(() => {
  const out = []
  for (const el of document.querySelectorAll('#root *')) {
    if (el.closest('#chatgpt-wp-bg')) continue
    const r = el.getBoundingClientRect()
    if (r.width < 300 || r.height < 2) continue
    if (r.bottom < 960 || r.top > 1104) continue
    const cs = getComputedStyle(el)
    const cls = typeof el.className === 'string' ? el.className : el.getAttribute('class') || ''
    const pse = []
    for (const p of ['::before', '::after']) {
      const ps = getComputedStyle(el, p)
      if (ps.content && ps.content !== 'none' && ps.content !== 'normal') {
        pse.push({ p, bg: ps.backgroundColor, img: ps.backgroundImage === 'none' ? undefined : ps.backgroundImage.slice(0, 90), w: ps.width, h: ps.height, pos: ps.position, top: ps.top, bottom: ps.bottom, left: ps.left, right: ps.right, op: ps.opacity })
      }
    }
    const special = []
    if (cs.backgroundColor !== 'rgba(0, 0, 0, 0)') special.push('bg=' + cs.backgroundColor)
    if (cs.backgroundImage !== 'none') special.push('img=' + cs.backgroundImage.slice(0, 60))
    if (cs.backdropFilter !== 'none') special.push('bf=' + cs.backdropFilter)
    if (cs.boxShadow !== 'none') special.push('shadow=' + cs.boxShadow.slice(0, 60))
    if (cs.maskImage && cs.maskImage !== 'none') special.push('mask=' + cs.maskImage.slice(0, 50))
    if (cs.webkitMaskImage && cs.webkitMaskImage !== 'none') special.push('wmask=' + cs.webkitMaskImage.slice(0, 50))
    if (cs.filter !== 'none') special.push('filter=' + cs.filter)
    if (cs.opacity !== '1') special.push('op=' + cs.opacity)
    if (cs.backgroundClip && cs.backgroundClip !== 'border-box') special.push('clip=' + cs.backgroundClip)
    if (!special.length && !pse.length) continue
    out.push({
      tag: el.tagName.toLowerCase(),
      cls: cls.slice(0, 130),
      rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)],
      special,
      pse,
    })
  }
  return out.slice(0, 60)
})()
