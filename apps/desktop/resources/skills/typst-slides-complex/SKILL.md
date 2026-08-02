---
name: typst-slides-complex
description: Plan, author, and visually review a polished Typst presentation with theme selection, narrative design, animation, notes, assets, and page-by-page verification.
---

# Complex Typst Slides

Follow the complete SeaSlides-derived presentation process, adapted to Tylina's canonical
workspace and real provider tools.

## Pipeline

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
6. Preserve `#pause`, `#meanwhile`, repeat/later semantics, natural overflow groups, and
   per-slide speaker notes. Do not infer logical slides from physical page count alone.
7. Validate, render, and visually inspect every page before claiming completion.

## Progressive References

Read only the files required for the current phase. The SeaSlides reference snapshot is at
`${SKILL_DIR}/references/seaslides`.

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

Upstream references may mention SeaSlides Python scripts. Those scripts are not bundled and
must not be invoked. Use Tylina workspace files and the real `tylina_*` tools instead.

## Workflow

### 1. Understand Sources

Read supplied files or attached content and create a compact source brief. Mark uncertainty
and missing evidence. Do not proceed from an unread PDF, document, or web page.

### 2. Select a Theme

Honor a named or existing theme. Otherwise use the bundled tier indexes and choose by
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

## Existing Decks

Edit the current source and theme in place. Re-run narrative planning only when the request
changes the deck's story, theme, or structure. Preserve logical slide groups and animation
steps when moving, duplicating, or rewriting content.
