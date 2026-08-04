use std::path::Path;

use typst::syntax::LinkedNode;

use super::document_point_target_for_source_range;
use crate::{
    CompiledMappingSnapshot, DocumentHitTarget, PageHit, RenderedHitResolutionMode,
    SourceMappingError,
};

impl CompiledMappingSnapshot {
    pub fn document_target_for_hit(
        &self,
        hit: PageHit,
        mode: RenderedHitResolutionMode,
        allowed_file_paths: Option<&[String]>,
    ) -> Result<Option<DocumentHitTarget>, SourceMappingError> {
        let hit_range = match mode {
            RenderedHitResolutionMode::Exact => {
                self.resolve_source_range_at_point_in_files(hit, allowed_file_paths)?
            }
            RenderedHitResolutionMode::Nearest => {
                self.resolve_nearest_source_range_at_point_in_files(hit, allowed_file_paths)?
            }
        };
        let Some(hit_range) = hit_range else {
            return Ok(None);
        };

        let world = self.artifact.world();
        let source = world
            .source_by_path(Path::new(&hit_range.file_path))
            .map_err(|err| SourceMappingError::new(format!("failed to resolve source: {err}")))?;
        let Some(doc) = self.artifact.success_doc() else {
            return Err(SourceMappingError::new("compiled artifact has no document"));
        };
        let rendered_coverage =
            self.rendered_source_coverage_for_page(&doc, &source, hit.page_index);
        let root = LinkedNode::new(source.root());
        let target = document_point_target_for_source_range(
            &source,
            &hit_range.file_path,
            &doc,
            &rendered_coverage,
            &root,
            hit_range.start.offset..hit_range.end.offset,
        )?;
        let Some(target) = target else {
            return Ok(None);
        };

        Ok(Some(DocumentHitTarget {
            hit_range,
            target: self.promote_semantically_rendered_document_target(target)?,
        }))
    }
}
