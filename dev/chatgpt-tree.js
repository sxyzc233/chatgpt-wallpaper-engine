(() => {
  const info = el => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return { tag: el.tagName.toLowerCase(), rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)], cls: (typeof el.className === 'string' ? el.className : '').split(/\s+/).slice(0,10).join(' '), attrs: Array.from(el.attributes).filter(a => a.name !== 'class' && a.name !== 'style').map(a => a.name + '=' + (a.value || '').slice(0, 60)).join(' '), bg: cs.backgroundColor, bgImg: cs.backgroundImage === 'none' ? '' : cs.backgroundImage.slice(0,70), bf: cs.backdropFilter, radius: cs.borderRadius, display: cs.display } };
  const sel = 'aside, nav, [role="navigation"], [data-app-shell-sidebar], [data-app-shell-page-sidebar], [data-app-shell-frame], [data-app-shell-page-surface], [data-app-shell-sidebar-docked], [data-sidebar], [data-testid*="sidebar" i], [data-testid*="composer" i], [role="main"], main, header, [data-app-shell-header], [data-app-shell-application-menu-bar]';
  const seen = new Set();
  const out = [];
  for (const el of document.querySelectorAll(sel)) { if (seen.has(el)) continue; seen.add(el); out.push(info(el)); }
  // also descendants with data-* attrs touching shell
  for (const el of document.querySelectorAll('[data-app-shell] *, [data-sidebar] *')) {
    const attrs = Array.from(el.attributes).filter(a => /^data-(app-shell|sidebar|testid)/i.test(a.name));
    if (!attrs.length || seen.has(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width * r.height < innerWidth * innerHeight * 0.02) continue;
    seen.add(el); out.push(info(el));
  }
  return JSON.stringify({ count: out.length, items: out.slice(0, 70) }, null, 1);
})()
