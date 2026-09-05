use std::{
    collections::BTreeMap,
    num::NonZeroUsize,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};
use tinymist_world::package::registry::{PackageError, PackageRegistry, PackageSpec};

/// Package discovery is driven by Typst's registry queries, including transitive imports.
#[derive(Default)]
pub(crate) struct MemoryPackageRegistry {
    installed: Mutex<BTreeMap<String, Arc<Path>>>,
    missing: Mutex<BTreeMap<String, PackageSpec>>,
}

impl MemoryPackageRegistry {
    pub(crate) fn root(spec: &PackageSpec) -> PathBuf {
        PathBuf::from("/tylina-packages")
            .join(spec.namespace.as_str())
            .join(spec.name.as_str())
            .join(spec.version.to_string())
    }

    pub(crate) fn install(&self, spec: PackageSpec) {
        self.installed
            .lock()
            .unwrap()
            .insert(spec.to_string(), Self::root(&spec).into());
        self.missing.lock().unwrap().remove(&spec.to_string());
    }

    pub(crate) fn take_missing(&self) -> Vec<PackageSpec> {
        std::mem::take(&mut *self.missing.lock().unwrap())
            .into_values()
            .collect()
    }
}

impl PackageRegistry for MemoryPackageRegistry {
    fn revision(&self) -> Option<NonZeroUsize> {
        NonZeroUsize::new(self.installed.lock().unwrap().len() + 1)
    }

    fn resolve(&self, spec: &PackageSpec) -> Result<Arc<Path>, PackageError> {
        if let Some(root) = self.installed.lock().unwrap().get(&spec.to_string()) {
            return Ok(root.clone());
        }
        self.missing
            .lock()
            .unwrap()
            .insert(spec.to_string(), spec.clone());
        Err(PackageError::NotFound(spec.clone()))
    }
}
