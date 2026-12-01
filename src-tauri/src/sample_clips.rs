use crate::models::Clip;
use base64::Engine;
use sha2::{Digest, Sha256};
use std::sync::OnceLock;

pub const IMAGE: &[u8] = include_bytes!("../../frontend/src/assets/sample-collection.png");
pub const CATALOG: &str = include_str!("../../frontend/src/data/sampleClips.json");

pub struct SampleClip {
    pub clip_type: &'static str,
    pub content: Vec<u8>,
    pub preview: String,
    pub metadata: Option<String>,
    pub legacy_hash: String,
    pub legacy_source: String,
}

pub fn image_hash() -> &'static str {
    static HASH: OnceLock<String> = OnceLock::new();
    HASH.get_or_init(|| format!("{:x}", Sha256::digest(IMAGE)))
}

pub fn is_bundled_image(clip: &Clip) -> bool {
    clip.clip_type == "image" && clip.content_hash == image_hash()
}

pub fn image_data_url() -> String {
    format!(
        "data:image/png;base64,{}",
        base64::engine::general_purpose::STANDARD.encode(IMAGE)
    )
}

pub fn clips(language: &str, hotkey: &str) -> Vec<SampleClip> {
    let catalog: serde_json::Value = serde_json::from_str(CATALOG).expect("valid sample catalog");
    let language = if language == "auto" {
        sys_locale::get_locale().unwrap_or_else(|| "en".to_string())
    } else {
        language.to_string()
    };
    let language = language.split(['-', '_']).next().unwrap_or("en");
    let locale = catalog["locales"]
        .get(language)
        .unwrap_or(&catalog["locales"]["en"]);
    let text = |key: &str| {
        locale[key]
            .as_str()
            .expect("localized sample text")
            .to_string()
    };

    catalog["legacy"].as_array().expect("sample identities").iter().map(|entry| {
        let id = entry["id"].as_str().unwrap();
        let (clip_type, content, preview, metadata) = match id {
            "welcome" => ("text", text("welcome").replace("{hotkey}", hotkey).into_bytes(), text("welcomeTitle"), None),
            "image" => ("image", IMAGE.to_vec(), text("imageTitle"), Some(serde_json::json!({
                "sample_id": "sample-collection-v2", "width": catalog["image"]["width"],
                "height": catalog["image"]["height"], "size_bytes": IMAGE.len()
            }).to_string())),
            "code" => ("code", format!("{}\n{}", text("codeTitle"), catalog["code"].as_str().unwrap()).into_bytes(), text("codeTitle"), None),
            "url" => {
                let url = catalog["url"].as_str().unwrap().to_string();
                ("url", url.clone().into_bytes(), url, None)
            }
            "notes" => ("text", text("notes").into_bytes(), text("notesTitle"), None),
            _ => unreachable!("known sample identity"),
        };
        SampleClip { clip_type, content, preview, metadata,
            legacy_hash: entry["hash"].as_str().unwrap().to_string(),
            legacy_source: entry["source"].as_str().unwrap().to_string() }
    }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bundled_image_is_valid_and_matches_its_metadata() {
        let decoded = image::load_from_memory(IMAGE).unwrap();
        assert_eq!((decoded.width(), decoded.height()), (768, 512));
        let catalog: serde_json::Value = serde_json::from_str(CATALOG).unwrap();
        assert_eq!(catalog["image"]["width"], decoded.width());
        assert_eq!(catalog["image"]["height"], decoded.height());
        assert_eq!(catalog["image"]["size_bytes"], IMAGE.len());
        let url = image_data_url();
        assert_eq!(
            base64::engine::general_purpose::STANDARD
                .decode(url.split_once(',').unwrap().1)
                .unwrap(),
            IMAGE
        );
    }

    #[test]
    fn every_supported_language_has_its_own_samples() {
        for language in ["en", "es", "de", "fr", "it", "pt"] {
            assert!(
                crate::i18n_languages::is_shipped(language),
                "sample catalog and UI registry disagree about {language}"
            );
            let samples = clips(language, "Alt+V");
            assert_eq!(samples.len(), 5);
            let welcome = String::from_utf8(samples[0].content.clone()).unwrap();
            assert!(welcome.contains("Alt+V"));
            assert!(!welcome.contains("{hotkey}"));
            assert_eq!(samples[1].content, IMAGE);
        }
        assert!(clips("es-CR", "Alt+V")[0].preview.contains("bienvenida"));
        assert!(clips("pt-BR", "Alt+V")[0].preview.contains("Boas-vindas"));
        assert!(clips("it-IT", "Alt+V")[0].preview.contains("benvenuto"));
        assert_eq!(
            clips("unknown", "Alt+V")[0].preview,
            "Welcome to CyberPaste"
        );
    }
}
