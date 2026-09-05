use std::{
    collections::{BTreeMap, BTreeSet},
    sync::{Arc, Mutex},
};

use serde::{Deserialize, Serialize};
use tinymist_world::font::{FontLoader, FontResolverImpl, FontSlot};
use typst::{
    foundations::Bytes,
    text::{Font, FontInfo},
};

use crate::SourceMappingError;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FontAssetMetadata {
    pub id: String,
    pub faces: Vec<FontInfo>,
}

/// The font book is available before bytes are downloaded. Typst chooses fonts
/// using real family, variant, and coverage metadata, including fallback glyphs.
#[derive(Clone, Default)]
pub(crate) struct CompilerFonts {
    catalog: Vec<FontAssetMetadata>,
    downloaded: BTreeMap<String, Vec<Font>>,
    imported: Vec<Font>,
    missing: Arc<Mutex<BTreeSet<String>>>,
}

impl CompilerFonts {
    pub fn register(&mut self, catalog: Vec<FontAssetMetadata>) -> Result<(), SourceMappingError> {
        let mut ids = BTreeSet::new();
        if catalog
            .iter()
            .any(|asset| asset.id.is_empty() || asset.faces.is_empty() || !ids.insert(&asset.id))
        {
            return Err(SourceMappingError::new(
                "font catalog contains an empty or duplicate asset",
            ));
        }
        self.catalog = catalog;
        self.downloaded.clear();
        self.missing.lock().unwrap().clear();
        Ok(())
    }

    pub fn import(&mut self, bytes: Vec<u8>) -> Result<(), SourceMappingError> {
        self.imported.extend(read_fonts(bytes)?);
        Ok(())
    }

    pub fn install(&mut self, id: &str, bytes: Vec<u8>) -> Result<(), SourceMappingError> {
        let metadata = self
            .catalog
            .iter()
            .find(|asset| asset.id == id)
            .ok_or_else(|| SourceMappingError::new("font asset is not in the catalog"))?;
        let fonts = read_fonts(bytes)?;
        if fonts.len() != metadata.faces.len()
            || fonts
                .iter()
                .zip(&metadata.faces)
                .any(|(font, info)| font.info() != info)
        {
            return Err(SourceMappingError::new(
                "font bytes do not match the catalog metadata",
            ));
        }
        self.downloaded.insert(id.to_owned(), fonts);
        self.missing.lock().unwrap().remove(id);
        Ok(())
    }

    pub fn take_missing(&self) -> Vec<String> {
        std::mem::take(&mut *self.missing.lock().unwrap())
            .into_iter()
            .collect()
    }

    pub fn resolver(&self) -> Arc<FontResolverImpl> {
        let imported = self.imported.iter().map(|font| {
            (
                font.info().clone(),
                FontSlot::new_loaded(Some(font.clone())),
            )
        });
        let catalog = self.catalog.iter().flat_map(|asset| {
            asset.faces.iter().enumerate().map(|(index, info)| {
                let slot = match self.downloaded.get(&asset.id) {
                    Some(fonts) => FontSlot::new_loaded(Some(fonts[index].clone())),
                    None => FontSlot::new(MissingFontLoader {
                        id: asset.id.clone(),
                        missing: self.missing.clone(),
                    }),
                };
                (info.clone(), slot)
            })
        });
        Arc::new(FontResolverImpl::new_with_fonts(
            vec![],
            imported.chain(catalog),
        ))
    }
}

pub fn inspect_font(bytes: Vec<u8>) -> Result<Vec<FontInfo>, SourceMappingError> {
    Ok(read_fonts(bytes)?
        .into_iter()
        .map(|font| font.info().clone())
        .collect())
}

fn read_fonts(bytes: Vec<u8>) -> Result<Vec<Font>, SourceMappingError> {
    let fonts: Vec<_> = Font::iter(Bytes::new(bytes)).collect();
    if fonts.is_empty() {
        return Err(SourceMappingError::new(
            "font contains no supported font faces",
        ));
    }
    Ok(fonts)
}

struct MissingFontLoader {
    id: String,
    missing: Arc<Mutex<BTreeSet<String>>>,
}

impl FontLoader for MissingFontLoader {
    fn load(&mut self) -> Option<Font> {
        self.missing.lock().unwrap().insert(self.id.clone());
        None
    }
}
