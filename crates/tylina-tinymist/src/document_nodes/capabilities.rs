use std::ops::Range;

use typst::syntax::Source;

use crate::SourceMappingError;

use super::{build_document_nodes, find_exact_node};

#[derive(Clone, Copy)]
pub(crate) struct DocumentNodeActionCapabilities {
    pub(crate) duplicable: bool,
    pub(crate) insertable_below: bool,
}

pub(crate) fn document_node_action_capabilities(
    source: &Source,
    file_path: &str,
    range: &Range<usize>,
) -> Result<Option<DocumentNodeActionCapabilities>, SourceMappingError> {
    let (_, nodes) = build_document_nodes(source, file_path, 0, &[])?;
    Ok(
        find_exact_node(&nodes, range).map(|node| DocumentNodeActionCapabilities {
            duplicable: node.duplicable,
            insertable_below: node.insertable_below,
        }),
    )
}
