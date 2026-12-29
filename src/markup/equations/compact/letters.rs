use std::fmt::Write;

// TeX delimiter advances at 1.2em and 1.8em. The Latin Modern Math
// vertical bars have a separate ladder of sizes. Target the 1.73em rung.
pub(super) fn fence(out: &mut String, glyph: &str, large: bool) {
    let bar = matches!(glyph, "|" | "‖");
    let size = match (large, bar) {
        (true, true) => "1.65",
        (true, false) => "1.75",
        _ => "1.18",
    };
    let (kind, width, space) = match (glyph, large) {
        ("(" | ")", false) => ("round", ".45833", "0"),
        ("(" | ")", true) => ("round", ".59722", "0"),
        ("[" | "]", false) => ("square", ".41667", "0"),
        ("[" | "]", true) => ("square", ".47222", "0"),
        ("{" | "}", false) => ("curly", ".58333", "0"),
        ("{" | "}", true) => ("curly", ".66667", "0"),
        ("|", _) => ("bar", ".33333", ".02778"),
        _ => ("double", ".55556", ".092"),
    };
    // A solitary vertical bar inside mpadded can default to a fixed infix
    // operator in Blink. Explicit stretching makes minsize effective.
    let attrs = if bar {
        r#" stretchy="true" symmetric="true""#
    } else {
        ""
    };
    write!(out,r#"<mpadded width="{width}em" lspace="{space}em"><mo class="rm-compact-{kind}"{attrs} minsize="{size}em" maxsize="{size}em" lspace="0" rspace="0">{glyph}</mo></mpadded>"#).unwrap();
}
