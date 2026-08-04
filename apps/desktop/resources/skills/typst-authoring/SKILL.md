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
5. Treat `content` and `str` as different APIs. Before writing any reader-visible positional or
   named argument, verify the function signature or an existing compiled call. When it accepts
   content, use `[content]` so markup, styling, and semantic structure remain available. Use
   strings only for parameters that actually require `str`, such as paths, identifiers,
   enum-like values, and raw data; never choose a string merely because the text is short.
6. Make the smallest reviewable source change. Do not normalize whitespace or restructure
   working code unless the request requires it.
7. Validate every changed document with `tylina_validate_document`. A source-changing turn is
   incomplete until the current source has a successful validation receipt. Treat compilation
   failure as blocking and resolve structured diagnostics at their source ranges.
8. For layout changes, use `tylina_render_summary`, then an overview only to locate pages,
   then `tylina_render_page` for each affected page. Check overflow, clipping, collisions,
   contrast, missing content, and unexpected pagination.
9. When the user requests a PDF, PNG, or SVG deliverable, use `tylina_export_document` only
   after final validation. Keep the destination inside the workspace and authorize overwrite
   only when replacement is explicit.

## Workflow

1. Run the workspace intent gate below before a whole-document creation or replacement task.
2. Establish the target from the attached selection, insertion point, semantic node, or
   document context. Reread the current file because captured context can be stale.
3. Inspect the workspace's existing syntax and reusable definitions before introducing a
   new pattern.
4. When syntax is uncertain, read `${SKILL_DIR}/references/syntax-patterns.md`. If an edit crosses
   markup, math, or code boundaries, also read
   `${TYLINA_SKILLS_ROOT}/_shared/docs/typst/language-modes.md`, then verify against the official Typst
   reference or an existing compile-verified workspace example.
5. Apply the source edit through normal workspace files so Tylina History can review it.
6. Validate and visually inspect in proportion to the change. Report any verification that
   could not be completed.

## Workspace Intent Gate

Use `tylina_workspace_info`, then inspect the persisted workspace files and current main.
Do not equate a missing attachment, an empty selection, or an untitled name with an empty
document.

Classify the task before writing:

1. **Truly blank draft**: the current draft contains no authored document or selected template
   scaffold. A whole-document creation task may start from scratch and use
   `tylina_list_templates` when a template choice is relevant. Inspect shortlisted exact specs
   with `tylina_inspect_template` before selecting one.
2. **Selected template scaffold**: files such as `demo.typ`, `theme.md`, a template entry point,
   or bundled assets prove that the user already selected a template. Read those files and
   preserve that theme. Do not run theme selection again. Create or use the intended authored
   main file, then call `tylina_set_main_file` after that file exists and is compile-ready.
3. **Populated document**: infer from the explicit request whether to edit the current main,
   replace its contents, create a new file and make it main, or build a multi-file document.
   Preserve current content by default. Replacing it requires clear user intent; if two choices
   would materially change the result, ask before writing.

Creating a new file does not itself authorize changing main. Changing main does not authorize
deleting the old document. Keep both actions visible in the result and verify the newly selected
main before continuing layout or export work.

## Entry Modes

The catalog selects one mode; apply only that mode's task semantics:

- `author`: create or refactor a maintainable semantic Typst document.
- `continue`: reread the persisted target, then continue in the surrounding purpose, voice,
  terminology, tense, hierarchy, labels, and reference style. Add only requested content.
- `improve`: improve clarity, flow, grammar, concision, and tone while preserving claims,
  terminology, labels, references, facts, structure, and unrelated source.
- `summarize`: report supported ideas, evidence, decisions, qualifications, attribution, and
  open questions. Do not invent conclusions or edit unless requested.
- `organize-notes`: make the hierarchy navigable while preserving facts, attribution, tasks,
  decisions, unresolved questions, and all non-duplicate material.
- `report`: establish purpose, audience, scope, and evidence; separate observations, findings,
  interpretation, recommendations, unresolved questions, and supported conclusions.
- `assignment`: establish learner level and objectives, preserve requirements and supplied
  facts, and clearly separate prompts, solutions, hints, rubrics, and instructor notes.
- `diagnose`: call `tylina_validate_document`, use structured diagnostics and real ranges,
  explain the owning boundary, and make only the smallest requested fix.

## Package and Template Rules

- Existing imports and templates always win over a bundled catalog or online recommendation.
- When the user explicitly asks to find, choose, or use a template and no selected scaffold
  exists, call `tylina_list_templates` before Web search, `typst init`, or hand-written styling.
  It is a shortlist, not template contents. Call `tylina_inspect_template` for only the exact
  candidate specs needed to compare their versioned guide, manifest, entry source, files, or
  preview. Request thumbnail only when visual comparison helps. Repository links are provenance,
  not a substitute for the selected package version.
- Inspection is read-only. Apply the chosen template through Tylina Template Gallery or normal
  audited workspace file edits; do not write into the package cache. Do not claim a template was
  applied until the required files exist in the current workspace and the selected main passes
  Tylina validation.
- Do not silently upgrade a version or edit the Typst package cache.
- Treat bundled recipes under `${TYLINA_SKILLS_ROOT}/_shared` as pinned examples, not as
  permission to add every package they mention.
- Packaged documentation is discoverable from
  `${TYLINA_SKILLS_ROOT}/_shared/docs/index.json`. Follow its collection index to locate one
  narrow official reference. The mirrors are query material, not required context; never load
  an entire documentation collection for a targeted edit.
- Copy only the files needed by the chosen recipe or theme into the workspace. Never make
  `local/`, the package cache, or the bundled Skills directory a workspace runtime dependency.

## Editing Safety

- Do not insert preview anchors, generated placeholders, or invisible projection characters
  into canonical source, clipboard data, or history.
- Preserve Chinese IME text and avoid edits that depend on simulated key sequences.
- A compile failure may keep the last successful preview, but it never counts as a successful
  source edit.
- For review-only requests, do not modify files unless the user explicitly asks for changes.
