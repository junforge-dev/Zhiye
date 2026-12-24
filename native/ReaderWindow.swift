import AppKit
import WebKit

// Resolve underlay colors in the reader's appearance. On some macOS versions
// WebKit snapshots a dynamic color using the desktop's light/dark setting.
final class ReaderWebView: WKWebView {
  func syncUnderlay() {
    guard let window else { return }
    effectiveAppearance.performAsCurrentDrawingAppearance {
      underPageBackgroundColor = window.backgroundColor.usingColorSpace(.sRGB)
    }
  }

  override func viewDidChangeEffectiveAppearance() {
    super.viewDidChangeEffectiveAppearance()
    syncUnderlay()
  }
}

// Keep the real macOS window buttons over one full-width reading surface.
// Only non-interactive rectangles reported by the main page can move the window.
final class ReaderWindow: NSWindow {
  var dragZones: [CGRect] = []
  var htmlStart: CGFloat = 0
  var htmlWheel: ((Bool) -> Void)?
  private var lastDirection: Bool?
  var trackHTML = false { didSet { if !trackHTML { lastDirection = nil } } }

  // The empty unified toolbar aligns the traffic lights with the reading
  // header in a normal window. AppKit otherwise detaches this empty row
  // when the system title bar is revealed in full screen.
  private let windowedToolbar = NSToolbar(identifier: "PaperWindowBar")

  func setUpTitlebar() {
    titleVisibility = .hidden
    titlebarAppearsTransparent = true
    titlebarSeparatorStyle = .none
    toolbarStyle = .unified
    windowedToolbar.allowsUserCustomization = false
    toolbar = windowedToolbar
    tabbingMode = .disallowed
  }

  func setFullScreenChrome(_ full: Bool) {
    if full {
      hideControls(false)
      toolbar = nil
    } else if toolbar == nil {
      toolbar = windowedToolbar
      contentView?.superview?.layoutSubtreeIfNeeded()
    }
  }

  // Match .app, .app.cream and .app.dark even while the web view is
  // resizing or the system is compositing a separate full-screen title bar.
  func applyTheme(_ theme: String?) {
    switch theme {
    case "dark": appearance = NSAppearance(named: .darkAqua)
    case "system": appearance = nil
    default: appearance = NSAppearance(named: .aqua)
    }
    if theme == "cream" {
      backgroundColor = NSColor(srgbRed: 252 / 255, green: 248 / 255, blue: 239 / 255, alpha: 1)
    } else {
      backgroundColor = NSColor(name: nil) { appearance in
        appearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
          ? NSColor(srgbRed: 28 / 255, green: 29 / 255, blue: 33 / 255, alpha: 1)
          : .white
      }
    }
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
