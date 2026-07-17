use std::ops::Range;

use typst::syntax::{LinkedNode, Side, Source, SyntaxKind, ast};

use crate::math::raw_literal;

#[derive(Debug)]
struct SourceRewrite {
    range: Range<usize>,
    replacement: String,
}

#[derive(Debug, Clone, Copy)]
enum NativeListKind {
    Bullet,
    Ordered { start: u64 },
}

#[derive(Debug)]
struct CmarkerList {
    kind: NativeListKind,
    items: Vec<Range<usize>>,
    nested_in_content: bool,
}

#[derive(Debug, Clone)]
struct EscapeRewrite {
    range: Range<usize>,
    replacement: String,
}

pub(super) fn normalize_cmarker_native_syntax(mut source: String) -> String {
    source = normalize_native_markup_calls(source);
    source = normalize_native_list_calls(source);
    normalize_redundant_markup_escapes(source)
}

fn normalize_redundant_markup_escapes(mut source: String) -> String {
    loop {
        let parsed = Source::detached(&source);
        let root = LinkedNode::new(parsed.root());
        let mut rewrites = Vec::new();
        collect_escape_rewrites(&root, &mut rewrites);
        rewrites.sort_by_key(|rewrite| rewrite.range.start);
        let candidate = normalize_escape_batch(source.clone(), &rewrites);
        if candidate == source {
            return source;
        }
        source = candidate;
    }
}

fn collect_escape_rewrites(node: &LinkedNode, rewrites: &mut Vec<EscapeRewrite>) {
    if node.kind() == SyntaxKind::Escape
        && let Some(escape) = node.get().cast::<ast::Escape>()
    {
        rewrites.push(EscapeRewrite {
            range: node.range(),
            replacement: escape.get().to_string(),
        });
        return;
    }
    for child in node.children() {
        collect_escape_rewrites(&child, rewrites);
    }
}

fn normalize_escape_batch(source: String, rewrites: &[EscapeRewrite]) -> String {
    if rewrites.is_empty() {
        return source;
    }
    if let Some(candidate) = apply_plain_text_escape_batch(&source, rewrites) {
        return candidate;
    }
    if rewrites.len() == 1 {
        return source;
    }

    let middle = rewrites.len() / 2;
    let source = normalize_escape_batch(source, &rewrites[middle..]);
    normalize_escape_batch(source, &rewrites[..middle])
}

fn apply_plain_text_escape_batch(source: &str, rewrites: &[EscapeRewrite]) -> Option<String> {
    let mut candidate = source.to_owned();
    for rewrite in rewrites.iter().rev() {
        candidate.replace_range(rewrite.range.clone(), &rewrite.replacement);
    }

    let parsed = Source::detached(&candidate);
    let (errors, _) = parsed.root().errors_and_warnings();
    if !errors.is_empty() {
        return None;
    }
    let root = LinkedNode::new(parsed.root());
    let mut removed_before = 0;
    for rewrite in rewrites {
        let start = rewrite.range.start.checked_sub(removed_before)?;
        let end = start.checked_add(rewrite.replacement.len())?;
        let leaf = root
            .leaf_at(start, Side::After)
            .or_else(|| root.leaf_at(start, Side::Before))?;
        if leaf.kind() != SyntaxKind::Text || leaf.range().start > start || leaf.range().end < end {
            return None;
        }
        removed_before += rewrite.range.len().checked_sub(rewrite.replacement.len())?;
    }
    Some(candidate)
}

fn normalize_native_markup_calls(source: String) -> String {
    let parsed = Source::detached(&source);
    let root = LinkedNode::new(parsed.root());
    let mut rewrites = Vec::new();
    collect_native_markup_call_rewrites(&root, &mut rewrites);
    apply_valid_rewrites(source, rewrites)
}

fn collect_native_markup_call_rewrites(node: &LinkedNode, rewrites: &mut Vec<SourceRewrite>) {
    if node.kind() == SyntaxKind::FuncCall
        && let Some(call) = node.get().cast::<ast::FuncCall>()
    {
        if let Some(marker) = parse_cmarker_content_marker(call) {
            if let Some((prefix, suffix)) = cmarker_content_wrapper_ranges(node) {
                rewrites.push(SourceRewrite {
                    range: prefix,
                    replacement: marker.into(),
                });
                rewrites.push(SourceRewrite {
                    range: suffix,
                    replacement: marker.into(),
                });
            }
        } else if let Some(body) = parse_cmarker_inline_raw_call(call)
            && let Some(range) = cmarker_markup_call_range(node)
        {
            rewrites.push(SourceRewrite {
                range,
                replacement: raw_literal(&body),
            });
        }
    }

    for child in node.children() {
        collect_native_markup_call_rewrites(&child, rewrites);
    }
}

fn parse_cmarker_content_marker(call: ast::FuncCall) -> Option<&'static str> {
    let ast::Expr::Ident(callee) = call.callee() else {
        return None;
    };
    let marker = match callee.as_str() {
        "strong" => "*",
        "emph" => "_",
        _ => return None,
    };
    let mut items = call.args().items();
    let ast::Arg::Pos(ast::Expr::ContentBlock(_)) = items.next()? else {
        return None;
    };
    items.next().is_none().then_some(marker)
}

fn parse_cmarker_inline_raw_call(call: ast::FuncCall) -> Option<String> {
    let ast::Expr::Ident(callee) = call.callee() else {
        return None;
    };
    if callee.as_str() != "raw" {
        return None;
    }

    let mut block = None;
    let mut body = None;
    let mut item_count = 0;
    for item in call.args().items() {
        item_count += 1;
        match item {
            ast::Arg::Named(named) if named.name().as_str() == "block" => {
                let ast::Expr::Bool(value) = named.expr() else {
                    return None;
                };
                block = Some(value.get());
            }
            ast::Arg::Pos(ast::Expr::Str(value)) => {
                body = Some(value.get().to_string());
            }
            _ => return None,
        }
    }
    (item_count == 2 && block == Some(false)).then_some(body?)
}

fn normalize_native_list_calls(mut source: String) -> String {
    loop {
        let parsed = Source::detached(&source);
        let root = LinkedNode::new(parsed.root());
        let mut rewrites = Vec::new();
        collect_innermost_list_rewrites(&root, &source, &mut rewrites);
        if rewrites.is_empty() {
            return source;
        }

        let candidate = apply_valid_rewrites(source.clone(), rewrites);
        if candidate == source {
            return source;
        }
        source = candidate;
    }
}

fn collect_innermost_list_rewrites(
    node: &LinkedNode,
    source: &str,
    rewrites: &mut Vec<SourceRewrite>,
) -> bool {
    let parsed_list = parse_cmarker_list(node);
    let mut contains_nested_list = false;
    for child in node.children() {
        contains_nested_list |= collect_innermost_list_rewrites(&child, source, rewrites);
    }

    if let Some(list) = parsed_list {
        if !contains_nested_list
            && let Some(range) = cmarker_markup_call_range(node)
            && let Some(replacement) = render_native_list(source, &list)
        {
            rewrites.push(SourceRewrite { range, replacement });
        }
        true
    } else {
        contains_nested_list
    }
}

fn parse_cmarker_list(node: &LinkedNode) -> Option<CmarkerList> {
    if node.kind() != SyntaxKind::FuncCall {
        return None;
    }
    let call = node.get().cast::<ast::FuncCall>()?;
    let ast::Expr::Ident(callee) = call.callee() else {
        return None;
    };
    let mut kind = match callee.as_str() {
        "list" => Some(NativeListKind::Bullet),
        "enum" => None,
        _ => return None,
    };
    let args = node
        .children()
        .find(|child| child.kind() == SyntaxKind::Args)?;
    let mut items = Vec::new();

    for arg in args.children() {
        match arg.kind() {
            SyntaxKind::ContentBlock => {
                let body = arg
                    .children()
                    .find(|child| child.kind() == SyntaxKind::Markup)?;
                items.push(body.range());
            }
            SyntaxKind::Named => {
                if kind.is_some() {
                    return None;
                }
                let named = arg.get().cast::<ast::Named>()?;
                if named.name().as_str() != "start" {
                    return None;
                }
                let ast::Expr::Int(start) = named.expr() else {
                    return None;
                };
                kind = Some(NativeListKind::Ordered {
                    start: start.get().try_into().ok()?,
                });
            }
            SyntaxKind::LeftParen
            | SyntaxKind::RightParen
            | SyntaxKind::Comma
            | SyntaxKind::Space => {}
            _ if arg.kind().is_trivia() => {}
            _ => return None,
        }
    }

    Some(CmarkerList {
        kind: kind?,
        items: (!items.is_empty()).then_some(items)?,
        nested_in_content: node
            .parent()
            .and_then(LinkedNode::parent)
            .is_some_and(|parent| parent.kind() == SyntaxKind::ContentBlock),
    })
}

fn render_native_list(source: &str, list: &CmarkerList) -> Option<String> {
    let mut output = String::new();
    if list.nested_in_content {
        output.push('\n');
    }

    for (index, body_range) in list.items.iter().enumerate() {
        if index > 0 {
            output.push('\n');
        }
        match list.kind {
            NativeListKind::Bullet => output.push('-'),
            NativeListKind::Ordered { start } => {
                let number = start.checked_add(index.try_into().ok()?)?;
                output.push_str(&number.to_string());
                output.push('.');
            }
        }
        output.push(' ');

        let body = source.get(body_range.clone())?.trim_end_matches('\n');
        let mut lines = body.split('\n');
        output.push_str(lines.next().unwrap_or_default());
        for line in lines {
            output.push('\n');
            output.push_str("  ");
            output.push_str(line);
        }
    }
    Some(output)
}

fn apply_valid_rewrites(source: String, mut rewrites: Vec<SourceRewrite>) -> String {
    rewrites.sort_by_key(|rewrite| rewrite.range.start);
    if rewrites
        .windows(2)
        .any(|pair| pair[0].range.end > pair[1].range.start)
    {
        return source;
    }

    let mut candidate = source.clone();
    for rewrite in rewrites.into_iter().rev() {
        candidate.replace_range(rewrite.range, &rewrite.replacement);
    }

    let parsed = Source::detached(&candidate);
    let (errors, _) = parsed.root().errors_and_warnings();
    if errors.is_empty() { candidate } else { source }
}

fn cmarker_content_wrapper_ranges(node: &LinkedNode) -> Option<(Range<usize>, Range<usize>)> {
    let (hash, semicolon) = cmarker_markup_call_delimiters(node)?;
    let content = first_descendant_of_kind(node, SyntaxKind::ContentBlock)?;
    let body = content
        .children()
        .find(|child| child.kind() == SyntaxKind::Markup)?;
    Some((
        hash.range().start..body.range().start,
        body.range().end..semicolon.range().end,
    ))
}

fn cmarker_markup_call_range(node: &LinkedNode) -> Option<Range<usize>> {
    if node.parent_kind() != Some(SyntaxKind::Markup) {
        return None;
    }
    let hash = node
        .prev_sibling_with_trivia()
        .filter(|sibling| sibling.kind() == SyntaxKind::Hash)?;
    let end = node
        .next_sibling_with_trivia()
        .filter(|sibling| sibling.kind() == SyntaxKind::Semicolon)
        .map_or_else(|| node.range().end, |semicolon| semicolon.range().end);
    Some(hash.range().start..end)
}

fn cmarker_markup_call_delimiters<'a>(
    node: &LinkedNode<'a>,
) -> Option<(LinkedNode<'a>, LinkedNode<'a>)> {
    if node.parent_kind() != Some(SyntaxKind::Markup) {
        return None;
    }
    let hash = node
        .prev_sibling_with_trivia()
        .filter(|sibling| sibling.kind() == SyntaxKind::Hash)?;
    let semicolon = node
        .next_sibling_with_trivia()
        .filter(|sibling| sibling.kind() == SyntaxKind::Semicolon)?;
    Some((hash, semicolon))
}

fn first_descendant_of_kind<'a>(node: &LinkedNode<'a>, kind: SyntaxKind) -> Option<LinkedNode<'a>> {
    for child in node.children() {
        if child.kind() == kind {
            return Some(child);
        }
        if let Some(found) = first_descendant_of_kind(&child, kind) {
            return Some(found);
        }
    }
    None
}
