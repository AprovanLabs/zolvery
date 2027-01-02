#if ZOLVERY_WATCH_TESTS
  @testable import Zolvery
#endif

import CoreGraphics
import Foundation

/// How bright a picture is, coarsely, so a highlight can stand out from what is around it.
struct WatchTone {
  /// Samples along the longer side.
  static let side = 64
  /// Below this brightness the highlight turns light.
  static let darkBelow = 0.45

  let cols: Int
  let rows: Int
  /// Brightness from 0 to 1, row by row from the top.
  private let light: [Double]

  init?(_ image: CGImage) {
    guard image.width > 0, image.height > 0, let space = CGColorSpace(name: CGColorSpace.sRGB) else {
      return nil
    }
    let k = min(1, Double(Self.side) / Double(max(image.width, image.height)))
    let cols = max(1, Int((Double(image.width) * k).rounded()))
    let rows = max(1, Int((Double(image.height) * k).rounded()))
    var px = [UInt8](repeating: 255, count: cols * rows * 4)
    let drawn = px.withUnsafeMutableBytes { raw -> Bool in
      guard
        let c = CGContext(
          data: raw.baseAddress, width: cols, height: rows, bitsPerComponent: 8,
          bytesPerRow: cols * 4, space: space, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
      else { return false }
      let all = CGRect(x: 0, y: 0, width: cols, height: rows)
      // Pictures sit on white.
      c.setFillColor(gray: 1, alpha: 1)
      c.fill(all)
      c.interpolationQuality = .medium
      c.draw(image, in: all)
      return true
    }
    guard drawn else { return nil }
    self.cols = cols
    self.rows = rows
    light = (0..<cols * rows).map { i -> Double in
      let r = Double(px[i * 4])
      let g = Double(px[i * 4 + 1])
      let b = Double(px[i * 4 + 2])
      return (0.299 * r + 0.587 * g + 0.114 * b) / 255
    }
  }

  /// Whether what surrounds `frame` is dark. `frame` is in the units of `size`, the whole picture.
  /// The middle value of a band around it counts, so thin lines don't.
  func dark(around frame: CGRect, in size: CGSize) -> Bool {
    guard size.width > 0, size.height > 0 else { return false }
    let kx = Double(cols) / size.width
    let ky = Double(rows) / size.height
    let inner = CGRect(x: frame.minX * kx, y: frame.minY * ky, width: frame.width * kx, height: frame.height * ky)
    let band = max(1.5, min(inner.width, inner.height) * 0.3)
    let outer = inner.insetBy(dx: -band, dy: -band)
    var around: [Double] = []
    var inside: [Double] = []
    let x0 = max(0, Int(outer.minX.rounded(.down)))
    let x1 = min(cols, Int(outer.maxX.rounded(.up)))
    let y0 = max(0, Int(outer.minY.rounded(.down)))
    let y1 = min(rows, Int(outer.maxY.rounded(.up)))
    guard x0 < x1, y0 < y1 else { return false }
    for y in y0..<y1 {
      for x in x0..<x1 {
        let p = CGPoint(x: Double(x) + 0.5, y: Double(y) + 0.5)
        if inner.contains(p) { inside.append(light[y * cols + x]) } else { around.append(light[y * cols + x]) }
      }
    }
    // A target that fills the picture has only itself to go by.
    let seen = (around.count >= 8 ? around : inside + around).sorted()
    guard !seen.isEmpty else { return false }
    return seen[seen.count / 2] < Self.darkBelow
  }
}
