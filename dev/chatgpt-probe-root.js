(() => {
  const root = document.getElementById('root')
  const info = el => {
    const cs = getComputedStyle(el)
    const r = el.getBoundingClientRect()
    return {
      tag: el.tagName.toLowerCase(),
      id: el.id || undefined,
      cls: String(el.className || '').slice(0, 140),
      rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)],
      bg: cs.backgroundColor,
      img: cs.backgroundImage.slice(0, 100),
      op: cs.opacity,
      vis: cs.visibility,
      pos: cs.position,
      z: cs.zIndex,
      bf: cs.backdropFilter,
      filter: cs.filter,
      blend: cs.mixBlendMode,
      clip: cs.clipPath,
      mask: cs.webkitMaskImage ? cs.webkitMaskImage.slice(0, 60) : '',
      shadow: cs.boxShadow.slice(0, 80),
      radius: cs.borderRadius,
      overflow: cs.overflow,
    }
  }
  const rootKids = root ? Array.from(root.children).map(el => ({ ...info(el), n: el.children.length })) : []
  const at = document.elementsFromPoint(600, 400).map(info).slice(0, 14)
  const stack = []
  let e = document.elementFromPoint(600, 400)
  while (e) { stack.push(info(e)); e = e.parentElement }
  const specials = Array.from(document.querySelectorAll('iframe, webview, canvas')).map(el => {
    const r = el.getBoundingClientRect()
    return {
      tag: el.tagName.toLowerCase(),
      id: el.id || undefined,
      cls: String(el.className || '').slice(0, 80),
      parent: el.parentElement ? el.parentElement.tagName.toLowerCase() + '.' + String(el.parentElement.className || '').slice(0, 80) : null,
      rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)],
      op: getComputedStyle(el).opacity,
      vis: getComputedStyle(el).visibility,
      src: el.getAttribute('src') || undefined,
    }
  })
  return { rootKids, at, stack, specials }
})()
