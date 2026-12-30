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
        if (/CodeBlock-|CodeViewport-|InlineCode-|data-code-block|data-markdown-copy|MarkdownRoot|UnwrappedCodeBlock|TableContainer|Table-|Blockquote/i.test(sel)) {
          const st = rule.style?.cssText || ''
          if (/background|border|box-shadow|color/.test(st) && hits.length < 90) hits.push({ sel: sel.slice(0, 200), style: st.slice(0, 260) })
        }
      }
    }
    walk(rules)
  }
  return hits
})()
