use super::*;

fn prefix_end(workspace: MemoryWorkspace) -> usize {
    TinymistSourceMapper::compile(workspace)
        .expect("fixture should compile")
        .document_prefix_range(MAIN_FILE)
        .expect("prefix query should run")
        .end
        .offset
}

#[test]
fn includes_leading_invisible_source_comments_and_blank_lines() {
    let source = "#let title = [Not rendered in the definition]\n#set text(size: 10pt)\n#show heading: it => block[Decorated #it]\n\n// preamble comment\n\n= Visible heading\nBody.\n";
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);

    assert_eq!(prefix_end(workspace), source.find("= Visible").unwrap());
}

#[test]
fn includes_imports_without_descending_into_their_source_literals() {
    let source = "#import \"template.typ\": configured\n\n#let value = configured\n\nVisible.\n";
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE)
        .with_file(MAIN_FILE, source)
        .with_file("/workspace/template.typ", "#let configured = 1\n");

    assert_eq!(prefix_end(workspace), source.find("Visible.").unwrap());
}

#[test]
fn stops_before_a_first_visible_structure() {
    let source = "#rect[Visible]\n";
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);

    assert_eq!(prefix_end(workspace), 0);
}

#[test]
fn keeps_a_leading_blank_line_before_the_first_heading_in_the_prefix() {
    let source = "\n= Introduction\n";
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);

    assert_eq!(
        prefix_end(workspace),
        source.find("= Introduction").unwrap()
    );
}

#[test]
fn stops_before_transformed_block_raw_output() {
    let source = "#show raw.where(lang: \"mermaid\"): it => rect[Diagram]\n\n```mermaid\nflowchart TD\n  A --> B\n```\n";
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);

    assert_eq!(prefix_end(workspace), source.find("```mermaid").unwrap());
}

#[test]
fn returns_the_full_file_when_it_contains_only_invisible_source() {
    let source = "#let answer = 42\n\n// no rendered content\n";
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);

    assert_eq!(prefix_end(workspace), source.len());
}

#[test]
fn never_collects_invisible_source_after_visible_content() {
    let source = "First.\n\n#set text(fill: red)\nSecond.\n";
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);

    assert_eq!(prefix_end(workspace), 0);
}
