use std::{error::Error, fmt};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SourceMappingError {
    pub(crate) message: String,
}

impl SourceMappingError {
    pub(crate) fn new(message: impl Into<String>) -> Self {
        Self {
            message: message.into(),
        }
    }
}

impl fmt::Display for SourceMappingError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.message)
    }
}

impl Error for SourceMappingError {}
