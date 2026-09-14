use super::*;

#[test]
fn prefers_generated_content_over_its_source_backed_layout_wrapper() {
    let source = r#"#import "@preview/mitex:0.2.7": mitex
#import "@preview/touying:0.7.4": cols
#set page(width: 420pt, height: 520pt, margin: 18pt)
#set text(size: 10pt)

#cols[
  #mitex(`\int_0^1 x^2 \, dx = \frac{1}{3}`) <formula:integral>

  #v(0.25em)

  Left-column generated formula.
][
  #block(width: 100%, inset: 10pt, stroke: 0.5pt)[
    *Disjoint semantic surface*

    The right column must not absorb a click on the left formula.
  ]
]
"#;
    let start = source.find("#mitex(").unwrap();
    let end = source.find("\n\n  #v(0.25em)").unwrap();
    let snapshot = TinymistSourceMapper::compile(
        MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source),
    )
    .unwrap();
    let boxes = snapshot
        .rendered_selection_boxes_for_source_range(MAIN_FILE, start, end)
        .unwrap();
    let box_ = boxes
        .iter()
        .max_by(|left, right| (left.width * left.height).total_cmp(&(right.width * right.height)))
        .expect("the MiTeX call should have generated geometry");
    let resolved = snapshot
        .resolve_source_range_at_point_in_files(
            PageHit {
                page_index: box_.page_index,
                x: box_.x + box_.width / 2.0,
                y: box_.y - box_.height / 2.0,
            },
            Some(&[MAIN_FILE.to_string()]),
        )
        .expect("generated content hit mapping should run")
        .expect("the generated formula should map to source");

    assert_eq!(resolved.start.offset, start, "{resolved:?}");
    assert_eq!(resolved.end.offset, end, "{resolved:?}");
}

#[test]
fn prefers_the_clicked_generated_column_over_a_disjoint_semantic_surface() {
    let source = r#"#import "@preview/touying:0.7.4": *
#import themes.simple: *
#import "@preview/mitex:0.2.7": *
#show: simple-theme.with(
  aspect-ratio: "16-9",
  config-page(width: 640pt, height: 360pt),
)
#let prism-card(title, body) = {
  block(width: 100%, stroke: 0.5pt, inset: 10pt)[
    #stack(spacing: 8pt,
      text(weight: "bold", title),
      [#body #lazy-v(1fr)],
    )
  ]
}
#let beam-tag(label) = box(fill: blue, inset: 4pt)[#text(fill: white, label)]

= Generated Content

== Forward Diffusion Process

#cols[
  The forward process adds Gaussian noise progressively:

  #mitex(`\mathbf{x}_t = \sqrt{\bar{\alpha}_t}\,\mathbf{x}_0 + \sqrt{1-\bar{\alpha}_t}\,\boldsymbol{\epsilon}, \quad \boldsymbol{\epsilon}\sim\mathcal{N}(0,\mathbf{I})`)

  #v(0.5em)

  As $t arrow.r T$, the distribution approaches $cal(N)(0, I)$.

  #v(0.4em)

  #beam-tag[Markov Chain] #h(4pt) #beam-tag[Gaussian Kernel] #h(4pt) #beam-tag[Variance Schedule]
][
  #prism-card([SDE Formulation], [
    The continuous-time forward SDE:

    $d x = -1/2 beta(t) x d t + sqrt(beta(t)) d w$

    This unifies several variants into a single framework.
  ])
]

= Another generated formula

#mitex(`\mathcal{L}_{\text{DSM}} = \mathbb{E}_{t,\mathbf{x}_0,\boldsymbol{\epsilon}}\left[\lambda(t)\left\|s_\theta(\mathbf{x}_t,t) + \frac{\boldsymbol{\epsilon}}{\sqrt{1-\bar{\alpha}_t}}\right\|^2\right]`)
"#;
    let mitex_start = source.find("#mitex").expect("fixture has MiTeX call");
    let mitex_end = source[mitex_start..]
        .find('\n')
        .map(|offset| mitex_start + offset)
        .expect("fixture has source after MiTeX call");
    let card_start = source
        .find("#prism-card([SDE")
        .expect("fixture has right card call");
    let snapshot = TinymistSourceMapper::compile(
        MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source),
    )
    .expect("two-column generated-content fixture should compile");
    let boxes = snapshot
        .rendered_selection_boxes_for_source_range(MAIN_FILE, mitex_start, mitex_end)
        .expect("MiTeX source range should resolve to its rendered geometry");
    let box_ = boxes
        .iter()
        .max_by(|left, right| (left.width * left.height).total_cmp(&(right.width * right.height)))
        .expect("MiTeX call should have visible geometry");

    let hit = PageHit {
        page_index: box_.page_index,
        x: box_.x + box_.width / 2.0,
        y: box_.y - box_.height / 2.0,
    };
    let resolved = snapshot
        .resolve_source_range_at_point(hit)
        .expect("generated column hit should resolve")
        .expect("clicked MiTeX output should map to source");

    assert_eq!(resolved.file_path, MAIN_FILE);
    assert_eq!(resolved.start.offset, mitex_start, "{resolved:?}");
    assert_eq!(resolved.end.offset, mitex_end, "{resolved:?}");
    assert_ne!(resolved.start.offset, card_start, "{resolved:?}");

    let target = snapshot
        .document_target_for_hit(
            hit,
            RenderedHitResolutionMode::Exact,
            Some(&[MAIN_FILE.to_string()]),
        )
        .expect("generated point target mapping should run")
        .expect("the complete MiTeX call should be a point target")
        .target;
    assert_eq!(
        target.kind,
        DocumentTargetKind::VisibleStructure,
        "generated output with sibling package calls should remain visible: {target:?}",
    );
    assert_eq!(target.range.start.offset, mitex_start);
    assert_eq!(target.range.end.offset, mitex_end);
}

#[test]
fn maps_package_output_through_a_workspace_template_to_the_main_call() {
    const TEMPLATE_FILE: &str = "/workspace/template.typ";
    let source = "#import \"@preview/mitex:0.2.7\": mitex\n#import \"template.typ\": panel\n#set page(width: 360pt, height: 220pt, margin: 20pt)\n#panel[\n  #mitex(`\\mathcal{L} = \\mathbb{E}[x^2 + y^2]`)\n]\nAfter equation.\n";
    let template = "#let panel(body) = [\n  #block(\n    width: 100%,\n    fill: luma(95%),\n    inset: 12pt,\n    stroke: 1pt,\n  )[\n    #set text(size: 0.85em)\n    #body\n  ]\n]\n";
    let call_start = source.find("#mitex").expect("fixture has a MiTeX call");
    let call_end = source[call_start..]
        .find('\n')
        .map(|offset| call_start + offset)
        .expect("fixture has content after the MiTeX call");
    let snapshot = TinymistSourceMapper::compile(
        MemoryWorkspace::new("/workspace", MAIN_FILE)
            .with_file(MAIN_FILE, source)
            .with_file(TEMPLATE_FILE, template),
    )
    .expect("workspace template and cached MiTeX package should compile");

    let boxes = snapshot
        .rendered_selection_boxes_for_source_range(MAIN_FILE, call_start, call_end)
        .expect("generated selection geometry should resolve");
    let box_ = boxes
        .iter()
        .max_by(|left, right| (left.width * left.height).total_cmp(&(right.width * right.height)))
        .expect("the complete MiTeX call should have rendered geometry");

    let hit = PageHit {
        page_index: box_.page_index,
        x: box_.x + box_.width / 2.0,
        y: box_.y - box_.height / 2.0,
    };
    let main_only = [MAIN_FILE.to_string()];
    let workspace_files = [MAIN_FILE.to_string(), TEMPLATE_FILE.to_string()];
    for allowed_file_paths in [
        None,
        Some(main_only.as_slice()),
        Some(workspace_files.as_slice()),
    ] {
        let resolved = snapshot
            .resolve_source_range_at_point_in_files(hit, allowed_file_paths)
            .expect("generated output hit should resolve")
            .expect("generated output hit should map to workspace source");

        assert_eq!(resolved.file_path, MAIN_FILE);
        assert_eq!(resolved.start.offset, call_start);
        assert_eq!(resolved.end.offset, call_end);
    }

    let target = snapshot
        .document_target_for_hit(
            hit,
            RenderedHitResolutionMode::Exact,
            Some(main_only.as_slice()),
        )
        .expect("generated point target mapping should run")
        .expect("the complete MiTeX call should be a point target")
        .target;
    assert_eq!(
        target.kind,
        DocumentTargetKind::VisibleStructure,
        "generated point target should use its rendered geometry: {target:?}",
    );
    assert_eq!(target.range.start.offset, call_start);
    assert_eq!(target.range.end.offset, call_end);
}

#[test]
fn does_not_merge_identical_generated_calls_across_workspace_files() {
    const DEPENDENCY_FILE: &str = "/workspace/dependency.typ";
    let formula = "#mitex(`x^2 + y^2`)";
    let source = format!(
        "#import \"@preview/mitex:0.2.7\": mitex\n#set page(width: 360pt, height: 220pt, margin: 20pt)\n{formula}\n#include \"dependency.typ\"\n",
    );
    let dependency = format!("#import \"@preview/mitex:0.2.7\": mitex\n{formula}\n");
    let call_start = source.find(formula).expect("fixture has a main MiTeX call");
    let call_end = call_start + formula.len();
    let snapshot = TinymistSourceMapper::compile(
        MemoryWorkspace::new("/workspace", MAIN_FILE)
            .with_file(MAIN_FILE, source)
            .with_file(DEPENDENCY_FILE, dependency),
    )
    .expect("identical generated calls across workspace files should compile");

    let boxes = snapshot
        .rendered_selection_boxes_for_source_range(MAIN_FILE, call_start, call_end)
        .expect("ambiguous generated selection mapping should run");

    assert!(
        boxes.is_empty(),
        "identical generated calls in distinct workspace files must stay ambiguous: {boxes:?}",
    );
}

#[test]
fn maps_an_untagged_generated_image_to_its_code_mode_call() {
    let source = "#{\n  import \"@preview/merman:0.1.0\": mermaid\n  mermaid(\n```mermaid\nflowchart TD\n  A[Write] --> B[Render]\n```\n  )\n}\n";
    let call_start = source
        .find("mermaid(\n")
        .expect("fixture has a Mermaid function call");
    let call_end = source
        .find("\n  )")
        .map(|offset| offset + "\n  )".len())
        .expect("fixture has a complete Mermaid function call");
    let snapshot = TinymistSourceMapper::compile(
        MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source),
    )
    .expect("cached Merman package fixture should compile");

    let boxes = snapshot
        .rendered_selection_boxes_for_source_range(MAIN_FILE, call_start, call_end)
        .expect("generated image selection geometry should resolve");
    let box_ = boxes
        .iter()
        .max_by(|left, right| (left.width * left.height).total_cmp(&(right.width * right.height)))
        .expect("the complete Mermaid call should have rendered image geometry");
    let hit = PageHit {
        page_index: box_.page_index,
        x: box_.x + box_.width / 2.0,
        y: box_.y - box_.height / 2.0,
    };
    let resolved = snapshot
        .resolve_source_range_at_point_in_files(hit, Some(&[MAIN_FILE.to_string()]))
        .expect("generated image hit mapping should run")
        .expect("generated image should map to workspace source");
    assert_eq!(resolved.file_path, MAIN_FILE);
    assert_eq!(resolved.start.offset, call_start);
    assert_eq!(resolved.end.offset, call_end);

    let target = snapshot
        .document_target_for_hit(
            hit,
            RenderedHitResolutionMode::Exact,
            Some(&[MAIN_FILE.to_string()]),
        )
        .expect("generated image point target mapping should run")
        .expect("the complete Mermaid call should be a point target")
        .target;
    assert_eq!(
        target.kind,
        DocumentTargetKind::VisibleStructure,
        "generated image point target should use its rendered geometry: {target:?}",
    );
    assert_eq!(target.range.start.offset, call_start);
    assert_eq!(target.range.end.offset, call_end);
}

#[test]
fn treats_a_show_transformed_raw_block_as_visible_generated_content() {
    let source = "#import \"@preview/merman:0.1.0\": mermaid\n#show raw.where(lang: \"mermaid\"): mermaid\n\n```mermaid\nflowchart TD\n  A[Write Mermaid] --> B[Render with merman]\n```\n";
    let raw_start = source
        .find("```mermaid")
        .expect("fixture has a Mermaid raw block");
    let raw_end = source[raw_start..]
        .find("```\n")
        .map(|offset| raw_start + offset + "```".len())
        .expect("fixture has a complete Mermaid raw block");
    let snapshot = TinymistSourceMapper::compile(
        MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source),
    )
    .expect("cached Merman show-rule fixture should compile");

    let boxes = snapshot
        .rendered_selection_boxes_for_source_range(MAIN_FILE, raw_start, raw_end)
        .expect("show-transformed raw selection geometry should resolve");
    let box_ = boxes
        .iter()
        .max_by(|left, right| (left.width * left.height).total_cmp(&(right.width * right.height)))
        .expect("the Mermaid raw block should have rendered image geometry");
    let hit = PageHit {
        page_index: box_.page_index,
        x: box_.x + box_.width / 2.0,
        y: box_.y - box_.height / 2.0,
    };
    let resolved = snapshot
        .resolve_source_range_at_point_in_files(hit, Some(&[MAIN_FILE.to_string()]))
        .expect("show-transformed raw hit mapping should run")
        .expect("show-transformed raw image should map to workspace source");
    assert_eq!(resolved.file_path, MAIN_FILE);
    assert_eq!(resolved.start.offset, raw_start);
    assert_eq!(resolved.end.offset, raw_end);

    let target = snapshot
        .document_target_for_hit(
            hit,
            RenderedHitResolutionMode::Exact,
            Some(&[MAIN_FILE.to_string()]),
        )
        .expect("show-transformed raw point target mapping should run")
        .expect("the complete Mermaid raw block should be a point target")
        .target;
    assert_eq!(
        target.kind,
        DocumentTargetKind::VisibleStructure,
        "show-transformed raw output should remain selected until explicit activation: {target:?}",
    );
    assert_eq!(target.range.start.offset, raw_start);
    assert_eq!(target.range.end.offset, raw_end);
}

#[test]
fn maps_show_transformed_inline_raw_text_to_the_body_raw_node() {
    let source = r#"#show raw.where(block: false): it => { it.text }

= Other symbols
#align(
  center,
  table(
    columns: 2,
    [`angle`],
    [`dot`],
  ),
)
"#;
    let raw_start = source.find("`angle`").expect("fixture has inline raw text");
    let raw_end = raw_start + "`angle`".len();
    let snapshot = TinymistSourceMapper::compile(
        MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source),
    )
    .expect("inline raw show-rule fixture should compile");
    let boxes = snapshot
        .rendered_selection_boxes_for_source_range(MAIN_FILE, raw_start, raw_end)
        .expect("inline raw selection geometry should resolve");
    let box_ = boxes
        .iter()
        .max_by(|left, right| (left.width * left.height).total_cmp(&(right.width * right.height)))
        .expect("the body inline raw node should have rendered geometry");
    let hit = PageHit {
        page_index: box_.page_index,
        x: box_.x + box_.width / 2.0,
        y: box_.y - box_.height / 2.0,
    };

    let resolved = snapshot
        .resolve_source_range_at_point_in_files(hit, Some(&[MAIN_FILE.to_string()]))
        .expect("inline raw hit mapping should run")
        .expect("inline raw output should map to workspace source");
    assert_eq!(resolved.file_path, MAIN_FILE);
    assert_eq!(resolved.start.offset, raw_start, "{resolved:?}");
    assert_eq!(resolved.end.offset, raw_end, "{resolved:?}");

    let target = snapshot
        .document_target_for_hit(
            hit,
            RenderedHitResolutionMode::Exact,
            Some(&[MAIN_FILE.to_string()]),
        )
        .expect("inline raw point target mapping should run")
        .expect("the body inline raw node should be a point target")
        .target;
    assert_eq!(
        target.kind,
        DocumentTargetKind::VisibleStructure,
        "{target:?}"
    );
    assert_eq!(target.range.start.offset, raw_start, "{target:?}");
    assert_eq!(target.range.end.offset, raw_end, "{target:?}");
}
