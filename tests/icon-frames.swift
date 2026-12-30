// swift tests/icon-frames.swift [path-to-iconset]
import AppKit

let file = try Data(contentsOf: URL(fileURLWithPath: "assets/Rillmark.ico"))
let small = try Data(contentsOf: URL(fileURLWithPath: "assets/Rillmark-64.png"))
let sizes = [16, 24, 32, 48, 64, 96, 128, 256]
func word(_ at: Int) -> Int { Int(file[at]) + 256 * Int(file[at + 1]) }
func dword(_ at: Int) -> Int { word(at) + 65536 * word(at + 2) }
func verify(_ data: Data, _ size: Int) {
    let bitmap = NSBitmapImageRep(data: data)!
    precondition(bitmap.pixelsWide == size && bitmap.pixelsHigh == size && bitmap.hasAlpha)
    func point(_ x: Double, _ y: Double) -> NSColor {
        bitmap.colorAt(x: Int(x * Double(size)), y: Int(y * Double(size)))!.usingColorSpace(.deviceRGB)!
    }
    precondition(point(0, 0).alphaComponent < 0.01)
    precondition(point(0.5, 0.2).whiteLevel > 0.92)
    // Each bank must stay distinct from the river, even at 16 px.
    precondition(point(0.30, 0.52).whiteLevel < 0.24)
    precondition(point(0.71, 0.51).whiteLevel < 0.24)
    precondition(point(0.56, 0.59).whiteLevel > 0.80)
    precondition(point(0.613, 0.29).whiteLevel < 0.45)
    for x in 0..<size {
        for y in 0..<size {
            let c = bitmap.colorAt(x: x, y: y)!.usingColorSpace(.deviceRGB)!
            precondition(abs(c.redComponent - c.greenComponent) < 0.01)
            precondition(abs(c.blueComponent - c.greenComponent) < 0.01)
        }
    }
    if size >= 64 {
        precondition(point(0.38, 0.46).whiteLevel > 0.91)
        precondition(point(0.50, 0.646).whiteLevel < 0.20)
        precondition(point(0.45, 0.65).whiteLevel > 0.92)
        precondition(point(0.55, 0.65).whiteLevel > 0.92)
    }
    if size >= 256 {
        precondition(point(0.50, 0.70).whiteLevel < 0.25)
    }
}
extension NSColor {
    var whiteLevel: CGFloat { (redComponent + greenComponent + blueComponent) / 3 }
}
precondition(word(0) == 0 && word(2) == 1 && word(4) == sizes.count)
var offset = 6 + 16 * sizes.count
for (i, size) in sizes.enumerated() {
    let item = 6 + 16 * i
    precondition(Int(file[item]) == size % 256 && file[item+1] == file[item])
    precondition(word(item + 4) == 1 && word(item + 6) == 32)
    precondition(dword(item + 12) == offset)
    let end = offset + dword(item + 8)
    let png = file.subdata(in: offset..<end)
    if size == 64 { precondition(png == small) }
    verify(png, size)
    offset = end
}
precondition(offset == file.count)
if CommandLine.arguments.count > 1 {
    for pt in [16, 32, 128, 256, 512] {
        for scale in [1, 2] {
            let suffix = scale == 1 ? "" : "@2x"
            let path = CommandLine.arguments[1] + "/icon_\(pt)x\(pt)\(suffix).png"
            verify(try Data(contentsOf: URL(fileURLWithPath: path)), pt * scale)
        }
    }
}
print("Checked icon dimensions, alpha, monochrome ink, river, sun and pen nib")
