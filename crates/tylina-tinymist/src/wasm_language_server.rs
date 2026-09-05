use tinymist::web::TinymistLanguageServer;
use wasm_bindgen::prelude::*;

use crate::wasm::WasmCompiler;

/// Full upstream LSP in the same WASM module as the document compiler.
/// Both use the same verified font catalog and package archive implementation.
#[wasm_bindgen]
pub struct WasmLanguageServer {
    server: TinymistLanguageServer,
}

#[wasm_bindgen]
impl WasmLanguageServer {
    #[wasm_bindgen(constructor)]
    pub fn new(options: JsValue) -> Result<Self, JsValue> {
        Ok(Self {
            server: TinymistLanguageServer::new(options)?,
        })
    }

    pub fn set_fonts(&mut self, compiler: &WasmCompiler) -> Result<(), JsValue> {
        self.server.set_fonts(compiler.environment.fonts.clone())
    }

    pub fn sync_packages(&mut self, compiler: &WasmCompiler) -> Result<(), JsValue> {
        self.server
            .update_filesystem(compiler.environment.packages.sync_changeset())
    }

    pub fn request(&mut self, method: String, params: JsValue) -> JsValue {
        self.server.on_request(method, params)
    }

    pub fn notify(&mut self, method: String, params: JsValue) {
        self.server.on_notification(method, params);
    }

    pub fn response(&mut self, response: JsValue) {
        self.server.on_response(response);
    }

    pub fn event(&mut self, id: u32) {
        self.server.on_event(id);
    }
}
