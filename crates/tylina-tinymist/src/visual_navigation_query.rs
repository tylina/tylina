use std::{collections::HashSet, path::Path};

use tinymist_std::typst::TypstDocument;
use typst::syntax::{FileId, LinkedNode};

use crate::{
    CompiledMappingSnapshot, SourceMappingError,
    document::document_visual_text_path_is_transparent,
    rendered::{
        nearest_rendered_block_raw_line_caret, rendered_block_raw_adjacent_line,
        rendered_caret_positions_for_source_offset, rendered_text_path_stays_on_adjacent_rows,
        visual_navigation_hit,
    },
    types::{
        DocumentTargetContext, DocumentTargetDirection, DocumentTargetIntent, DocumentTargetKind,
        DocumentVisualNavigationGranularity, DocumentVisualTarget, PagePoint, RenderedPositionKind,
        RenderedVisualNavigationOrigin,
    },
};

impl CompiledMappingSnapshot {
    #[allow(clippy::too_many_arguments)]
    pub fn document_target_for_visual_navigation(
        &self,
        file_path: impl AsRef<Path>,
        source_offset: usize,
        direction: DocumentTargetDirection,
        granularity: DocumentVisualNavigationGranularity,
        origin: Option<RenderedVisualNavigationOrigin>,
        preferred_x: Option<f64>,
        allowed_file_paths: Option<&[String]>,
        context: Option<DocumentTargetContext>,
    ) -> Result<Option<DocumentVisualTarget>, SourceMappingError> {
        let world = self.artifact.world();
        let source = world
            .source_by_path(file_path.as_ref())
            .map_err(|err| SourceMappingError::new(format!("failed to resolve source: {err}")))?;
        let document = self.paged_document()?;
        let rendered_document = TypstDocument::Paged(document.clone());
        let origin = origin
            .or_else(|| {
                rendered_caret_positions_for_source_offset(
                    &rendered_document,
                    &source,
                    source_offset,
                )
                .into_iter()
                .next()
                .map(RenderedVisualNavigationOrigin::from)
            })
            .ok_or_else(|| SourceMappingError::new("source offset has no rendered origin"))?;
        let allowed_source_ids = allowed_file_paths.map(|paths| {
            paths
                .iter()
                .filter_map(|path| world.source_by_path(Path::new(path)).ok())
                .map(|source| source.id())
                .collect::<HashSet<FileId>>()
        });

        if granularity == DocumentVisualNavigationGranularity::Character
            && let Some(result) = self.block_raw_visual_navigation_target(
                &rendered_document,
                &source,
                source_offset,
                direction,
                origin,
                preferred_x,
                context,
            )?
        {
            return Ok(Some(result));
        }

        let mut clamped_to_origin_line = false;
        let hit = visual_navigation_hit(
            world,
            &rendered_document,
            origin,
            preferred_x,
            direction,
            granularity,
            allowed_source_ids.as_ref(),
        )
        .or_else(|| {
            let boundary_direction =
                match (granularity, direction, context.and_then(|it| it.intent)) {
                    (
                        DocumentVisualNavigationGranularity::Character,
                        DocumentTargetDirection::Up,
                        Some(DocumentTargetIntent::Select),
                    ) => DocumentTargetDirection::Left,
                    (
                        DocumentVisualNavigationGranularity::Character,
                        DocumentTargetDirection::Down,
                        Some(DocumentTargetIntent::Select),
                    ) => DocumentTargetDirection::Right,
                    _ => return None,
                };
            visual_navigation_hit(
                world,
                &rendered_document,
                origin,
                preferred_x,
                boundary_direction,
                DocumentVisualNavigationGranularity::VisualLine,
                allowed_source_ids.as_ref(),
            )
            .map(|mut hit| {
                clamped_to_origin_line = true;
                hit.preferred_x = preferred_x.filter(|x| x.is_finite()).unwrap_or(origin.x);
                hit
            })
        });
        let Some(hit) = hit else {
            return Ok(None);
        };
        let Some(range) = self.source_range_for_span_offsets(hit.start, hit.end)? else {
            return Ok(None);
        };
        let target_offset = if hit.use_end {
            range.end.offset
        } else {
            range.start.offset
        };
        let source_file_path = self.path_for_id(source.id())?;
        if range.file_path != source_file_path {
            return Ok(None);
        }
        let root = LinkedNode::new(source.root());
        if granularity == DocumentVisualNavigationGranularity::Character {
            if !document_visual_text_path_is_transparent(
                &source,
                &root,
                source_offset,
                target_offset,
                direction,
            ) {
                return Ok(None);
            }
            if !clamped_to_origin_line
                && !rendered_text_path_stays_on_adjacent_rows(
                    &rendered_document,
                    &source,
                    source_offset,
                    target_offset,
                    hit.origin_position,
                    hit.position,
                )
            {
                return Ok(None);
            }
        }
        let Some(target) = self.document_target_for_source_offset_with_context(
            &range.file_path,
            target_offset,
            context,
        )?
        else {
            return Ok(None);
        };
        if granularity == DocumentVisualNavigationGranularity::Character
            && target.kind != DocumentTargetKind::Text
        {
            return Ok(None);
        }
        let mut position = hit.position;
        position.kind = RenderedPositionKind::Text;

        Ok(Some(DocumentVisualTarget {
            target,
            position,
            preferred_x: hit.preferred_x,
        }))
    }

    #[allow(clippy::too_many_arguments)]
    fn block_raw_visual_navigation_target(
        &self,
        document: &TypstDocument,
        source: &typst::syntax::Source,
        source_offset: usize,
        direction: DocumentTargetDirection,
        origin: RenderedVisualNavigationOrigin,
        preferred_x: Option<f64>,
        context: Option<DocumentTargetContext>,
    ) -> Result<Option<DocumentVisualTarget>, SourceMappingError> {
        let Some(line) =
            rendered_block_raw_adjacent_line(document, source, source_offset, direction)
        else {
            return Ok(None);
        };
        let retained_x = preferred_x.filter(|x| x.is_finite()).unwrap_or(origin.x);
        let file_path = self.path_for_id(source.id())?;
        let (target_offset, raw_position) =
            nearest_rendered_block_raw_line_caret(document, source, &line, retained_x)
                .unwrap_or((line.source_range.start, line.position));
        let Some(target) = self.document_target_for_source_offset_with_context(
            &file_path,
            target_offset,
            context,
        )?
        else {
            return Ok(None);
        };
        if target.kind != DocumentTargetKind::Text {
            return Ok(None);
        }
        let position = closest_line_caret_position(
            rendered_caret_positions_for_source_offset(document, source, target_offset),
            line.position,
            retained_x,
        )
        .unwrap_or(raw_position);

        Ok(Some(DocumentVisualTarget {
            target,
            position,
            preferred_x: retained_x,
        }))
    }
}

fn closest_line_caret_position(
    positions: Vec<PagePoint>,
    line_start: PagePoint,
    preferred_x: f64,
) -> Option<PagePoint> {
    positions
        .into_iter()
        .filter(|position| {
            position.kind == RenderedPositionKind::Text
                && position.page_index == line_start.page_index
        })
        .min_by(|left, right| {
            caret_distance(*left, line_start, preferred_x).total_cmp(&caret_distance(
                *right,
                line_start,
                preferred_x,
            ))
        })
}

fn caret_distance(position: PagePoint, line_start: PagePoint, preferred_x: f64) -> f64 {
    let vertical = position.y - line_start.y;
    let horizontal = position.x - preferred_x;
    vertical * vertical * 16.0 + horizontal * horizontal
}
