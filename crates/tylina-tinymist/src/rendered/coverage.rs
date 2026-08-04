use std::ops::Range;

use tinymist_std::typst::TypstDocument;
use typst::{
    layout::{Frame, FrameItem},
    syntax::{FileId, Source, Span},
    visualize::Geometry,
};

/// Source ranges that the compiled document proves have rendered output.
///
/// Building this index walks the frame tree once. Queries then use prefix maxima
/// over source-ordered ranges instead of rescanning every page for each syntax
/// node being classified.
pub(crate) struct RenderedSourceCoverage {
    exact: SourceRangeCoverage,
    containing: SourceRangeCoverage,
    pages: Vec<PageSourceCoverage>,
}

impl RenderedSourceCoverage {
    pub(crate) fn new(document: &TypstDocument, source: &Source) -> Self {
        let mut exact_ranges = Vec::new();
        let mut containing_ranges = Vec::new();
        let mut pages = Vec::new();
        if let TypstDocument::Paged(paged_doc) = document {
            for page in paged_doc.pages() {
                let (page_exact_ranges, page_containing_ranges) =
                    collect_page_source_ranges(&page.frame, source);
                exact_ranges.extend(page_exact_ranges.iter().cloned());
                containing_ranges.extend(page_containing_ranges.iter().cloned());
                pages.push(PageSourceCoverage::new(
                    page_exact_ranges,
                    page_containing_ranges,
                ));
            }
        }

        Self {
            exact: SourceRangeCoverage::new(exact_ranges),
            containing: SourceRangeCoverage::new(containing_ranges),
            pages,
        }
    }

    pub(crate) fn new_for_page(
        document: &TypstDocument,
        source: &Source,
        page_index: usize,
    ) -> Self {
        let Some(page) = (match document {
            TypstDocument::Paged(paged_doc) => paged_doc.pages().get(page_index),
            _ => None,
        }) else {
            return Self {
                exact: SourceRangeCoverage::new(Vec::new()),
                containing: SourceRangeCoverage::new(Vec::new()),
                pages: Vec::new(),
            };
        };
        let (exact_ranges, containing_ranges) = collect_page_source_ranges(&page.frame, source);
        Self {
            exact: SourceRangeCoverage::new(exact_ranges.clone()),
            containing: SourceRangeCoverage::new(containing_ranges.clone()),
            pages: vec![PageSourceCoverage::new(exact_ranges, containing_ranges)],
        }
    }

    pub(crate) fn has_exact_output(&self, range: &Range<usize>) -> bool {
        self.exact.intersects(range)
    }

    pub(crate) fn has_containing_output(&self, range: &Range<usize>) -> bool {
        self.has_exact_output(range) || self.containing.contains(range)
    }

    pub(crate) fn page_filter(&self, range: &Range<usize>) -> Option<(usize, usize)> {
        let mut matching_pages =
            self.pages
                .iter()
                .enumerate()
                .filter_map(|(page_index, coverage)| {
                    coverage.has_output_for(range).then_some(page_index)
                });
        let first_page = matching_pages.next()?;
        let last_page = matching_pages.last().unwrap_or(first_page);
        Some((first_page, last_page))
    }
}

fn collect_page_source_ranges(
    frame: &Frame,
    source: &Source,
) -> (Vec<Range<usize>>, Vec<Range<usize>>) {
    let mut exact_ranges = Vec::new();
    let mut containing_ranges = Vec::new();
    collect_frame_source_ranges(
        frame,
        source.id(),
        source,
        &mut exact_ranges,
        &mut containing_ranges,
    );
    (exact_ranges, containing_ranges)
}

struct PageSourceCoverage {
    exact: Vec<Range<usize>>,
    containing: Vec<Range<usize>>,
}

impl PageSourceCoverage {
    fn new(mut exact: Vec<Range<usize>>, mut containing: Vec<Range<usize>>) -> Self {
        exact.retain(|range| range.start < range.end);
        containing.retain(|range| range.start < range.end);
        Self { exact, containing }
    }

    fn has_output_for(&self, range: &Range<usize>) -> bool {
        if range.start >= range.end {
            return false;
        }
        self.exact
            .iter()
            .any(|candidate| candidate.start < range.end && range.start < candidate.end)
            || self
                .containing
                .iter()
                .any(|candidate| candidate.start <= range.start && candidate.end >= range.end)
    }
}

fn collect_frame_source_ranges(
    frame: &Frame,
    source_id: FileId,
    source: &Source,
    exact_ranges: &mut Vec<Range<usize>>,
    containing_ranges: &mut Vec<Range<usize>>,
) {
    for &(_, ref item) in frame.items() {
        match item {
            FrameItem::Group(group) => collect_frame_source_ranges(
                &group.frame,
                source_id,
                source,
                exact_ranges,
                containing_ranges,
            ),
            FrameItem::Shape(shape, span) => {
                if matches!(shape.geometry, Geometry::Rect(_)) {
                    collect_span_source_range(
                        *span,
                        source_id,
                        source,
                        exact_ranges,
                        containing_ranges,
                    );
                }
            }
            FrameItem::Image(_, _, span) => {
                collect_span_source_range(*span, source_id, source, exact_ranges, containing_ranges)
            }
            FrameItem::Text(text) => {
                let mut last_span: Option<(Span, Range<usize>)> = None;
                for glyph in &text.glyphs {
                    let (span, span_offset) = glyph.span;
                    if span.id() != Some(source_id) {
                        continue;
                    }
                    let node_range = match &last_span {
                        Some((previous_span, previous_range)) if *previous_span == span => {
                            previous_range.clone()
                        }
                        _ => {
                            let Some(node) = source.find(span) else {
                                continue;
                            };
                            let range = node.range();
                            last_span = Some((span, range.clone()));
                            range
                        }
                    };
                    let glyph_start = node_range.start + usize::from(span_offset);
                    let glyph_end = glyph_start + glyph.range().len();
                    exact_ranges.push(glyph_start..glyph_end);
                    containing_ranges.push(node_range);
                }
            }
            _ => {}
        }
    }
}

fn collect_span_source_range(
    span: Span,
    source_id: FileId,
    source: &Source,
    exact_ranges: &mut Vec<Range<usize>>,
    containing_ranges: &mut Vec<Range<usize>>,
) {
    if span.id() != Some(source_id) {
        return;
    }
    let Some(node) = source.find(span) else {
        return;
    };
    let range = node.range();
    exact_ranges.push(range.clone());
    containing_ranges.push(range);
}

struct SourceRangeCoverage {
    ranges: Vec<Range<usize>>,
    prefix_max_end: Vec<usize>,
}

impl SourceRangeCoverage {
    fn new(mut ranges: Vec<Range<usize>>) -> Self {
        ranges.retain(|range| range.start < range.end);
        ranges.sort_by_key(|range| (range.start, range.end));
        ranges.dedup();

        let mut maximum_end = 0;
        let prefix_max_end = ranges
            .iter()
            .map(|range| {
                maximum_end = maximum_end.max(range.end);
                maximum_end
            })
            .collect();
        Self {
            ranges,
            prefix_max_end,
        }
    }

    fn intersects(&self, query: &Range<usize>) -> bool {
        if query.start >= query.end {
            return false;
        }
        let candidate_count = self.ranges.partition_point(|range| range.start < query.end);
        candidate_count > 0 && self.prefix_max_end[candidate_count - 1] > query.start
    }

    fn contains(&self, query: &Range<usize>) -> bool {
        if query.start >= query.end {
            return false;
        }
        let candidate_count = self
            .ranges
            .partition_point(|range| range.start <= query.start);
        candidate_count > 0 && self.prefix_max_end[candidate_count - 1] >= query.end
    }
}

#[cfg(test)]
mod tests {
    use super::{PageSourceCoverage, RenderedSourceCoverage, SourceRangeCoverage};

    #[test]
    fn queries_intersections_without_merging_source_gaps() {
        let coverage = SourceRangeCoverage::new(vec![10..20, 30..40, 12..16]);

        assert!(coverage.intersects(&(15..31)));
        assert!(!coverage.intersects(&(20..30)));
        assert!(!coverage.intersects(&(0..10)));
    }

    #[test]
    fn queries_containing_ranges_not_adjacent_unions() {
        let coverage = SourceRangeCoverage::new(vec![10..20, 20..30, 40..80]);

        assert!(coverage.contains(&(45..60)));
        assert!(!coverage.contains(&(15..25)));
        assert!(!coverage.contains(&(30..40)));
    }

    #[test]
    fn narrows_rendered_range_queries_to_matching_pages() {
        let coverage = RenderedSourceCoverage {
            exact: SourceRangeCoverage::new(vec![10..20, 40..50]),
            containing: SourceRangeCoverage::new(vec![8..22, 38..52]),
            pages: vec![
                PageSourceCoverage::new(vec![10..20], vec![8..22]),
                PageSourceCoverage::new(vec![40..50], vec![38..52]),
                PageSourceCoverage::new(vec![10..20], vec![8..22]),
            ],
        };

        assert_eq!(coverage.page_filter(&(12..14)), Some((0, 2)));
        assert_eq!(coverage.page_filter(&(42..44)), Some((1, 1)));
        assert_eq!(coverage.page_filter(&(25..30)), None);
    }
}
