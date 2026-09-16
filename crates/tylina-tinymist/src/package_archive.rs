use std::{
    collections::HashSet,
    io::{Cursor, Read},
    path::{Component, Path, PathBuf},
};

use crate::{CompilerEnvironment, SourceMappingError};
use serde::{Deserialize, Serialize};
use typst::syntax::package::{PackageManifest, PackageSpec};

const MAX_COMPRESSED_BYTES: usize = 64 * 1024 * 1024;
const MAX_EXPANDED_BYTES: u64 = 128 * 1024 * 1024;
const MAX_PACKAGE_FILES: usize = 4096;
const MAX_INSPECTION_SELECTED_FILES: usize = 8;
const MAX_INSPECTION_TEXT_BYTES: usize = 64 * 1024;
const MAX_INSPECTION_FILES: usize = 256;
const MAX_INSPECTION_DEPTH: usize = 16;

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PackageArchiveInspectionSelection {
    pub selected_paths: Vec<String>,
    pub include_entrypoint: bool,
    pub include_files: bool,
}

#[derive(Serialize)]
pub struct PackageArchiveInspection {
    pub entrypoint: String,
    pub texts: Vec<PackageArchiveInspectionText>,
    pub files: Option<PackageArchiveInspectionFiles>,
}

#[derive(Serialize)]
pub struct PackageArchiveInspectionText {
    pub path: String,
    pub bytes: usize,
    #[serde(with = "serde_bytes")]
    pub prefix: Vec<u8>,
}

#[derive(Serialize)]
pub struct PackageArchiveInspectionFiles {
    pub paths: Vec<String>,
    pub truncated: bool,
}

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

/// Validate one exact registry archive and retain only bounded inspection evidence.
pub fn prepare_package_inspection(
    spec: &str,
    bytes: Vec<u8>,
    selection: PackageArchiveInspectionSelection,
) -> Result<PackageArchiveInspection, SourceMappingError> {
    if selection.selected_paths.len() > MAX_INSPECTION_SELECTED_FILES {
        return Err(SourceMappingError::new(
            "package inspection requested too many files",
        ));
    }
    let spec: PackageSpec = spec.parse().map_err(SourceMappingError::new)?;
    let files = unpack_package_archive(bytes)?;
    for (path, _) in &files {
        if package_relative_path(path)? != *path {
            return Err(SourceMappingError::new(
                "package archive paths must be portable and normalized",
            ));
        }
    }
    let manifest = files
        .iter()
        .find(|(path, _)| path == "typst.toml")
        .ok_or_else(|| SourceMappingError::new("package has no manifest"))?;
    let text = std::str::from_utf8(&manifest.1)
        .map_err(|err| SourceMappingError::new(format!("package manifest is not UTF-8: {err}")))?;
    let manifest: PackageManifest = toml::from_str(text)
        .map_err(|err| SourceMappingError::new(format!("invalid package manifest: {err}")))?;
    manifest
        .validate(&spec)
        .map_err(|err| SourceMappingError::new(err.to_string()))?;
    let entrypoint = package_relative_path(&manifest.package.entrypoint)?;
    if !files.iter().any(|(path, _)| path == &entrypoint) {
        return Err(SourceMappingError::new("package entrypoint is missing"));
    }
    let mut selected = HashSet::new();
    for path in selection.selected_paths {
        let normalized = package_relative_path(&path)?;
        if normalized != path {
            return Err(SourceMappingError::new(
                "package inspection paths must be normalized",
            ));
        }
        selected.insert(path);
    }
    if selection.include_entrypoint {
        selected.insert(entrypoint.clone());
    }
    let mut paths = files
        .iter()
        .map(|(path, _)| path.clone())
        .collect::<Vec<_>>();
    paths.sort();
    let files_result = selection.include_files.then(|| {
        let mut truncated = false;
        paths.retain(|path| {
            let visible = path.split('/').count().saturating_sub(1) <= MAX_INSPECTION_DEPTH;
            truncated |= !visible;
            visible
        });
        truncated |= paths.len() > MAX_INSPECTION_FILES;
        paths.truncate(MAX_INSPECTION_FILES);
        PackageArchiveInspectionFiles { paths, truncated }
    });
    let mut texts = files
        .into_iter()
        .filter(|(path, _)| selected.contains(path))
        .map(|(path, bytes)| PackageArchiveInspectionText {
            path,
            prefix: bytes[..bytes.len().min(MAX_INSPECTION_TEXT_BYTES)].to_vec(),
            bytes: bytes.len(),
        })
        .collect::<Vec<_>>();
    texts.sort_by(|left, right| left.path.cmp(&right.path));
    Ok(PackageArchiveInspection {
        entrypoint,
        texts,
        files: files_result,
    })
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

fn package_relative_path(value: &str) -> Result<String, SourceMappingError> {
    let path = Path::new(value);
    if value.is_empty()
        || value.contains('\\')
        || path
            .components()
            .any(|part| !matches!(part, Component::Normal(_) | Component::CurDir))
    {
        return Err(SourceMappingError::new(
            "package entrypoint must be relative and contained",
        ));
    }
    let path: PathBuf = path
        .components()
        .filter(|part| !matches!(part, Component::CurDir))
        .collect();
    if path.as_os_str().is_empty() {
        return Err(SourceMappingError::new(
            "package entrypoint must name a file",
        ));
    }
    path.iter()
        .map(|component| {
            component
                .to_str()
                .ok_or_else(|| SourceMappingError::new("package path is not UTF-8"))
        })
        .collect::<Result<Vec<_>, _>>()
        .map(|components| components.join("/"))
}
