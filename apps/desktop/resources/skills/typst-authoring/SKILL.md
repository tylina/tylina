---
name: typst-authoring
description: Author, refactor, diagnose, and verify Typst documents through Tylina while preserving canonical source, package versions, and visual correctness.
---

# Typst Authoring

Use Tylina's document-first workflow. Typst source and workspace resources are canonical;
SVG, DOM, Monaco, overlays, and lenses are views or editing surfaces.

## Hard Contract

1. Read the persisted main file, nearby source, imports, theme or template, and relevant
   bibliography, data, and assets before editing.
2. Preserve unrelated source, labels, references, package versions, and established style.
3. Never guess a Typst or package API. Reuse an already imported version and its local
   conventions. If a new dependency is necessary, verify its current official API first.
4. Keep markup, math, and code modes distinct. Prefer semantic headings, lists, equations,
   tables, figures, labels, and references over visual imitation.
5. Make the smallest reviewable source change. Do not normalize whitespace or restructure
   working code unless the request requires it.
6. Validate every changed document with `tylina_validate_document`. Treat compilation failure
   as blocking and resolve structured diagnostics at their source ranges.
7. For layout changes, use `tylina_render_summary`, then an overview only to locate pages,
   then `tylina_render_page` for each affected page. Check overflow, clipping, collisions,
   contrast, missing content, and unexpected pagination.

## Workflow

1. Establish the target from the attached selection, insertion point, semantic node, or
   document context. Reread the current file because captured context can be stale.
2. Inspect the workspace's existing syntax and reusable definitions before introducing a
   new pattern.
3. When syntax is uncertain, read `${SKILL_DIR}/references/syntax-patterns.md`, then verify
   against the official Typst reference or an existing compile-verified workspace example.
4. For a blank creation task, use the read-only `tylina_list_templates` tool to present
   relevant choices. Do not claim a template was initialized until workspace files prove it.
5. Apply the source edit through normal workspace files so Tylina History can review it.
6. Validate and visually inspect in proportion to the change. Report any verification that
   could not be completed.

## Package and Template Rules

- Existing imports and templates always win over a bundled catalog or online recommendation.
- Do not silently upgrade a version or edit the Typst package cache.
- Treat bundled recipes under `${TYLINA_SKILLS_ROOT}/_shared` as pinned examples, not as
  permission to add every package they mention.
- Copy only the files needed by the chosen recipe or theme into the workspace. Never make
  `local/`, the package cache, or the bundled Skills directory a workspace runtime dependency.

## Editing Safety

- Do not insert preview anchors, generated placeholders, or invisible projection characters
  into canonical source, clipboard data, or history.
- Preserve Chinese IME text and avoid edits that depend on simulated key sequences.
- A compile failure may keep the last successful preview, but it never counts as a successful
  source edit.
- For review-only requests, do not modify files unless the user explicitly asks for changes.
