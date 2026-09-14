use std::io::{self, Write};

use serde::Serialize;
use serde_json::Value as JsonValue;
use typst::{
    World,
    comemo::Track,
    engine::Sink,
    foundations::{Context, Scope, StyleChain},
    routines::SpanMode,
    syntax::{FileId, RangeMapper, RootedPath, Span, SyntaxMode, VirtualPath},
};
use typst_eval::eval_string;

use crate::{CompiledMappingSnapshot, SourceMappingError};

const MAX_EXPRESSION_BYTES: usize = 64 * 1024;
const MAX_RESULT_JSON_BYTES: usize = 512 * 1024;
const MAX_DIAGNOSTICS: usize = 32;
const MAX_DIAGNOSTIC_BYTES: usize = 4 * 1024;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentEvaluation {
    pub value: JsonValue,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub warnings: Vec<String>,
}

impl CompiledMappingSnapshot {
    /// Evaluate Typst code against the current compiled document, matching
    /// `typst eval --in` semantics while retaining the active compiler world.
    pub fn evaluate_expression(
        &self,
        expression: &str,
    ) -> Result<DocumentEvaluation, SourceMappingError> {
        if expression.len() > MAX_EXPRESSION_BYTES {
            return Err(SourceMappingError::new(format!(
                "Typst expression exceeds the {MAX_EXPRESSION_BYTES}-byte limit"
            )));
        }

        let document = self.success_document()?;
        let world = self.artifact.world();
        let library = world.library();
        let mut sink = Sink::new();
        let expression_id = FileId::new(RootedPath::new(
            world.main().root().clone(),
            VirtualPath::new("<input-expression>").expect("static expression path is valid"),
        ));
        let mapper = RangeMapper::new(Some(0..expression.len())).map_err(|error| {
            SourceMappingError::new(format!("failed to map Typst expression: {error}"))
        })?;
        let value = eval_string(
            (world as &dyn World).track(),
            library,
            sink.track_mut(),
            document.introspector().track(),
            Context::new(None, Some(StyleChain::new(&library.styles))).track(),
            expression,
            SpanMode::Mapped {
                id: expression_id,
                mapper: &mapper,
                mapper_error_span: Span::detached(),
            },
            SyntaxMode::Code,
            Scope::default(),
        )
        .map_err(|diagnostics| {
            SourceMappingError::new(format_diagnostics(
                "failed to evaluate Typst expression",
                &diagnostics,
            ))
        })?;

        let value = serialize_bounded_json(&value)?;
        let warnings = sink
            .warnings()
            .iter()
            .take(MAX_DIAGNOSTICS)
            .map(|diagnostic| bounded_text(&diagnostic.message, MAX_DIAGNOSTIC_BYTES))
            .collect();

        Ok(DocumentEvaluation { value, warnings })
    }
}

fn serialize_bounded_json(value: &impl Serialize) -> Result<JsonValue, SourceMappingError> {
    let mut writer = BoundedWriter::new(MAX_RESULT_JSON_BYTES);
    if let Err(error) = serde_json::to_writer(&mut writer, value) {
        if writer.exceeded {
            return Err(SourceMappingError::new(format!(
                "Typst evaluation result exceeds the {MAX_RESULT_JSON_BYTES}-byte JSON limit"
            )));
        }
        return Err(SourceMappingError::new(format!(
            "failed to serialize Typst evaluation result: {error}"
        )));
    }
    serde_json::from_slice(&writer.bytes).map_err(|error| {
        SourceMappingError::new(format!("failed to decode Typst evaluation result: {error}"))
    })
}

fn format_diagnostics(prefix: &str, diagnostics: &[typst::diag::SourceDiagnostic]) -> String {
    let messages = diagnostics
        .iter()
        .take(MAX_DIAGNOSTICS)
        .map(|diagnostic| bounded_text(&diagnostic.message, MAX_DIAGNOSTIC_BYTES))
        .collect::<Vec<_>>()
        .join("; ");
    if messages.is_empty() {
        prefix.to_owned()
    } else {
        format!("{prefix}: {messages}")
    }
}
fn bounded_text(value: &str, max_bytes: usize) -> String {
    if value.len() <= max_bytes {
        return value.to_owned();
    }
    let suffix = "…";
    let mut end = max_bytes.saturating_sub(suffix.len());
    while end > 0 && !value.is_char_boundary(end) {
        end -= 1;
    }
    format!("{}{suffix}", &value[..end])
}

struct BoundedWriter {
    bytes: Vec<u8>,
    limit: usize,
    exceeded: bool,
}

impl BoundedWriter {
    fn new(limit: usize) -> Self {
        Self {
            bytes: Vec::with_capacity(limit.min(8 * 1024)),
            limit,
            exceeded: false,
        }
    }
}

impl Write for BoundedWriter {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        if bytes.len() > self.limit.saturating_sub(self.bytes.len()) {
            self.exceeded = true;
            return Err(io::Error::other("bounded JSON output exceeded"));
        }
        self.bytes.extend_from_slice(bytes);
        Ok(bytes.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}
