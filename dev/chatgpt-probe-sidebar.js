(() => {
  const aside = document.querySelector('aside.app-shell-left-panel') || document.querySelector('aside')
  if (!aside) return { error: 'no aside' }
  const rows = Array.from(aside.querySelectorAll('a, button, [role="button"], [role="link"], [role="treeitem"]'))
  const pick = el => {
    const cs = getComputedStyle(el)
    const r = el.getBoundingClientRect()
    const attrs = {}
    for (const a of el.attributes) {
      if (/^(data-|aria-|class$|role$|href$)/.test(a.name)) attrs[a.name] = a.value.slice(0, 160)
    }
    return {
      tag: el.tagName.toLowerCase(),
      attrs,
      rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)],
      bg: cs.backgroundColor,
      img: cs.backgroundImage === 'none' ? undefined : cs.backgroundImage.slice(0, 80),
      shadow: cs.boxShadow === 'none' ? undefined : cs.boxShadow.slice(0, 80),
      bf: cs.backdropFilter,
    }
  }
  const selected = []
  for (const el of aside.querySelectorAll('*')) {
    const attrs = {}
    for (const a of el.attributes) {
      if (/^(data-state|data-active|aria-current|aria-selected|aria-expanded)/.test(a.name)) attrs[a.name] = a.value
    }
    if (Object.keys(attrs).length) {
      const cs = getComputedStyle(el)
      selected.push({ tag: el.tagName.toLowerCase(), cls: String(el.className || '').slice(0, 140), attrs, bg: cs.backgroundColor })
    }
  }
  const navHtmlSample = Array.from(aside.querySelectorAll('a, [role="link"]')).slice(0, 6).map(el => el.outerHTML.slice(0, 500))
  return { rows: rows.slice(0, 40).map(pick), selected: selected.slice(0, 30), navHtmlSample }
})()
