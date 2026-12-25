use thiserror::Error;

#[derive(Debug, Error)]
pub enum SnaphubError {
    #[error("SH-CAPTURE-001: {0}")]
    Capture(String),
    #[error("SH-CLIPBOARD-001: {0}")]
    Clipboard(String),
    #[error("SH-EXPORT-001: {0}")]
    Export(String),
    #[error("SH-RECORD-001: {0}")]
    Record(String),
    #[error("SH-ENCODE-001: {0}")]
    Encode(String),
    #[error("SH-AUDIO-001: {0}")]
    Audio(String),
    #[error("SH-SESSION-001: {0}")]
    Session(String),
    #[error("SH-SHORTCUT-001: {0}")]
    Shortcut(String),
    #[error("SH-WINDOW-001: {0}")]
    Window(String),
    #[error("SH-OCR-001: {0}")]
    Ocr(String),
    #[error("SH-STARTUP-001: {0}")]
    Startup(String),
    #[error("SH-UPDATE-001: {0}")]
    Update(String),
    #[error("SH-LINK-001: {0}")]
    Link(String),
    #[error("SH-NOTES-001: {0}")]
    Notes(String),
    #[error("SH-PACK-001: {0}")]
    Pack(String),
}

impl SnaphubError {
    pub fn capture(error: impl std::fmt::Display) -> Self {
        Self::Capture(error.to_string())
    }

    pub fn clipboard(error: impl std::fmt::Display) -> Self {
        Self::Clipboard(error.to_string())
    }

    pub fn export(error: impl std::fmt::Display) -> Self {
        Self::Export(error.to_string())
    }

    pub fn record(error: impl std::fmt::Display) -> Self {
        Self::Record(error.to_string())
    }

    pub fn encode(error: impl std::fmt::Display) -> Self {
        Self::Encode(error.to_string())
    }

    pub fn audio(error: impl std::fmt::Display) -> Self {
        Self::Audio(error.to_string())
    }

    pub fn pack(error: impl std::fmt::Display) -> Self {
        Self::Pack(error.to_string())
    }

    pub fn startup(error: impl std::fmt::Display) -> Self {
        Self::Startup(error.to_string())
    }
}

impl serde::Serialize for SnaphubError {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        serializer.serialize_str(&self.to_string())
    }
}
