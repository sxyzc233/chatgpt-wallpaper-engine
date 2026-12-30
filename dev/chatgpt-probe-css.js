(() => {
  const hits = []
  for (const sheet of document.styleSheets) {
    let rules
    try { rules = sheet.cssRules } catch { continue }
    const walk = list => {
      for (const rule of list) {
        if (rule.cssRules) walk(rule.cssRules)
        const sel = rule.selectorText || ''
        if (!sel) continue
        if (/(markdown|prose|message).*(code|pre)|(code|pre).*(markdown|prose)|code-block|inline-code|codeblock/i.test(sel)) {
          if (hits.length < 80) hits.push({ sel: sel.slice(0, 220), style: (rule.style?.cssText || '').slice(0, 260) })
        }
      }
    }
    walk(rules)
  }
  const inline = Array.from(document.querySelectorAll('code, pre, [class*=code], [class*=Code]')).slice(0, 30).map(el => ({
    tag: el.tagName.toLowerCase(),
    cls: String(el.className || '').slice(0, 110),
    bg: getComputedStyle(el).backgroundColor,
    text: (el.textContent || '').slice(0, 30),
    parent: el.parentElement ? el.parentElement.tagName.toLowerCase() + '.' + String(el.parentElement.className || '').slice(0, 90) : null,
  }))
  return { hits, inline }
})()
