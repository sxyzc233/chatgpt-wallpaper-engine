(() => {
  const mono = []
  for (const el of document.querySelectorAll('#root *')) {
    if (el.children.length) continue
    const cs = getComputedStyle(el)
    if (/mono|consolas|menlo|courier/i.test(cs.fontFamily)) {
      mono.push({
        tag: el.tagName.toLowerCase(),
        cls: String(el.className || '').slice(0, 110),
        text: (el.textContent || '').slice(0, 40),
        bg: cs.backgroundColor,
        parent: el.parentElement ? el.parentElement.tagName.toLowerCase() + '.' + String(el.parentElement.className || '').slice(0, 80) : null,
      })
      if (mono.length > 25) break
    }
  }
  const fence = String.fromCharCode(96).repeat(3)
  return {
    mono,
    textHasFence: (document.body.innerText || '').includes(fence),
    markdownEls: Array.from(document.querySelectorAll('[class*=markdown], [class*=prose], [class*=code-block], [data-code], [data-markdown]')).slice(0, 15).map(e => e.tagName.toLowerCase() + '.' + String(e.className || '').slice(0, 100)),
    msgEls: Array.from(document.querySelectorAll('[data-message-author-role], [data-testid*=message], [class*=message]')).slice(0, 20).map(e => e.tagName.toLowerCase() + ' ' + (e.getAttribute('data-message-author-role') || '') + ' .' + String(e.className || '').slice(0, 100)),
  }
})()
