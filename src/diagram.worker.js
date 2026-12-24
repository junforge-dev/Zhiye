// Vite packages this after Mermaid's self-contained browser build. Only this
// dedicated worker interprets diagram syntax. No DOM, network or reader APIs.
self.onmessage = async ({ data: { source, dark } }) => {
  try {
    self.mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'stricter',
      deterministic: true,
      theme: dark ? 'dark' : 'default',
      // Mermaid reserves a long label in every flowchart node by default.
      // Let short labels size their own boxes before fitting the diagram.
      flowchart: {
        minNodeWidth: 32,
        rankSpacing: 30,
        nodeSpacing: 36,
        // A tall flow has room for longer labels on a single line.
        wrappingWidth: /^[ \t]*(?:flowchart|graph)[ \t]+(?:TD|TB|BT)\b/im.test(source) ? 280 : 120,
      },
      ...(/^[ \t]*(?:flowchart|graph)\b/im.test(source) && {
        themeVariables: { fontSize: '16px' },
      }),
      output: { cssVariables: false, dataAst: false },
    })
    const { svg, width, height } = await self.mermaid.render('diagram', source)
    if (!(width > 0 && height > 0 && width <= 32000 && height <= 32000) || svg.length > 4000000)
      throw new Error('size')
    // Give the image an intrinsic size for WebKit, including in the zoom viewer.
    const result = svg.replace(
      /^(<svg [^>]*?)width="100%"/,
      `$1width="${width}" height="${height}"`,
    )
    self.postMessage({
      width,
      height,
      url: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(result),
    })
  } catch (e) {
    self.postMessage({
      error: e.code === 'LIMIT' || e.message === 'size' ? '图表过大' : '无法解析图表',
    })
  }
}
