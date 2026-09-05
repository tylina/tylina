use std::io::{Cursor, Read};

use crate::{CompilerEnvironment, SourceMappingError};

const MAX_COMPRESSED_BYTES: usize = 64 * 1024 * 1024;
const MAX_EXPANDED_BYTES: u64 = 128 * 1024 * 1024;
const MAX_PACKAGE_FILES: usize = 4096;

impl CompilerEnvironment {
    /// Decode a registry archive in memory. No archive entry is written to disk.
    pub fn install_package_archive(
        &self,
        spec: &str,
        bytes: Vec<u8>,
    ) -> Result<(), SourceMappingError> {
        self.install_package(spec, unpack_package_archive(bytes)?)
    }
}

pub(crate) fn unpack_package_archive(
    bytes: Vec<u8>,
) -> Result<Vec<(String, Vec<u8>)>, SourceMappingError> {
    if bytes.len() > MAX_COMPRESSED_BYTES {
        return Err(SourceMappingError::new(
            "package archive exceeds the download limit",
        ));
    }
    let decoder = flate2::read::GzDecoder::new(Cursor::new(bytes));
    // The limit includes headers, ignored directories, and extension records.
    let mut archive = tar::Archive::new(decoder.take(MAX_EXPANDED_BYTES + 1));
    let mut files = Vec::new();
    let mut total = 0_u64;
    for entry in archive.entries().map_err(archive_error)? {
        let mut entry = entry.map_err(archive_error)?;
        if entry.header().entry_type().is_dir() {
            continue;
        }
        if !entry.header().entry_type().is_file() {
            return Err(SourceMappingError::new(
                "package archive contains a link or unsupported entry",
            ));
        }
        total = total.saturating_add(entry.size());
        if total > MAX_EXPANDED_BYTES || files.len() >= MAX_PACKAGE_FILES {
            return Err(SourceMappingError::new(
                "package archive exceeds the expanded size or file limit",
            ));
        }
        let path = entry
            .path()
            .map_err(archive_error)?
            .into_owned()
            .into_os_string()
            .into_string()
            .map_err(|_| SourceMappingError::new("package archive path is not UTF-8"))?;
        let mut data = Vec::new();
        entry.read_to_end(&mut data).map_err(archive_error)?;
        files.push((path, data));
    }
    // Consume the gzip footer too, so truncated/CRC-invalid downloads are not cached.
    let mut reader = archive.into_inner();
    std::io::copy(&mut reader, &mut std::io::sink()).map_err(archive_error)?;
    if reader.limit() == 0 {
        return Err(SourceMappingError::new(
            "package archive exceeds the expanded size limit",
        ));
    }
    crate::compiler_environment::validate_package_files(&files)?;
    Ok(files)
}

fn archive_error(error: std::io::Error) -> SourceMappingError {
    SourceMappingError::new(format!("invalid package archive: {error}"))
}
