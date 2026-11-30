/// Covers the largest Full card (600px wide, 403px high) without sending huge
/// text clips in every list response. Full content stays available on demand.
pub const MAX_CARD_PREVIEW_CHARS: usize = 4096;

pub fn text(content: &[u8]) -> String {
    String::from_utf8_lossy(content)
        .chars()
        .take(MAX_CARD_PREVIEW_CHARS)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preserves_multiline_bodies_beyond_the_old_card_limit() {
        let body = format!("# Project ideas\n\n{}", "Another task to keep visible.\n".repeat(35));
        assert_eq!(text(body.as_bytes()), body);
    }

    #[test]
    fn bounds_large_payloads_without_splitting_unicode() {
        let body = "😀á中".repeat(MAX_CARD_PREVIEW_CHARS);
        let preview = text(body.as_bytes());
        assert_eq!(preview.chars().count(), MAX_CARD_PREVIEW_CHARS);
        assert!(body.starts_with(&preview));
        assert!(!preview.contains('\u{fffd}'));
    }

    #[test]
    fn preserves_whitespace_and_empty_content() {
        assert_eq!(text(b"  first\n\n\tlast  "), "  first\n\n\tlast  ");
        assert_eq!(text(b""), "");
    }
}
