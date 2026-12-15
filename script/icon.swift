import AppKit

// Native vector icon, rasterized separately for each macOS icon size.
let dest = URL(fileURLWithPath: CommandLine.arguments[1])
let colors = [
  NSColor(srgbRed: 0.37, green: 0.35, blue: 0.92, alpha: 1),
  NSColor(srgbRed: 0.22, green: 0.19, blue: 0.73, alpha: 1),
]
for size in [16, 32, 128, 256, 512] {
  for scale in [1, 2] {
    let pixels = size * scale
    let bitmap = NSBitmapImageRep(
      bitmapDataPlanes: nil, pixelsWide: pixels, pixelsHigh: pixels, bitsPerSample: 8,
      samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
      bytesPerRow: 0, bitsPerPixel: 0)!
    let context = NSGraphicsContext(bitmapImageRep: bitmap)!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = context
    let factor = CGFloat(pixels) / 1024
    context.cgContext.scaleBy(x: factor, y: factor)
    let background = NSBezierPath(
      roundedRect: NSRect(x: 101, y: 101, width: 822, height: 822), xRadius: 186, yRadius: 186)
    NSGraphicsContext.saveGraphicsState()
    let shade = NSShadow()
    shade.shadowOffset = NSSize(width: 0, height: -13)
    shade.shadowBlurRadius = 25
    shade.shadowColor = NSColor.black.withAlphaComponent(0.22)
    shade.set()
    colors[1].setFill()
    background.fill()
    NSGraphicsContext.restoreGraphicsState()
    NSGradient(colors: colors)!.draw(in: background, angle: -85)
    NSColor.white.withAlphaComponent(0.27).setStroke()
    background.lineWidth = 4
    background.stroke()
    for sign in [-1, 1] {
      func pt(_ dx: Int, _ y: Int) -> NSPoint { NSPoint(x: 512 + sign * dx, y: y) }
      let leaf = NSBezierPath()
      leaf.move(to: pt(18, 305))
      leaf.curve(to: pt(266, 347), controlPoint1: pt(72, 348), controlPoint2: pt(157, 367))
      leaf.curve(to: pt(293, 371), controlPoint1: pt(286, 343), controlPoint2: pt(293, 354))
      leaf.line(to: pt(293, 683))
      leaf.curve(to: pt(272, 714), controlPoint1: pt(293, 702), controlPoint2: pt(289, 710))
      leaf.curve(to: pt(18, 673), controlPoint1: pt(188, 741), controlPoint2: pt(88, 726))
      leaf.close()
      NSColor.white.setFill()
      leaf.fill()
      if sign == 1 && size >= 32 {
        let mark = NSBezierPath()
        mark.move(to: pt(159, 729))
        mark.line(to: pt(159, 578))
        mark.line(to: pt(190, 602))
        mark.line(to: pt(221, 578))
        mark.line(to: pt(221, 725))
        mark.close()
        NSColor(srgbRed: 0.99, green: 0.71, blue: 0.28, alpha: 1).setFill()
        mark.fill()
      }
    }
    NSGraphicsContext.restoreGraphicsState()
    let name = "icon_\(size)x\(size)" + (scale == 2 ? "@2x" : "") + ".png"
    try bitmap.representation(using: .png, properties: [:])!.write(
      to: dest.appendingPathComponent(name))
  }
}
