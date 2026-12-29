//! Return in an ATX heading on the Mac writing surface.
//! A marker still being typed and a previously rendered heading behave
//! differently on Return. Both keep the caret outside hidden characters.
use super::{Edit, byte, caret, units};

pub(crate) fn enter(
    text: &str,
    start: usize,
    end: usize,
    existing: bool,
    left: &str,
    right: &str,
) -> Option<Edit> {
    let rest = text.trim_start_matches('#');
    let level = text.len() - rest.len();
    let body = rest.trim_start_matches([' ', '\t']);
    if !(1..=6).contains(&level)
        || rest.len() == body.len()
        || text.contains(['\n', '\r'])
        || start > end
    {
        return None;
    }
    let marker = &text[..text.len() - body.len()];
    let (a, b) = (byte(text, start)?, byte(text, end)?);
    if a < marker.len() {
        return None;
    }
    // Complete only the affected separator in compact Markdown. A new
    // empty paragraph needs two line breaks on each side to survive reload.
    if b == text.len() {
        let gap = if right.starts_with('\n') && !right.starts_with("\n\n") {
            "\n\n\n"
        } else {
            "\n\n"
        };
        return Some(caret(format!("{}{gap}", &text[..a]), start + 2));
    }
    if a == marker.len() {
        let gap = if left.ends_with('\n') && !left.ends_with("\n\n") {
            "\n\n\n"
        } else {
            "\n\n"
        };
        return Some(caret(
            format!("{gap}{marker}{}", &text[b..]),
            start + gap.len(),
        ));
    }
    let prefix = if existing { marker } else { "" };
    Some(caret(
        format!("{}\n\n{prefix}{}", &text[..a], &text[b..]),
        start + 2 + units(prefix),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn return_at_body_inserts_above_and_keeps_the_heading_focused() {
        assert_eq!(
            enter("### 前言光与影", 4, 6, true, "", ""),
            Some(caret("\n\n### 光与影".into(), 6))
        );
        assert_eq!(
            enter("## 标题", 3, 3, true, "段\n", ""),
            Some(caret("\n\n\n## 标题".into(), 6))
        );
    }

    #[test]
    fn existing_split_preserves_level_spacing_and_scalar_boundaries() {
        for level in 1..=6 {
            let prefix = format!("{}\t ", "#".repeat(level));
            let at = prefix.len() + 3;
            let input = format!("{prefix}晨🌅与晚霞");
            let output = format!("{prefix}晨🌅\n\n{prefix}晚霞");
            assert_eq!(
                enter(&input, at, at + 1, true, "", ""),
                Some(caret(output, at + 2 + prefix.len()))
            );
        }
    }

    #[test]
    fn live_marker_and_heading_end_open_prose() {
        assert_eq!(
            enter("# 甲乙", 3, 3, false, "", ""),
            Some(caret("# 甲\n\n乙".into(), 5))
        );
        assert_eq!(
            enter("# 甲乙", 3, 4, true, "", "\n段"),
            Some(caret("# 甲\n\n\n".into(), 5))
        );
        assert_eq!(
            enter("### ", 4, 4, false, "", ""),
            Some(caret("### \n\n".into(), 6))
        );
    }

    #[test]
    fn reject_invalid_marker_range_or_fragment_without_mutating_it() {
        for input in [
            "#标签",
            " #### 标题",
            "####### 标题",
            "# a\nb",
            "###",
            "### \r",
        ] {
            assert_eq!(enter(input, 4, 4, true, "", ""), None);
        }
        for (a, b) in [(0, 4), (4, 5), (5, 6), (6, 4), (6, 8)] {
            assert_eq!(enter("### 🌜光", a, b, true, "", ""), None);
        }
    }
}
