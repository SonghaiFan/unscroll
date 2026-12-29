import AppKit
import ScreenCaptureKit
import Vision

func stop(_ reason: String) -> Never {
  FileHandle.standardError.write(Data((reason + "\n").utf8))
  exit(1)
}
func readText(
  _ image: CGImage, top: CGFloat, height: CGFloat, left: CGFloat = 0, width: CGFloat? = nil
) throws -> [String] {
  let rect = CGRect(x: left, y: top, width: width ?? CGFloat(image.width), height: height)
  guard let strip = image.cropping(to: rect) else { return [] }
  let request = VNRecognizeTextRequest()
  request.recognitionLanguages = ["zh-Hans", "en-US"]
  request.usesLanguageCorrection = false
  try VNImageRequestHandler(cgImage: strip).perform([request])
  return (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }
}
@MainActor func run() async throws {
  _ = NSApplication.shared
  guard CGPreflightScreenCaptureAccess() else { stop("Screen recording permission required") }
  let content = try await SCShareableContent.excludingDesktopWindows(
    true, onScreenWindowsOnly: true)
  let candidates = content.windows.filter {
    $0.owningApplication?.bundleIdentifier == "com.tencent.xinWeChat"
      && ["WeChat (Window)", "微信（窗口）", "视频号", "Channels"].contains($0.title ?? "")
      && $0.windowLayer == 0 && $0.frame.width >= 480 && $0.frame.height >= 540
  }
  guard candidates.count == 1, let window = candidates.first else {
    stop("Open exactly one detached WeChat Channels window")
  }
  let filter = SCContentFilter(desktopIndependentWindow: window)
  let config = SCStreamConfiguration()
  config.showsCursor = false
  config.ignoreShadowsSingleWindow = true
  config.width = Int(window.frame.width)
  config.height = Int(window.frame.height)
  let h = CGFloat(config.height)
  func snap() async throws -> CGImage {
    try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: config)
  }
  // The underline below 推荐 distinguishes it from friends and follow feeds.
  func identify(_ image: CGImage) throws -> [String]? {
    let header = try readText(image, top: 42, height: 42).joined()
    guard header.contains("推荐"), header.contains("关注") || header.contains("朋友") else { return nil }
    let bitmap = NSBitmapImageRep(cgImage: image)
    let center = config.width / 2 + 78
    guard
      (76...79).contains(where: { y in
        (center - 12...center + 12).allSatisfy { x in
          guard let c = bitmap.colorAt(x: x, y: y)?.usingColorSpace(.deviceRGB) else {
            return false
          }
          return min(c.redComponent, c.greenComponent, c.blueComponent) > 0.8
        }
      })
    else { return nil }
    guard let title = try readText(image, top: h - 104, height: 33).first,
      title.count >= 3
    else { return nil }
    let author = try readText(image, top: h - 67, height: 37, left: 73, width: 210).first ?? ""
    let anchor = try readText(image, top: h - 104, height: 33, left: 18, width: 125).first ?? title
    return [title, author, author + "|" + String(anchor.prefix(7))]
  }
  let limit = Int(CommandLine.arguments.dropFirst().first ?? "") ?? 1
  var seen = Set<String>()
  do {
    let deadline = Date().addingTimeInterval(TimeInterval(limit * 45))
    while seen.count < limit && Date() < deadline {
      let first = try await snap()
      guard let info = try identify(first), !seen.contains(info[2]) else {
        try await Task.sleep(for: .seconds(1))
        continue
      }
      let start = ContinuousClock.now
      var frames = [Data]()
      for i in 0..<32 {
        try await Task.sleep(until: start.advanced(by: .milliseconds(i * 250)), clock: .continuous)
        let image = try await snap()
        if i % 8 == 7, try identify(image)?.last != info.last { break }
        guard
          let crop = image.cropping(
            to: CGRect(x: 0, y: 85, width: image.width, height: image.height - 193)),
          let data = NSBitmapImageRep(cgImage: crop).representation(
            using: .jpeg, properties: [.compressionFactor: 0.9])
        else { stop("Cannot encode frame") }
        frames.append(data)
      }
      guard frames.count == 32 else { continue }
      seen.insert(info[2])
      let dir = URL(fileURLWithPath: String(seen.count), isDirectory: true)
      try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: false)
      for (i, data) in frames.enumerated() {
        try data.write(to: dir.appendingPathComponent("\(i).jpg"))
      }
      try JSONEncoder().encode(info).write(
        to: dir.appendingPathComponent("info.json"), options: .atomic)
      print("Captured", seen.count)
      fflush(stdout)
    }
  } catch {
    if seen.isEmpty { throw error }
    FileHandle.standardError.write(Data("Capture ended early. Keeping complete clips.\n".utf8))
  }
}
do { try await run() } catch { stop(error.localizedDescription) }
