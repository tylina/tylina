use std::path::{Component, Path, PathBuf};

use serde::Serialize;
use typst::syntax::package::{PackageManifest, PackageSpec};

use crate::{SourceMappingError, package_archive::unpack_package_archive};

#[derive(Serialize)]
pub struct TemplateArchive {
    pub entrypoint: String,
    pub files: Vec<TemplateArchiveFile>,
    pub manifest: TemplateArchiveFile,
    pub documentation: Option<TemplateArchiveFile>,
}

#[derive(Serialize)]
pub struct TemplateArchiveFile {
    pub path: String,
    #[serde(with = "serde_bytes")]
    pub bytes: Vec<u8>,
}

/// The versioned package manifest owns the template directory and entrypoint.
/// The registry index is discovery metadata, never permission to copy another path.
pub fn prepare_template_archive(
    spec: &str,
    bytes: Vec<u8>,
) -> Result<TemplateArchive, SourceMappingError> {
    let spec: PackageSpec = spec.parse().map_err(SourceMappingError::new)?;
    let files = unpack_package_archive(bytes)?;
    let manifest = files
        .iter()
        .find(|(path, _)| path == "typst.toml")
        .ok_or_else(|| SourceMappingError::new("template package has no manifest"))?;
    let manifest_file = TemplateArchiveFile {
        path: manifest.0.clone(),
        bytes: manifest.1.clone(),
    };
    let text = std::str::from_utf8(&manifest.1)
        .map_err(|err| SourceMappingError::new(format!("template manifest is not UTF-8: {err}")))?;
    let manifest: PackageManifest = toml::from_str(text)
        .map_err(|err| SourceMappingError::new(format!("invalid template manifest: {err}")))?;
    manifest
        .validate(&spec)
        .map_err(|err| SourceMappingError::new(err.to_string()))?;
    let template = manifest
        .template
        .ok_or_else(|| SourceMappingError::new("package does not contain a template"))?;
    let directory = relative_path(&template.path, true)?;
    let entrypoint = relative_path(&template.entrypoint, false)?;
    // Documentation is read-only package evidence, separate from the files copied
    // into a user's workspace. Prefer the template's own instructions.
    let documentation = [directory.as_path(), Path::new("")]
        .into_iter()
        .flat_map(|root| {
            ["README.md", "README.typ", "README", "theme.md"]
                .into_iter()
                .map(move |name| root.join(name))
        })
        .find_map(|candidate| files.iter().find(|(path, _)| Path::new(path) == candidate))
        .map(|(path, bytes)| TemplateArchiveFile {
            path: path.clone(),
            bytes: bytes.clone(),
        });
    let mut selected = Vec::new();
    for (path, bytes) in files {
        let path = Path::new(&path);
        let Ok(relative) = path.strip_prefix(&directory) else {
            continue;
        };
        let relative = portable_path(relative)?;
        relative_path(&relative, false)?;
        selected.push(TemplateArchiveFile {
            path: relative,
            bytes,
        });
    }
    let entrypoint = portable_path(&entrypoint)?;
    if !selected.iter().any(|file| file.path == entrypoint) {
        return Err(SourceMappingError::new("template entrypoint is missing"));
    }
    selected.sort_by(|left, right| left.path.cmp(&right.path));
    Ok(TemplateArchive {
        entrypoint,
        files: selected,
        manifest: manifest_file,
        documentation,
    })
}

fn relative_path(value: &str, allow_root: bool) -> Result<PathBuf, SourceMappingError> {
    let path = Path::new(value);
    if value.is_empty()
        || value.contains('\\')
        || path
            .components()
            .any(|part| !matches!(part, Component::Normal(_) | Component::CurDir))
    {
        return Err(SourceMappingError::new(
            "template path must be relative and contained",
        ));
    }
    let path: PathBuf = path
        .components()
        .filter(|part| !matches!(part, Component::CurDir))
        .collect();
    if path.as_os_str().is_empty() && !allow_root {
        return Err(SourceMappingError::new(
            "template entrypoint must name a file",
        ));
    }
    Ok(path)
}

fn portable_path(path: &Path) -> Result<String, SourceMappingError> {
    path.iter()
        .map(|component| {
            component
                .to_str()
                .ok_or_else(|| SourceMappingError::new("template path is not UTF-8"))
        })
        .collect::<Result<Vec<_>, _>>()
        .map(|components| components.join("/"))
}
