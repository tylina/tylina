use serde_json::Value;
use std::sync::Arc;

use crate::{
    SourceMappingError,
    query_runtime::{ServeSession, run_request, run_serve_request},
    sidecar_protocol::{ServeRequest, ServeResponse, SidecarRequest},
};

/// Stateful document intelligence shared by the native sidecar and browser Worker.
/// Transport framing and process lifecycle belong to the caller.
#[derive(Default)]
pub struct CompilerRuntime {
    session: ServeSession,
    environment: Option<crate::CompilerEnvironment>,
    missing_files: crate::world::WorkspaceFileRequests,
}

impl CompilerRuntime {
    pub fn with_environment(environment: crate::CompilerEnvironment) -> Self {
        Self {
            session: ServeSession::default(),
            environment: Some(environment),
            missing_files: Arc::default(),
        }
    }

    pub fn set_environment(&mut self, environment: crate::CompilerEnvironment) {
        self.environment = Some(environment);
        self.session = ServeSession::default();
        self.missing_files.lock().unwrap().clear();
    }

    pub fn request(&mut self, json: &str) -> Result<Value, SourceMappingError> {
        let mut request: SidecarRequest =
            serde_json::from_str(json).map_err(|err| SourceMappingError::new(err.to_string()))?;
        request.workspace.environment = self.environment.clone();
        self.prepare_file_resolution(&mut request.workspace);
        let response = run_request(request);
        let missing = self.take_missing_files();
        if !missing.is_empty() {
            let response = match response {
                Ok(result) => serde_json::json!({ "result": result }),
                Err(error) => serde_json::json!({ "error": error.to_string() }),
            };
            return Ok(
                serde_json::json!({ "workspaceFilesRequired": missing, "response": response }),
            );
        }
        serde_json::to_value(response.map_err(|err| SourceMappingError::new(err.to_string()))?)
            .map_err(|err| SourceMappingError::new(err.to_string()))
    }

    pub fn serve(&mut self, json: &str) -> Value {
        let response = match serde_json::from_str::<ServeRequest>(json) {
            Ok(mut request) => {
                request.workspace.environment = self.environment.clone();
                self.prepare_file_resolution(&mut request.workspace);
                run_serve_request(&mut self.session, request)
            }
            Err(err) => ServeResponse::Error {
                id: Value::Null,
                error: format!("failed to parse sidecar request: {err}"),
            },
        };
        let response =
            serde_json::to_value(response).expect("query responses must be JSON serializable");
        let missing = self.take_missing_files();
        if missing.is_empty() {
            response
        } else {
            // A failed world may cache a missing file. Retrying the same snapshot must
            // report its dependencies again rather than silently reuse that failure.
            self.session = ServeSession::default();
            serde_json::json!({ "id": response["id"], "result": {
                "workspaceFilesRequired": missing, "response": response,
            } })
        }
    }

    fn prepare_file_resolution(&self, workspace: &mut crate::sidecar_protocol::WorkspaceInput) {
        self.missing_files.lock().unwrap().clear();
        if workspace.resolve_workspace_files {
            workspace.missing_files = Some(self.missing_files.clone());
        }
    }

    fn take_missing_files(&self) -> Vec<String> {
        std::mem::take(&mut *self.missing_files.lock().unwrap())
            .into_iter()
            .collect()
    }
}
