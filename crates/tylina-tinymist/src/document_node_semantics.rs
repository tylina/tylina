use std::{collections::BTreeMap, path::Path};

use typst::{
    foundations::{Content, NativeElement},
    model::{FigureElem, TableElem},
    syntax::Source,
};

use crate::{
    CompiledMappingSnapshot, DocumentNode, DocumentNodeKind, SourceMappingError,
    document_nodes::{SemanticDocumentNodeRange, document_nodes_with_semantics},
    path_for_id, source_range_with_leading_code_marker,
};

impl CompiledMappingSnapshot {
    pub fn document_nodes_for_file(
        &self,
        file_path: impl AsRef<Path>,
        source_revision: usize,
    ) -> Result<Vec<DocumentNode>, SourceMappingError> {
        let world = self.artifact.world();
        let source = world
            .source_by_path(file_path.as_ref())
            .map_err(|err| SourceMappingError::new(format!("failed to resolve source: {err}")))?;
        let resolved_path = path_for_id(world, source.id())?;
        let document = self.success_document()?;
        let semantic_ranges = collect_semantic_ranges(&source, document.introspector());
        document_nodes_with_semantics(
            source.text(),
            &resolved_path,
            source_revision,
            &semantic_ranges,
        )
    }
}

fn collect_semantic_ranges(
    source: &Source,
    introspector: &dyn typst::introspection::Introspector,
) -> Vec<SemanticDocumentNodeRange> {
    let mut ranges = BTreeMap::<(usize, usize), DocumentNodeKind>::new();
    for table in introspector
        .query(&TableElem::ELEM.select())
        .iter()
        .filter_map(Content::to_packed::<TableElem>)
    {
        insert_element_range(source, table.span(), DocumentNodeKind::Table, &mut ranges);
    }
    for figure in introspector
        .query(&FigureElem::ELEM.select())
        .iter()
        .filter_map(Content::to_packed::<FigureElem>)
    {
        insert_element_range(source, figure.span(), DocumentNodeKind::Figure, &mut ranges);
    }
    ranges
        .into_iter()
        .map(|((start, end), kind)| SemanticDocumentNodeRange {
            kind,
            range: start..end,
        })
        .collect()
}

fn insert_element_range(
    source: &Source,
    span: typst::syntax::Span,
    kind: DocumentNodeKind,
    ranges: &mut BTreeMap<(usize, usize), DocumentNodeKind>,
) {
    if span.id() != Some(source.id()) {
        return;
    }
    let Some(node) = source.find(span) else {
        return;
    };
    let range = source_range_with_leading_code_marker(source.text(), node.range());
    if range.start >= range.end || range.end > source.text().len() {
        return;
    }
    ranges
        .entry((range.start, range.end))
        .and_modify(|existing| {
            if kind == DocumentNodeKind::Figure {
                *existing = kind;
            }
        })
        .or_insert(kind);
}
