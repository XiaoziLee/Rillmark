// One vector source for the macOS iconset, Windows ICO and offline Web icon.
import AppKit
let mark = NSImage(contentsOfFile: "mac/mark.svg")!

func bitmap(_ px: Int) throws -> Data {
    let image = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: px, pixelsHigh: px,
        bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
        colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.saveGraphicsState()
    defer { NSGraphicsContext.restoreGraphicsState() }
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: image)
    NSGraphicsContext.current?.imageInterpolation = .high
    mark.draw(in: NSRect(x: 0, y: 0, width: px, height: px))
    return image.representation(using: .png, properties: [:])!
}

func write(_ bytes: Data, _ path: String) throws {
    try bytes.write(to: URL(fileURLWithPath: path), options: .atomic)
}

if CommandLine.arguments.contains("--assets") {
    let sizes = [16, 24, 32, 48, 64, 96, 128, 256]
    var directory = Data([0, 0, 1, 0, UInt8(sizes.count), 0])
    var pixels = Data()
    func dword(_ value: Int) -> [UInt8] {
        (0..<4).map { UInt8(truncatingIfNeeded: value >> ($0 * 8)) }
    }
    for size in sizes {
        let png = try bitmap(size)
        if size == 64 { try write(png, "assets/Rillmark-64.png") }
        if size == 128 { try write(png, "docs/media/Rillmark.png") }
        let side = UInt8(truncatingIfNeeded: size)
        directory.append(contentsOf: [side, side, 0, 0, 1, 0, 32, 0])
        directory.append(contentsOf: dword(png.count))
        directory.append(contentsOf: dword(6 + sizes.count * 16 + pixels.count))
        pixels.append(png)
    }
    try write(directory + pixels, "assets/Rillmark.ico")
} else {
    for pt in [16, 32, 128, 256, 512] {
        for scale in [1, 2] {
            let suffix = scale == 1 ? "" : "@2x"
            try write(bitmap(pt * scale), "dist/Rillmark.iconset/icon_\(pt)x\(pt)\(suffix).png")
        }
    }
}
