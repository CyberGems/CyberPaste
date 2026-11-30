/// Published by CyberSnap for image copies, never for deliberate file copies.
pub const CAPTURE_IMAGE_FORMAT: &str = "CyberSnap.CaptureImage";

#[derive(Clone, Copy, Debug, Default)]
pub struct ImageFormats {
    pub files: bool,
    pub png: bool,
    pub capture_image: bool,
    pub history_image: bool,
}

pub fn prefers_image(formats: ImageFormats, is_cut: bool, legacy_capture_owner: bool) -> bool {
    !formats.files
        || (!is_cut
            && formats.png
            && (formats.capture_image || formats.history_image || legacy_capture_owner))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn marked_capture_stays_an_image_after_owner_is_lost() {
        assert_eq!(CAPTURE_IMAGE_FORMAT, "CyberSnap.CaptureImage");
        let formats = ImageFormats {
            files: true,
            png: true,
            capture_image: true,
            history_image: false,
        };
        assert!(prefers_image(formats, false, true));
        // The same payload later arrives with no owner and an unrelated foreground app.
        assert!(prefers_image(formats, false, false));
    }

    #[test]
    fn normal_file_copies_and_cuts_remain_files() {
        for png in [false, true] {
            let files = ImageFormats {
                files: true,
                png,
                ..Default::default()
            };
            assert!(!prefers_image(files, false, false));
            assert!(!prefers_image(files, true, false));
        }
        let marked = ImageFormats {
            files: true,
            png: true,
            capture_image: true,
            history_image: true,
        };
        assert!(!prefers_image(marked, true, true));
        assert!(!prefers_image(
            ImageFormats {
                png: false,
                ..marked
            },
            false,
            true
        ));
    }

    #[test]
    fn older_producers_and_history_copies_keep_working() {
        let hybrid = ImageFormats {
            files: true,
            png: true,
            ..Default::default()
        };
        assert!(prefers_image(hybrid, false, true));
        assert!(prefers_image(
            ImageFormats {
                history_image: true,
                ..hybrid
            },
            false,
            false
        ));
        assert!(prefers_image(ImageFormats::default(), false, false));
    }
}
