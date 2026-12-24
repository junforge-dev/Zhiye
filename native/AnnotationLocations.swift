import Foundation

/// Check a previous path before allowing a user to recover a local mark.
struct AnnotationLocations {
  let library: Library

  static func validPath(_ path: String) -> Bool {
    let ext = (path as NSString).pathExtension.lowercased()
    return path.utf8.count <= 4096 && Library.allowsPath(path, resource: false)
      && noteTypes.contains(ext) && !documentTypes.contains(ext)
  }

  // fileExists also returns false on access errors and dangling symlinks.
  // Never follow even an intermediate symlink when checking the old path.
  func missing(_ path: String, relativeTo destination: String) -> Bool {
    guard Self.validPath(path) else { return false }
    var url = library.root
    for name in path.components(separatedBy: "/") {
      url.appendPathComponent(name, isDirectory: false)
      var info = stat()
      guard lstat(url.path, &info) == 0 else { return errno == ENOENT }
      if info.st_mode & S_IFMT == S_IFLNK { return false }
    }
    // A case-only rename can leave both spellings accessible on APFS. Only
    // allow it when the actual spelling on disk is the current destination.
    guard path != destination, path.caseInsensitiveCompare(destination) == .orderedSame,
      let resolved = realpath(url.path, nil)
    else { return false }
    defer { free(resolved) }
    return FolderEventRoot(library.root).relativePath(String(cString: resolved)) == destination
  }
}
