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
    precondition(point(0.405, 0.5).whiteLevel < 0.52)
    if size >= 64 {
        precondition(point(0.51, 0.4).whiteLevel > 0.93)
        precondition(point(0.637, 0.396).whiteLevel < 0.38)
        let rule = point(0.25, 0.46).whiteLevel
        precondition(rule > 0.79 && rule < 0.98)
        precondition(point(0.25, 0.42).whiteLevel > rule)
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
print("Checked icon dimensions, alpha, paper, serif stem and counter, and ruled lines")
