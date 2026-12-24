import CoreServices
import Foundation

let noteTypes: Set<String> = ["md", "markdown", "mdown", "mkd", "html", "htm"]
let documentTypes: Set<String> = ["html", "htm"]
private let imageTypes: Set<String> = [
  "png", "apng", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "avif", "ico", "tiff", "tif", "heic",
  "heif",
]
let defaultFilters = ["asset", "assets", "*.assets", "*.asset", "node_modules"]
let fm = FileManager.default

enum ReaderError: LocalizedError {
  case message(String)
  var errorDescription: String? {
    if case .message(let text) = self { return text }
    return nil
  }
}

struct Library {
  let root: URL
  var filters: [String]
  let id: String

  init(_ url: URL, filters: [String]) {
    root = url.standardizedFileURL.resolvingSymlinksInPath()
    self.filters = filters
    id = UUID().uuidString.lowercased()
  }

  // Filtering only affects discovery. Image links under e.g. *.assets still resolve.
  func list(onUnreadable: (String) -> Void = { _ in }) throws -> [String] {
    let keys: Set<URLResourceKey> = [
      .isDirectoryKey, .isRegularFileKey, .isSymbolicLinkKey, .isPackageKey,
    ]
    let patterns = filters.map { filter in
      let regex = filter.components(separatedBy: "*").map {
        NSRegularExpression.escapedPattern(for: $0)
      }.joined(separator: ".*")
      return try? NSRegularExpression(pattern: "^" + regex + "$", options: [.caseInsensitive])
    }.compactMap { $0 }
    var paths: [String] = []
    func scan(_ dir: URL, _ prefix: String) throws {
      let items = try fm.contentsOfDirectory(
        at: dir, includingPropertiesForKeys: Array(keys), options: [.skipsHiddenFiles])
      for item in items {
        let name = item.lastPathComponent
        guard let meta = try? item.resourceValues(forKeys: keys) else {
          onUnreadable(prefix + name)
          continue
        }
        if meta.isSymbolicLink == true { continue }
        if meta.isDirectory == true && meta.isPackage != true {
          if patterns.contains(where: {
            $0.firstMatch(in: name, range: NSRange(name.startIndex..., in: name)) != nil
          }) {
            continue
          }
          do {
            try scan(item, prefix + name + "/")
          } catch {
            onUnreadable(prefix + name)
          }
        } else if meta.isRegularFile == true && noteTypes.contains(item.pathExtension.lowercased())
        {
          paths.append(prefix + name)
        }
      }
    }
    try scan(root, "")
    return paths
  }

  // The normal note and resource handlers never serve hidden HTML. Only the
  // isolated demo loader and change watcher opt in for .asset(s) directories.
  static func allowsPath(_ path: String, resource: Bool, htmlAttachment: Bool = false) -> Bool {
    let parts = path.components(separatedBy: "/")
    guard !path.contains("\0"), let file = parts.last, !file.isEmpty, !file.hasPrefix(".")
    else { return false }
    let ext = (file as NSString).pathExtension.lowercased()
    if htmlAttachment && !documentTypes.contains(ext) { return false }
    let attachment = htmlAttachment || (resource && imageTypes.contains(ext))
    return parts.dropLast().allSatisfy { name in
      if name.hasPrefix(".") {
        return attachment && [".assets", ".asset"].contains(name.lowercased())
      }
      return !name.isEmpty
    }
  }

  func resolve(_ path: String, notesOnly: Bool = true, htmlAttachment: Bool = false) throws -> URL {
    guard Self.allowsPath(path, resource: !notesOnly, htmlAttachment: htmlAttachment) else {
      throw ReaderError.message("文件路径不在笔记目录内")
    }
    let url = root.appendingPathComponent(path).standardizedFileURL
    let actual = url.resolvingSymlinksInPath()
    guard actual.path == url.path, actual.pathComponents.starts(with: root.pathComponents),
      !notesOnly || noteTypes.contains(url.pathExtension.lowercased()),
      (try? actual.resourceValues(forKeys: [.isRegularFileKey]))?.isRegularFile == true
    else {
      throw ReaderError.message("找不到文件，或文件不在所选目录内")
    }
    return actual
  }

  func read(_ path: String, htmlAttachment: Bool = false) throws -> String {
    let url = try resolve(path, htmlAttachment: htmlAttachment)
    let cap = documentTypes.contains(url.pathExtension.lowercased()) ? 64 : 16
    guard (try url.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0) <= cap * 1024 * 1024
    else {
      throw ReaderError.message("这篇笔记超过 \(cap) MB，请用外部应用打开")
    }
    let data = try Data(contentsOf: url)
    // Preserve a UTF-8 BOM so the reader can compare the exact snapshot
    // before saving a selection in its private database.
    if let text = String(data: data, encoding: .utf8) {
      if data.starts(with: [0xef, 0xbb, 0xbf]) { return String(decoding: data, as: UTF8.self) }
      return text
    }
    if data.starts(with: [0xff, 0xfe]) || data.starts(with: [0xfe, 0xff]),
      let text = String(data: data, encoding: .utf16)
    {
      return text
    }
    let gb = String.Encoding(
      rawValue: CFStringConvertEncodingToNSStringEncoding(
        CFStringEncoding(CFStringEncodings.GB_18030_2000.rawValue)))
    if let text = String(data: data, encoding: gb) { return text }
    throw ReaderError.message("无法识别文字编码，请尝试用 UTF-8 保存")
  }
}

// Keep references only for the open note. A file reference follows an
// ordinary rename. Its parent also follows a folder move if an editor
// replaces the file atomically. Never open a URL returned by a reference
// directly: it must be present in this scan of the selected library.
struct OpenNoteLocation {
  let path: String
  private let file: CFURL?
  private let folder: CFURL?

  init(path: String, url: URL) {
    self.path = path
    file = CFURLCreateFileReferenceURL(nil, url as CFURL, nil)?.takeRetainedValue()
    folder = CFURLCreateFileReferenceURL(
      nil, url.deletingLastPathComponent() as CFURL, nil)?.takeRetainedValue()
  }

  func destination(in library: Library, files: [String]) -> String? {
    guard !files.contains(path) else { return nil }
    func resolved(_ ref: CFURL?) -> URL? {
      guard let ref else { return nil }
      return CFURLCreateFilePathURL(nil, ref, nil)?.takeRetainedValue() as URL?
    }
    let root = FolderEventRoot(library.root)
    for url in [resolved(file), resolved(folder)?.appendingPathComponent((path as NSString).lastPathComponent)] {
      guard let url, let relative = root.relativePath(url.path),
        let visible = files.first(where: { $0 == relative }) else { continue }
      return visible
    }
    return nil
  }
}

// Start and dispose streams on their own serial queue. A slow volume or a file
// access prompt must not hold up window creation, navigation or the initial scan.
final class FolderMonitor {
  private let queue = DispatchQueue(label: "local.zhiye.folder-events", qos: .utility)
  private var watcher: FolderWatcher?

  func watch(_ url: URL, changed: @escaping ([String], Bool) -> Void) {
    queue.async { [self] in
      watcher = FolderWatcher(url: url, queue: queue) { paths, refresh in
        DispatchQueue.main.async { changed(paths, refresh) }
      }
    }
  }
}

// Foundation may shorten an existing root to /var or /tmp while FSEvents
// reports /private/var or /private/tmp. Resolve only the root, once per watch.
// The changed item may already have been deleted when its notification arrives.
struct FolderEventRoot {
  private let prefixes: [String]

  init(_ url: URL) {
    var paths = [url.path]
    if let physical = realpath(url.path, nil) {
      defer { free(physical) }
      let resolved = String(cString: physical)
      if resolved != url.path { paths.append(resolved) }
    }
    prefixes = paths.map { $0.hasSuffix("/") ? $0 : $0 + "/" }
  }

  func relativePath(_ absolute: String) -> String? {
    guard let prefix = prefixes.first(where: { absolute.hasPrefix($0) }) else { return nil }
    return String(absolute.dropFirst(prefix.count))
  }
}

private final class FolderWatcher {
  private let queue: DispatchQueue
  private var rootEvents: DispatchSourceFileSystemObject?
  private var stream: FSEventStreamRef?
  private var pending: DispatchWorkItem?
  private var paths = Set<String>()
  private var needIndex = false
  private let eventRoot: FolderEventRoot
  private var firstEvent: Date?
  let changed: ([String], Bool) -> Void
  init(url: URL, queue: DispatchQueue, changed: @escaping ([String], Bool) -> Void) {
    self.queue = queue
    self.changed = changed
    eventRoot = FolderEventRoot(url)
    var ctx = FSEventStreamContext(
      version: 0, info: Unmanaged.passUnretained(self).toOpaque(), retain: nil, release: nil,
      copyDescription: nil)
    let callback: FSEventStreamCallback = { _, info, count, eventPaths, flags, _ in
      guard let info else { return }
      let watcher = Unmanaged<FolderWatcher>.fromOpaque(info).takeUnretainedValue()
      let names = eventPaths.assumingMemoryBound(to: UnsafePointer<CChar>.self)
      for i in 0..<count {
        watcher.collect(String(cString: names[i]), Int(flags[i]))
      }
      watcher.debounce()
    }
    if let s = FSEventStreamCreate(
      nil, callback, &ctx, [url.path] as CFArray,
      FSEventStreamEventId(kFSEventStreamEventIdSinceNow), 0.18,
      FSEventStreamCreateFlags(
        kFSEventStreamCreateFlagFileEvents))
    {
      FSEventStreamSetDispatchQueue(s, queue)
      if FSEventStreamStart(s) {
        stream = s
      } else {
        FSEventStreamInvalidate(s)
        FSEventStreamRelease(s)
      }
    }
    // Watch the selected directory itself instead of opening every ancestor.
    let fd = open(url.path, O_EVTONLY | O_CLOEXEC)
    if fd >= 0 {
      let source = DispatchSource.makeFileSystemObjectSource(
        fileDescriptor: fd, eventMask: [.rename, .delete, .revoke], queue: queue)
      source.setEventHandler { [weak self] in
        self?.needIndex = true
        self?.debounce()
      }
      source.setCancelHandler { close(fd) }
      rootEvents = source
      source.resume()
    }
  }
  private func collect(_ fullName: String, _ flags: Int) {
    let unreliable = kFSEventStreamEventFlagMustScanSubDirs | kFSEventStreamEventFlagRootChanged
    guard flags & unreliable == 0, let path = eventRoot.relativePath(fullName) else {
      needIndex = true
      return
    }
    if path.hasPrefix(".") || path.contains("/.") {
      guard
        Library.allowsPath(path, resource: true)
          || Library.allowsPath(path, resource: false, htmlAttachment: true)
      else { return }
    }
    if flags & kFSEventStreamEventFlagItemIsDir != 0 {
      if flags
        & (kFSEventStreamEventFlagItemCreated | kFSEventStreamEventFlagItemRenamed
          | kFSEventStreamEventFlagItemRemoved) != 0
      {
        needIndex = true
      }
      return
    }
    let ext = (path as NSString).pathExtension.lowercased()
    guard
      noteTypes.contains(ext)
        || imageTypes.contains(ext) || ["js", "mjs", "css"].contains(ext)
    else { return }
    if paths.count < 1024 { paths.insert(path) } else { needIndex = true }
    // A modified note is read directly. Avoid re-indexing a large vault on every save.
    if noteTypes.contains(ext) && !path.hasPrefix(".") && !path.contains("/.")
      && flags & (kFSEventStreamEventFlagItemRemoved | kFSEventStreamEventFlagItemRenamed) != 0
    {
      needIndex = true
    }
  }
  private func debounce() {
    guard !paths.isEmpty || needIndex else { return }
    let now = Date()
    if firstEvent == nil { firstEvent = now }
    pending?.cancel()
    let next = DispatchWorkItem { [weak self] in
      guard let self else { return }
      self.changed(Array(self.paths), self.needIndex)
      self.paths.removeAll(keepingCapacity: true)
      self.needIndex = false
      self.firstEvent = nil
    }
    pending = next
    let delay = max(0, min(0.32, 1.8 - now.timeIntervalSince(firstEvent!)))
    queue.asyncAfter(deadline: .now() + delay, execute: next)
  }
  deinit {
    rootEvents?.cancel()
    pending?.cancel()
    if let s = stream {
      FSEventStreamStop(s)
      FSEventStreamInvalidate(s)
      FSEventStreamRelease(s)
    }
  }
}
