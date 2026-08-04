---
name: typst-slides
description: Create, extend, or review Typst presentations in quick or complex mode while honoring the current workspace, selected theme, framework, animation, notes, and canonical main file.
---

# Typst Slides

Compose this Skill with Typst Authoring. The catalog selects `quick` or `complex` mode.

## Mode Decision Gate

If the user only asks to create slides and neither the selected entrypoint nor the request
chooses a mode, stop before modifying files and ask one concise question: should this be a
quick creation or a complex creation?

- Explain **quick** as immediate generation from one already selected or bundled Tylina
  theme, using its `theme.md` and `demo.typ`, followed by compile and visual verification.
- Explain **complex** as the complete SeaSlides process with source analysis, narrative
  planning, visual direction, asset work, and page-by-page review.

Do not ask again when the user explicitly selected a quick or complex entrypoint, named the
mode, or gave requirements that unambiguously require one mode. Never silently interpret a
generic "create slides" request as complex merely because complex mode can do more.

## Workspace Intent Gate

Call `tylina_workspace_info`, then inspect the persisted files and current main before writing.
Classify the workspace from evidence, not from a filename guess or the absence of a selection:

1. **Truly blank draft**: no authored deck and no selected template scaffold exist. Create a
   new deck; choose a bundled theme only when the user has not already named one.
2. **Selected Tylina template**: `demo.typ`, `theme.md`, a template entry point, and/or theme
   assets show that the user already chose a theme. Read the existing `theme.md` and `demo.typ`;
   do not select another theme. Create or use `main.typ` as appropriate, preserve required
   theme files, validate it, then call `tylina_set_main_file` to make it Tylina's main.
3. **Populated main document**: determine from the request whether to edit the current deck,
   replace it, create a new main, or build a multi-file deck. Preserve content by default.
   Replacing source requires explicit intent; ask when materially different choices remain.

Do not call a newly written deck complete until the intended main is selected, validates, and
is the document used by render and export tools.

## Current Workspace Boundary

Treat the root returned by `tylina_workspace_info` as the only presentation project. Never run
SeaSlides `project_manager.py init`, never create a sibling or nested `projects/...` workspace,
and never use a bundled Skill or `local/` checkout as the working directory. Write or copy only
the files required by the selected workflow into the current workspace. Compile, select main,
render, and export through the `tylina_*` MCP tools so every result uses the live Tylina workspace
and canonical source.

SeaSlides command-line helpers are packaged under `${SKILL_DIR}/scripts`. Use one only
when it materially helps source ingestion, asset preparation, optional PPTX delivery, or a
supplemental audit. Before the first invocation, read `scripts/TYLINA.md` and call
`tylina_tool_runtime`. Always prefer the returned global `uv`; when Tylina reports `installing`,
continue with native MCP tools and retry later. Never install `uv` yourself or modify shell state.

## Modes

### Quick Mode

Create a usable deck without a separate design specification or the full SeaSlides strategy.
For a new deck, select exactly one bundled theme from
`${TYLINA_SKILLS_ROOT}/_shared/slides/themes`, then read only that theme's `theme.md` and
`demo.typ`. Copy required theme files into the workspace, write a concise narrative, validate,
and visually inspect every page. Follow `references/seaslides/workflows/quick-mode.md`; do not
load the SeaSlides strategist or executor references in this mode.

Honor a named, scaffolded, or existing theme without offering alternatives. Otherwise use the
three tier indexes to shortlist at most five candidates by `best_for`, style, and tags, then
choose one. Prefer Rich unless the user requests Plain or Canvas composition materially helps.
Copy its `template.typ` and required assets; never import bundled Skill resources at runtime.
Do not create a separate design specification, research a new theme, or generate images unless
the user switches to complex mode. Do not shrink an entire slide merely to conceal overflow.

### Complex Mode

Use the complete SeaSlides-derived presentation process below for a polished deck, major
redesign, bespoke theme work, research-heavy narrative, or complex assets and animation.

## Complex-Mode Pipeline

`Sources -> brief -> theme -> design decisions -> slide plan -> author -> compile -> review`

Complete the gates serially. In interactive mode, ask only for decisions that materially
change the result. In unattended mode, make a documented choice and continue.

## Hard Contract

1. Read source material before planning. Preserve facts, terminology, citations, required
   assets, and the user's language.
2. Inspect an existing deck before changing it. Its framework, import versions, theme,
   aspect ratio, slide idiom, animation, overflow, and notes are authoritative.
3. Keep content and theme concerns separate. Reusable visual patterns belong in the theme;
   slide-specific content and semantic structure belong in the main source.
4. For a new bundled theme, select from
   `${TYLINA_SKILLS_ROOT}/_shared/slides/themes`, then copy the chosen theme into the
   workspace. Never import the bundled resource in the final document.
5. Do not invent APIs or mix Touying versions. Bundled custom themes are pinned to their
   checked-in working imports; a third-party theme owns its documented version boundary.
   For an uncertain Touying API, route through
   `${TYLINA_SKILLS_ROOT}/_shared/docs/touying/index.json` and read one focused official page.
6. Preserve `#pause`, `#meanwhile`, repeat/later semantics, natural overflow groups, and
   per-slide speaker notes. Do not infer logical slides from physical page count alone.
7. Validate, render, and visually inspect every page before claiming completion.

## Complex-Mode Progressive References

Read only the files required for the current phase. The SeaSlides reference snapshot is at
`${SKILL_DIR}/references/seaslides`. Do not load these references in quick mode.

| Phase | Read |
|---|---|
| Theme selection | `workflows/select-theme.md` and the relevant bundled tier index |
| Narrative and page plan | `references/strategist.md` |
| Technical authoring | `references/shared-standards.md` |
| General execution | `references/executors/base.md` plus exactly one style executor |
| New or extended theme | `references/template-designer.md` |
| Image-heavy composition | `references/image-layout-patterns.md` |
| Visual review | `workflows/visual-review.md` and `references/visual-review.md` |
| Confirmed defect ownership | `references/artifact-ownership.md` |

Upstream references may mention SeaSlides Python scripts. The Tylina-packaged snapshot is optional
and follows `scripts/TYLINA.md`; never substitute an upstream project directory for the
current workspace. Tylina MCP compilation, source mapping, render, main selection, and export
remain authoritative even when a helper script also produces diagnostics or artifacts.

## Complex-Mode Workflow

### 1. Understand Sources

Read supplied files or attached content and create a compact source brief. Mark uncertainty
and missing evidence. Do not proceed from an unread PDF, document, or web page.

### 2. Select a Theme

Honor a named, scaffolded, or existing theme. Otherwise use the bundled tier indexes and choose by
audience, delivery setting, content structure, and visual character. Rich is the dependable
default; use Plain when requested and Canvas only when bespoke composition materially helps.

Copy the chosen theme into the workspace. Read its `theme.md`, `demo.typ`, and, for Canvas or
theme modifications, `template.typ`.

### 3. Make Design Decisions

Decide page format, page-count range, audience, style objective, complexity tier, color and
type direction, image approach, and third-party packages. Use
`${TYLINA_SKILLS_ROOT}/_shared/packages/index.json` only for relevant pinned recipes.

Create a concise slide-by-slide plan with purpose, source evidence, layout intent, animation,
and speaker-note intent. Do not force arbitrary layout variety when repetition helps compare
or sequence material.

### 4. Author

Use the selected theme's documented public components. Keep each slide focused and readable
at projection size. Use semantic tables, diagrams, math, figures, labels, and references.
Keep source/debug text, TODOs, unresolved calls, and Markdown residue out of rendered pages.
Add meaningful speaker notes to every logical slide when supported.

### 5. Verify

1. Run `tylina_validate_document` and resolve all blocking diagnostics.
2. Run `tylina_render_summary` and confirm physical pages, aspect ratios, and pagination.
3. Use `tylina_render_overview` to find suspicious pages.
4. Use `tylina_render_page` at readable PPI for every page. Check overflow, clipping,
   collisions, contrast, missing assets, raw source leakage, and accidental blanks.
5. Revalidate after every correction. Report any unavailable verification explicitly.
6. When the user requests a PDF, PNG, or SVG deliverable, call
   `tylina_export_document` only after final validation and visual review. Keep the destination
   inside the workspace, and set `overwrite: true` only when replacement is explicit.

## Existing Decks

Edit the current source and theme in place. Re-run narrative planning only when the request
changes the deck's story, theme, or structure. Preserve logical slide groups and animation
steps when moving, duplicating, or rewriting content.
