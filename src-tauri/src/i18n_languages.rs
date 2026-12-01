//! Shipped UI languages, read from the frontend registry.
//!
//! `frontend/src/i18n/languages.json` is the single source of truth: the React
//! runtime, the Node checks and this module all read it, so a language cannot be
//! added in one place and forgotten in another. Only the codes are needed here,
//! which is what `onboarding.rs` validates a draft against.

use std::sync::OnceLock;

const REGISTRY: &str = include_str!("../../frontend/src/i18n/languages.json");

fn codes() -> &'static Vec<String> {
    static CODES: OnceLock<Vec<String>> = OnceLock::new();
    CODES.get_or_init(|| {
        let parsed: serde_json::Value =
            serde_json::from_str(REGISTRY).expect("valid i18n language registry");
        parsed["languages"]
            .as_array()
            .expect("language registry has a languages array")
            .iter()
            .filter_map(|entry| entry["code"].as_str().map(str::to_string))
            .collect()
    })
}

/// True when `language` is one of the shipped codes.
pub fn is_shipped(language: &str) -> bool {
    codes().iter().any(|code| code == language)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn registry_is_reachable_and_matches_the_ui() {
        let codes = codes();
        assert_eq!(codes, &vec!["en", "es", "de", "fr", "it", "pt"]);
        assert!(is_shipped("es"));
        assert!(!is_shipped("ja"));
        assert!(!is_shipped("auto"));
    }
}
