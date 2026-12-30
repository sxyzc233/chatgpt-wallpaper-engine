(() => {
  const vw = innerWidth, vh = innerHeight;
  const desc = el => (el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + '.' + (typeof el.className === 'string' ? el.className : '').split(/\s+/).filter(Boolean).slice(0, 8).join('.'));
  const bgOf = el => {
    const cs = getComputedStyle(el);
    let before = null, after = null;
    try { const b = getComputedStyle(el, '::before'); before = { bg: b.backgroundColor, img: b.backgroundImage.slice(0, 60) }; } catch {}
    try { const a = getComputedStyle(el, '::after'); after = { bg: a.backgroundColor, img: a.backgroundImage.slice(0, 60) }; } catch {}
    return { bg: cs.backgroundColor, img: cs.backgroundImage === 'none' ? undefined : cs.backgroundImage.slice(0, 90), bf: cs.backdropFilter, before: (before && (before.bg !== 'rgba(0, 0, 0, 0)' || before.img !== 'none')) ? before : undefined, after: (after && (after.bg !== 'rgba(0, 0, 0, 0)' || after.img !== 'none')) ? after : undefined };
  };
  const cover = (x, y) => {
    const out = [];
    for (const el of document.elementsFromPoint(x, y)) {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const b = bgOf(el);
      out.push({ el: desc(el), rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)], pos: cs.position, z: cs.zIndex, radius: cs.borderRadius, bg: b.bg, img: b.img, bf: b.bf, before: b.before, after: b.after, pe: cs.pointerEvents });
    }
    return out;
  };
  const large = [];
  for (const el of document.querySelectorAll('*')) {
    const r = el.getBoundingClientRect();
    const area = Math.max(0, Math.min(r.right, vw) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
    if (area < vw * vh * 0.012) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none') continue;
    const b = bgOf(el);
    const alpha = (() => { const m = /rgba?\(([^)]+)\)/.exec(b.bg); if (!m) return b.bg === 'transparent' ? 0 : 1; const p = m[1].split(/[,/\s]+/).filter(Boolean); return p.length >= 4 ? Number(p[3]) : 1; })();
    if (alpha >= 0.05 || b.img || b.bf !== 'none' || b.before || b.after) {
      large.push({ el: desc(el), rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)], areaPct: +(area * 100 / (vw * vh)).toFixed(1), pos: cs.position, z: cs.zIndex, radius: cs.borderRadius, bg: b.bg, img: b.img, bf: b.bf, before: b.before, after: b.after });
    }
  }
  large.sort((a, b) => b.areaPct - a.areaPct);
  const webviews = [...document.querySelectorAll('webview, iframe')].map(el => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return { tag: el.tagName.toLowerCase(), cls: (typeof el.className === 'string' ? el.className : '').slice(0, 140), src: el.getAttribute('src'), partition: el.getAttribute('partition'), rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)], bg: cs.backgroundColor, op: cs.opacity, vis: cs.visibility, z: cs.zIndex, pos: cs.position };
  });
  const main = document.querySelector('main');
  const mainKids = main ? [...main.children].map(el => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); const b = bgOf(el); return { el: desc(el), rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)], bg: b.bg, img: b.img, vis: cs.visibility, over: cs.overflow }; }) : [];
  return JSON.stringify({ title: document.title, href: location.href, theme: document.documentElement.getAttribute('data-theme'), wp: document.documentElement.getAttribute('data-chatgpt-wp'), coverTop: cover(700, 90), coverMid: cover(700, 400), large: large.slice(0, 25), webviews, mainKids, shad: [...document.querySelectorAll('*')].filter(e => e.shadowRoot).map(e => desc(e)).slice(0, 10) }, null, 1);
})()
