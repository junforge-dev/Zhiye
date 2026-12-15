import AppKit

// Keep the real macOS window buttons over one full-width reading surface.
// Only non-interactive rectangles reported by the main page can move the window.
final class ReaderWindow: NSWindow {
  var dragZones: [CGRect] = []
  var htmlStart: CGFloat = 0
  var htmlWheel: ((Bool) -> Void)?
  private var lastDirection: Bool?
  var trackHTML = false { didSet { if !trackHTML { lastDirection = nil } } }

  func setUpTitlebar() {
    titleVisibility = .hidden
    titlebarAppearsTransparent = true
    titlebarSeparatorStyle = .none
    toolbarStyle = .unified
    let controls = NSToolbar(identifier: "PaperWindowBar")
    controls.allowsUserCustomization = false
    toolbar = controls
    tabbingMode = .disallowed
  }

  private var buttonsHidden = false
  func hideControls(_ hidden: Bool) {
    guard buttonsHidden != hidden else { return }
    buttonsHidden = hidden
    for id in [NSWindow.ButtonType.closeButton, .miniaturizeButton, .zoomButton] {
      standardWindowButton(id)?.isHidden = hidden
    }
  }

  var chrome: [String: Int] {
    let full = styleMask.contains(.fullScreen)
    guard !full, let zoom = standardWindowButton(.zoomButton) else {
      return ["leading": 0, "height": 52]
    }
    let rect = zoom.convert(zoom.bounds, to: nil)
    return [
      "leading": max(86, min(118, Int(ceil(rect.maxX)) + 16)),
      "height": max(46, min(60, Int((frame.height - rect.midY) * 2))),
    ]
  }

  override func sendEvent(_ event: NSEvent) {
    if event.type == .leftMouseDown, attachedSheet == nil,
      let content = contentView
    {
      let p = CGPoint(x: event.locationInWindow.x, y: frame.height - event.locationInWindow.y)
      if p.y > 4, p.x > 4, p.x < frame.width - 4, dragZones.contains(where: { $0.contains(p) }),
        let target = content.superview?.hitTest(event.locationInWindow),
        target === content || target.isDescendant(of: content)
      {
        if event.clickCount == 2 { performZoom(nil) } else { performDrag(with: event) }
        return
      }
    }
    // Sandboxed HTML cannot talk to the parent or access its bridge. Observe only
    // the wheel direction and only over the reading pane when auto-hide is on.
    if event.type == .scrollWheel, trackHTML, abs(event.scrollingDeltaY) > 0.5,
      event.locationInWindow.x > htmlStart,
      frame.height - event.locationInWindow.y > 12
    {
      let down = event.scrollingDeltaY < 0
      if down != lastDirection || event.phase == .began || event.phase.isEmpty {
        lastDirection = down
        htmlWheel?(down)
      }
    }
    super.sendEvent(event)
  }
}
