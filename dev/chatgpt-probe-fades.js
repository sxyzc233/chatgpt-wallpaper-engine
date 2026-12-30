(() => {
  const describe = el => {
    const cs = getComputedStyle(el)
    const r = el.getBoundingClientRect()
    return {
      tag: el.tagName.toLowerCase(),
      cls: String(el.className || '').slice(0, 170),
      rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)],
      bg: cs.backgroundColor,
      img: cs.backgroundImage === 'none' ? undefined : cs.backgroundImage.slice(0, 100),
      mask: cs.webkitMaskImage && cs.webkitMaskImage !== 'none' ? cs.webkitMaskImage.slice(0, 100) : undefined,
      radius: cs.borderRadius,
      pe: cs.pointerEvents,
      pos: cs.position,
      z: cs.zIndex,
    }
  }
  const pts = [[600, 75], [600, 1030], [600, 1002], [900, 1050], [1500, 1060]]
  const stacks = pts.map(([x, y]) => ({ p: [x, y], els: document.elementsFromPoint(x, y).slice(0, 8).map(describe) }))
  const fades = []
  for (const el of document.querySelectorAll('body *')) {
    const cls = String(el.className || '')
    const cs = getComputedStyle(el)
    const hasFade = /fade/i.test(cls) || /fade/i.test(cs.backgroundImage || '')
    if (!hasFade) continue
    const r = el.getBoundingClientRect()
    if (r.width < 50 || r.height < 2) continue
    fades.push(describe(el))
  }
  const pills = []
  for (const el of document.querySelectorAll('[class*="composer-layout-surface-background"], [class*="rounded-full"]')) {
    const cs = getComputedStyle(el)
    const r = el.getBoundingClientRect()
    if (r.width < 10 || r.height < 10) continue
    if (!(/oklab|rgb/.test(cs.backgroundColor) && cs.backgroundColor !== 'rgba(0, 0, 0, 0)')) continue
    if (r.top < 900) continue
    pills.push(describe(el))
  }
  return { stacks, fades: fades.slice(0, 20), pills: pills.slice(0, 20) }
})()
