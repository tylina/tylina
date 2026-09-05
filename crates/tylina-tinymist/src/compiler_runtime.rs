use serde_json::Value;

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
}

impl CompilerRuntime {
    pub fn with_environment(environment: crate::CompilerEnvironment) -> Self {
        Self {
            session: ServeSession::default(),
            environment: Some(environment),
        }
    }

    pub fn set_environment(&mut self, environment: crate::CompilerEnvironment) {
        self.environment = Some(environment);
        self.session = ServeSession::default();
    }

    pub fn request(&mut self, json: &str) -> Result<Value, SourceMappingError> {
        let mut request: SidecarRequest =
            serde_json::from_str(json).map_err(|err| SourceMappingError::new(err.to_string()))?;
        request.workspace.environment = self.environment.clone();
        let response =
            run_request(request).map_err(|err| SourceMappingError::new(err.to_string()))?;
        serde_json::to_value(response).map_err(|err| SourceMappingError::new(err.to_string()))
    }

    pub fn serve(&mut self, json: &str) -> Value {
        let response = match serde_json::from_str::<ServeRequest>(json) {
            Ok(mut request) => {
                request.workspace.environment = self.environment.clone();
                run_serve_request(&mut self.session, request)
            }
            Err(err) => ServeResponse::Error {
                id: Value::Null,
                error: format!("failed to parse sidecar request: {err}"),
            },
        };
        serde_json::to_value(response).expect("query responses must be JSON serializable")
    }
}
