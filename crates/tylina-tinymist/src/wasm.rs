use crate::{CompilerEnvironment, CompilerRuntime};
use serde::Serialize;
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub fn prepare_package_inspection(
    spec: &str,
    bytes: Vec<u8>,
    selection: JsValue,
) -> Result<JsValue, JsValue> {
    let selection = serde_wasm_bindgen::from_value(selection)?;
    let package = crate::prepare_package_inspection(spec, bytes, selection)
        .map_err(|err| JsValue::from_str(&err.to_string()))?;
    serde_wasm_bindgen::to_value(&package).map_err(Into::into)
}

#[wasm_bindgen]
pub fn prepare_template_archive(spec: &str, bytes: Vec<u8>) -> Result<JsValue, JsValue> {
    let template = crate::prepare_template_archive(spec, bytes)
        .map_err(|err| JsValue::from_str(&err.to_string()))?;
    serde_wasm_bindgen::to_value(&template).map_err(Into::into)
}

/// Owned by a Web Worker. All compile and semantic queries use the shared runtime.
#[wasm_bindgen]
pub struct WasmCompiler {
    pub(crate) environment: CompilerEnvironment,
    runtime: CompilerRuntime,
}

#[wasm_bindgen]
impl WasmCompiler {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Self {
        console_error_panic_hook::set_once();
        let environment = CompilerEnvironment::default();
        Self {
            runtime: CompilerRuntime::with_environment(environment.clone()),
            environment,
        }
    }

    pub fn add_font(&mut self, bytes: Vec<u8>) -> Result<(), JsValue> {
        self.environment
            .add_font(bytes)
            .map_err(|err| JsValue::from_str(&err.to_string()))?;
        self.runtime.set_environment(self.environment.clone());
        Ok(())
    }

    pub fn register_font_catalog(&mut self, catalog: JsValue) -> Result<(), JsValue> {
        self.environment
            .register_font_catalog(serde_wasm_bindgen::from_value(catalog)?)
            .map_err(|err| JsValue::from_str(&err.to_string()))?;
        self.runtime.set_environment(self.environment.clone());
        Ok(())
    }

    pub fn install_font(&mut self, id: &str, bytes: Vec<u8>) -> Result<(), JsValue> {
        self.environment
            .install_font(id, bytes)
            .map_err(|err| JsValue::from_str(&err.to_string()))?;
        self.runtime.set_environment(self.environment.clone());
        Ok(())
    }

    pub fn take_missing_files(&self) -> Result<JsValue, JsValue> {
        serde_wasm_bindgen::to_value(&self.environment.take_missing_files()).map_err(Into::into)
    }

    pub fn take_missing_fonts(&self) -> Result<JsValue, JsValue> {
        serde_wasm_bindgen::to_value(&self.environment.take_missing_fonts()).map_err(Into::into)
    }

    pub fn reset_asset_queries(&mut self) {
        self.environment.reset_asset_queries();
        self.runtime.set_environment(self.environment.clone());
    }

    pub fn install_package(&mut self, spec: &str, files: JsValue) -> Result<(), JsValue> {
        let files = serde_wasm_bindgen::from_value::<Vec<(String, Vec<u8>)>>(files)?;
        self.environment
            .install_package(spec, files)
            .map_err(|err| JsValue::from_str(&err.to_string()))?;
        self.runtime.set_environment(self.environment.clone());
        Ok(())
    }

    pub fn install_package_archive(&mut self, spec: &str, bytes: Vec<u8>) -> Result<(), JsValue> {
        self.environment
            .install_package_archive(spec, bytes)
            .map_err(|err| JsValue::from_str(&err.to_string()))?;
        self.runtime.set_environment(self.environment.clone());
        Ok(())
    }

    pub fn take_missing_packages(&self) -> Result<JsValue, JsValue> {
        let missing: Vec<_> = self
            .environment
            .take_missing_packages()
            .into_iter()
            .map(|spec| {
                serde_json::json!({
                    "spec": spec.to_string(), "namespace": spec.namespace.as_str(),
                    "name": spec.name.as_str(), "version": spec.version.to_string(),
                })
            })
            .collect();
        missing
            .serialize(&serde_wasm_bindgen::Serializer::new().serialize_maps_as_objects(true))
            .map_err(Into::into)
    }

    /// A stable virtual root for the LSP registry; unresolved packages are queued
    /// through the same dependency discovery used by document compilation.
    pub fn package_root(&self, spec: &str) -> Result<String, JsValue> {
        use std::str::FromStr;
        use tinymist_world::package::registry::PackageRegistry;
        let spec = typst::syntax::package::PackageSpec::from_str(spec)
            .map_err(|error| JsValue::from_str(&error.to_string()))?;
        let _ = self.environment.registry.memory.resolve(&spec);
        Ok(
            crate::memory_package_registry::MemoryPackageRegistry::root(&spec)
                .to_string_lossy()
                .into_owned(),
        )
    }

    pub fn request(&mut self, json: &str) -> String {
        self.runtime.serve(json).to_string()
    }
}

#[wasm_bindgen]
pub fn inspect_font(bytes: Vec<u8>) -> Result<JsValue, JsValue> {
    let metadata = crate::inspect_font(bytes).map_err(|err| JsValue::from_str(&err.to_string()))?;
    metadata
        .serialize(&serde_wasm_bindgen::Serializer::new().serialize_maps_as_objects(true))
        .map_err(Into::into)
}
