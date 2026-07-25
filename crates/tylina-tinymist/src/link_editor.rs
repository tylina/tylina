use std::{ops::Range, path::Path};

use serde::{Deserialize, Serialize};
use typst::{
    foundations::{Content, NativeElement, Repr},
    introspection::Introspector,
    model::{Destination, LinkElem, LinkTarget, Url},
    syntax::{LinkedNode, Source, SyntaxKind, ast, ast::AstNode, is_valid_label_literal_id},
};

use crate::{
    CompiledMappingSnapshot, SourceEditPlan, SourceMappingError, SourceRange, path_for_id,
    position_for_offset, source_range_with_leading_code_marker,
};

const MAX_LINK_TITLE_BYTES: usize = 100_000;

#[derive(Debug, Clone, Copy, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum LinkEditorDestinationKind {
    Url,
    Label,
}

#[derive(Debug, Clone, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LinkEditorModel {
    pub destination_kind: LinkEditorDestinationKind,
    pub destination: String,
    pub title: String,
}

#[derive(Debug, Clone, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LinkEditorInspection {
    pub model: LinkEditorModel,
    pub range: SourceRange,
}

#[derive(Clone)]
struct LinkSourceTarget {
    model: LinkEditorModel,
    wrapper_range: Range<usize>,
    destination_range: Range<usize>,
    title_range: Range<usize>,
}

impl CompiledMappingSnapshot {
    pub fn inspect_link_for_source_range(
        &self,
        file_path: impl AsRef<Path>,
        start_offset: usize,
        end_offset: usize,
    ) -> Result<Option<LinkEditorInspection>, SourceMappingError> {
        let file_path = file_path.as_ref();
        let world = self.artifact.world();
        let source = world
            .source_by_path(file_path)
            .map_err(|err| SourceMappingError::new(format!("failed to resolve source: {err}")))?;
        validate_range(source.text(), start_offset, end_offset)?;
        let resolved_path = path_for_id(world, source.id())?;
        let document = self.success_document()?;
        let Some(target) =
            find_link_source_target(&source, document.introspector(), start_offset, end_offset)
        else {
            return Ok(None);
        };

        Ok(Some(LinkEditorInspection {
            model: target.model,
            range: SourceRange {
                file_path: resolved_path.clone(),
                start: position_for_offset(&source, &resolved_path, target.wrapper_range.start)?,
                end: position_for_offset(&source, &resolved_path, target.wrapper_range.end)?,
            },
        }))
    }

    pub fn prepare_link_edit(
        &self,
        file_path: impl AsRef<Path>,
        start_offset: usize,
        end_offset: usize,
        model: &LinkEditorModel,
    ) -> Result<SourceEditPlan, SourceMappingError> {
        let file_path = file_path.as_ref();
        let world = self.artifact.world();
        let source = world
            .source_by_path(file_path)
            .map_err(|err| SourceMappingError::new(format!("failed to resolve source: {err}")))?;
        validate_range(source.text(), start_offset, end_offset)?;
        validate_model(model)?;
        let document = self.success_document()?;
        let target =
            find_link_source_target(&source, document.introspector(), start_offset, end_offset)
                .ok_or_else(|| {
                    SourceMappingError::new("the selected link is not directly editable")
                })?;
        if model.destination_kind != target.model.destination_kind {
            return Err(SourceMappingError::new(
                "the edited link destination kind does not match the inspected link",
            ));
        }

        let destination_source = create_destination_source(model)?;
        let (replacement, title_end_byte) =
            rewrite_link_source(source.text(), &target, &destination_source, &model.title)?;
        let validated_title_end = validate_replacement_shape(&replacement, &model.title)?;
        if title_end_byte != validated_title_end {
            return Err(SourceMappingError::new(
                "the edited link title does not preserve the link content block",
            ));
        }

        Ok(SourceEditPlan {
            selection_offset: Some(replacement[..title_end_byte].encode_utf16().count()),
            replacement,
            blank_preview_source: None,
            trailing_separator: None,
            replace_start_offset: Some(target.wrapper_range.start),
            replace_end_offset: Some(target.wrapper_range.end),
            document_input_state: None,
        })
    }
}

fn find_link_source_target(
    source: &Source,
    introspector: &dyn Introspector,
    start_offset: usize,
    end_offset: usize,
) -> Option<LinkSourceTarget> {
    let mut candidates = introspector
        .query(&LinkElem::ELEM.select())
        .iter()
        .filter_map(Content::to_packed::<LinkElem>)
        .filter_map(|link| link_source_target(source, &link))
        .filter(|target| range_matches_selection(&target.wrapper_range, start_offset, end_offset))
        .collect::<Vec<_>>();
    candidates.sort_by_key(|target| target.wrapper_range.len());
    candidates.into_iter().next()
}

fn link_source_target(
    source: &Source,
    link: &typst::foundations::Packed<LinkElem>,
) -> Option<LinkSourceTarget> {
    if link.span().id() != Some(source.id()) {
        return None;
    }
    let call = source.find(link.span())?;
    if call.kind() != SyntaxKind::FuncCall {
        return None;
    }
    let wrapper_range = source_range_with_leading_code_marker(source.text(), call.range());
    let args = call.get().cast::<ast::FuncCall>()?.args();
    let mut positional = args.items().filter_map(|arg| match arg {
        ast::Arg::Pos(expr) => Some(expr),
        ast::Arg::Named(_) | ast::Arg::Spread(_) => None,
    });
    let destination = positional.next()?;
    let body = positional.next()?;
    let destination_node = source.find(destination.span())?;
    let body_node = source.find(body.span())?;
    if body_node.kind() != SyntaxKind::ContentBlock {
        return None;
    }
    let title_node = body_node
        .children()
        .find(|child| child.kind() == SyntaxKind::Markup)?;
    let compiled_body = source.find(link.body.span())?;
    if compiled_body.range() != body_node.range()
        && !range_contains(&title_node.range(), &compiled_body.range())
    {
        return None;
    }

    let (destination_kind, destination_value) = match (&link.dest, destination) {
        (LinkTarget::Dest(Destination::Url(url)), ast::Expr::Str(value))
            if value.get().as_str() == url.as_str() =>
        {
            (LinkEditorDestinationKind::Url, url.as_str().to_owned())
        }
        (LinkTarget::Label(label), ast::Expr::Label(value))
            if value.get() == label.resolve().as_str() =>
        {
            (
                LinkEditorDestinationKind::Label,
                label.resolve().as_str().to_owned(),
            )
        }
        _ => return None,
    };

    Some(LinkSourceTarget {
        model: LinkEditorModel {
            destination_kind,
            destination: destination_value,
            title: source.text().get(title_node.range())?.to_owned(),
        },
        wrapper_range,
        destination_range: destination_node.range(),
        title_range: title_node.range(),
    })
}

fn create_destination_source(model: &LinkEditorModel) -> Result<String, SourceMappingError> {
    match model.destination_kind {
        LinkEditorDestinationKind::Url => {
            Url::new(model.destination.clone())
                .map_err(|err| SourceMappingError::new(err.to_string()))?;
            Ok(model.destination.as_str().repr().to_string())
        }
        LinkEditorDestinationKind::Label => {
            if model.destination.is_empty() {
                return Err(SourceMappingError::new("link label must not be empty"));
            }
            Ok(if is_valid_label_literal_id(&model.destination) {
                format!("<{}>", model.destination)
            } else {
                format!("label({})", model.destination.as_str().repr())
            })
        }
    }
}

fn rewrite_link_source(
    source: &str,
    target: &LinkSourceTarget,
    destination: &str,
    title: &str,
) -> Result<(String, usize), SourceMappingError> {
    let wrapper = source
        .get(target.wrapper_range.clone())
        .ok_or_else(|| SourceMappingError::new("the link source range is invalid"))?;
    let destination_range = relative_range(&target.wrapper_range, &target.destination_range)?;
    let title_range = relative_range(&target.wrapper_range, &target.title_range)?;
    if destination_range.end > title_range.start {
        return Err(SourceMappingError::new("the link field ranges overlap"));
    }

    let mut replacement = String::with_capacity(
        wrapper.len() - destination_range.len() - title_range.len()
            + destination.len()
            + title.len(),
    );
    replacement.push_str(&wrapper[..destination_range.start]);
    replacement.push_str(destination);
    replacement.push_str(&wrapper[destination_range.end..title_range.start]);
    replacement.push_str(title);
    let title_end = replacement.len();
    replacement.push_str(&wrapper[title_range.end..]);
    Ok((replacement, title_end))
}

fn validate_replacement_shape(
    replacement: &str,
    expected_title: &str,
) -> Result<usize, SourceMappingError> {
    let source = Source::detached(replacement);
    let root = LinkedNode::new(source.root());
    let call = find_descendant(&root, SyntaxKind::FuncCall)
        .ok_or_else(|| SourceMappingError::new("the edited link is not a function call"))?;
    let wrapper = source_range_with_leading_code_marker(replacement, call.range());
    if wrapper != (0..replacement.len()) {
        return Err(SourceMappingError::new(
            "the edited link contains source outside its call",
        ));
    }
    let args = call
        .children()
        .find(|child| child.kind() == SyntaxKind::Args)
        .ok_or_else(|| SourceMappingError::new("the edited link has no argument list"))?;
    let block = find_descendant(&args, SyntaxKind::ContentBlock)
        .ok_or_else(|| SourceMappingError::new("the edited link has no title content block"))?;
    let title = block
        .children()
        .find(|child| child.kind() == SyntaxKind::Markup)
        .ok_or_else(|| SourceMappingError::new("the edited link title is not markup"))?;
    if replacement.get(title.range()) != Some(expected_title) {
        return Err(SourceMappingError::new(
            "the edited link title is not a stable markup range",
        ));
    }
    Ok(title.range().end)
}

fn find_descendant<'a>(node: &LinkedNode<'a>, kind: SyntaxKind) -> Option<LinkedNode<'a>> {
    for child in node.children() {
        if child.kind() == kind {
            return Some(child);
        }
        if let Some(found) = find_descendant(&child, kind) {
            return Some(found);
        }
    }
    None
}

fn relative_range(
    outer: &Range<usize>,
    inner: &Range<usize>,
) -> Result<Range<usize>, SourceMappingError> {
    if !range_contains(outer, inner) {
        return Err(SourceMappingError::new(
            "the link field range is outside the link",
        ));
    }
    Ok(inner.start - outer.start..inner.end - outer.start)
}

fn range_contains(outer: &Range<usize>, inner: &Range<usize>) -> bool {
    outer.start <= inner.start && inner.end <= outer.end
}

fn range_matches_selection(range: &Range<usize>, start: usize, end: usize) -> bool {
    if start == end {
        start >= range.start && start < range.end
    } else {
        start < range.end && end > range.start
    }
}

fn validate_range(source: &str, start: usize, end: usize) -> Result<(), SourceMappingError> {
    if start > end
        || end > source.len()
        || !source.is_char_boundary(start)
        || !source.is_char_boundary(end)
    {
        return Err(SourceMappingError::new(
            "link editor range is not a valid UTF-8 source range",
        ));
    }
    Ok(())
}

fn validate_model(model: &LinkEditorModel) -> Result<(), SourceMappingError> {
    if model.title.len() > MAX_LINK_TITLE_BYTES {
        return Err(SourceMappingError::new("link title is too large"));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{MemoryWorkspace, TinymistSourceMapper};

    const MAIN_FILE: &str = "/workspace/main.typ";

    #[test]
    fn inspects_and_rewrites_a_compiled_direct_link_without_replacing_its_callee() {
        let source = "#let jump = link\nRead #jump(\"https://example.com\")[*Example* now].";
        let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
        let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
        let offset = source.find("Example").unwrap();
        let inspection = snapshot
            .inspect_link_for_source_range(MAIN_FILE, offset, offset)
            .expect("inspection should run")
            .expect("link should be editable");

        assert_eq!(
            inspection.model,
            LinkEditorModel {
                destination_kind: LinkEditorDestinationKind::Url,
                destination: "https://example.com".into(),
                title: "*Example* now".into(),
            }
        );
        assert_eq!(
            snapshot
                .inspect_link_for_source_range(
                    MAIN_FILE,
                    source.find("].").unwrap() + 1,
                    source.find("].").unwrap() + 1,
                )
                .unwrap(),
            None,
            "a caret after the wrapper must not retain the link editor"
        );

        let plan = snapshot
            .prepare_link_edit(
                MAIN_FILE,
                offset,
                offset,
                &LinkEditorModel {
                    destination_kind: LinkEditorDestinationKind::Url,
                    destination: "https://typst.app/docs".into(),
                    title: "Typst _docs_".into(),
                },
            )
            .expect("link edit should be planned");
        assert_eq!(
            plan.replacement,
            "#jump(\"https://typst.app/docs\")[Typst _docs_]"
        );
        assert_eq!(
            &source[plan.replace_start_offset.unwrap()..plan.replace_end_offset.unwrap()],
            "#jump(\"https://example.com\")[*Example* now]"
        );
    }

    #[test]
    fn refuses_generated_destinations_and_titles_that_escape_the_content_block() {
        let source = "#let dest = \"https://example.com\"\n#link(dest)[Example]";
        let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
        let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
        let offset = source.find("Example").unwrap();
        assert_eq!(
            snapshot
                .inspect_link_for_source_range(MAIN_FILE, offset, offset)
                .unwrap(),
            None
        );

        let direct_source = "#link(\"https://example.com\")[Example]";
        let workspace =
            MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, direct_source);
        let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
        let offset = direct_source.find("Example").unwrap();
        let error = snapshot
            .prepare_link_edit(
                MAIN_FILE,
                offset,
                offset,
                &LinkEditorModel {
                    destination_kind: LinkEditorDestinationKind::Url,
                    destination: "https://example.com".into(),
                    title: "broken] outside".into(),
                },
            )
            .expect_err("escaping the content block must be rejected");
        assert!(!error.to_string().is_empty());
    }

    #[test]
    fn preserves_the_link_title_as_editable_typst_source() {
        let source = r#"#link("https://example.com")[\ github.com\/aburousan\/hilbert\-editor]"#;
        let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
        let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
        let offset = source.find("github").unwrap();
        let inspection = snapshot
            .inspect_link_for_source_range(MAIN_FILE, offset, offset)
            .unwrap()
            .expect("plain link should be editable");

        assert_eq!(
            inspection.model.title,
            r#"\ github.com\/aburousan\/hilbert\-editor"#
        );
    }
}
