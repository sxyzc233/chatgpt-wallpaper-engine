(() => {
  const vw = innerWidth, vh = innerHeight;
  const parse = c => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return { a: c === 'transparent' ? 0 : 1, c }; const p = m[1].split(',').map(s => parseFloat(s)); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1, c }; };
  const path = el => {
    const parts = [];
    for (let n = el; n && n !== document.documentElement && parts.length < 5; n = n.parentElement) {
      let s = n.tagName.toLowerCase();
      if (n.id) s += '#' + n.id;
      const cls = (typeof n.className === 'string' ? n.className : '').split(/\s+/).filter(Boolean).slice(0, 6);
      if (cls.length) s += '.' + cls.join('.');
      const da = ['data-app-shell-frame','data-app-shell-page-surface','data-app-shell-page-sidebar','data-app-shell-sidebar-open','data-app-shell-application-menu-bar','data-codex-window-type','role','aria-label'].map(a => n.getAttribute(a) ? a + '=' + n.getAttribute(a) : '').filter(Boolean);
      if (da.length) s += '[' + da.join(',') + ']';
      parts.push(s);
    }
    return parts.join(' < ');
  };
  const out = [];
  for (const el of document.querySelectorAll('*')) {
    const r = el.getBoundingClientRect();
    const area = r.width * r.height;
    if (area < vw * vh * 0.012) continue;
    const cs = getComputedStyle(el);
    const bg = parse(cs.backgroundColor);
    const hasImg = cs.backgroundImage !== 'none';
    const hasBf = cs.backdropFilter && cs.backdropFilter !== 'none';
    if ((bg.a !== undefined && bg.a >= 0.04 && bg.a > 0) || hasImg || hasBf) {
      out.push({
        tag: el.tagName.toLowerCase(),
        path: path(el),
        rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
        areaPct: +(area * 100 / (vw * vh)).toFixed(1),
        bg: bg.c,
        bgImg: hasImg ? cs.backgroundImage.slice(0, 80) : undefined,
        bf: hasBf ? cs.backdropFilter : undefined,
        z: cs.zIndex,
        pos: cs.position,
        radius: cs.borderRadius,
        border: cs.borderTopWidth + '/' + cs.borderTopColor,
      });
    }
  }
  out.sort((a, b) => b.areaPct - a.areaPct);
  return JSON.stringify({ vw, vh, dpr: devicePixelRatio, title: document.title, url: location.href, attrs: Array.from(document.documentElement.attributes).map(a => a.name + '=' + a.value), count: out.length, items: out.slice(0, 80) }, null, 1);
})()
