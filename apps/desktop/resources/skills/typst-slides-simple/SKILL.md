---
name: typst-slides-simple
description: Quickly create a compile-verified Typst presentation from one bundled theme by reading only that theme's contract and demo instead of running a full design process.
---

# Quick Typst Slides

Create a usable deck quickly. Keep the workflow intentionally smaller than the complex
presentation Skill.

## Hard Contract

1. Preserve an existing deck's framework, import versions, theme, aspect ratio, animation,
   slide structure, and speaker-note conventions.
2. For a new deck, choose exactly one bundled theme from
   `${TYLINA_SKILLS_ROOT}/_shared/slides/themes`.
3. After choosing, read only that theme's `theme.md` and `demo.typ` to learn its public API
   and composition patterns. Do not load the full SeaSlides strategy or executor references.
4. Copy the selected theme's required files into the workspace. The workspace must not import
   files from the bundled Skills directory or a local reference checkout.
5. Preserve working source patterns from the demo rather than guessing component signatures.
6. Validate and visually inspect every resulting page.

## Fast Workflow

1. Read the supplied content and decide a concise narrative and page count without producing
   a separate design specification.
2. If the user named a bundled theme, use it. Otherwise read the three tier indexes and select
   up to five plausible candidates by `best_for`, style, and tags. Prefer Rich unless the user
   explicitly requests Plain or the content clearly benefits from Canvas composition.
3. Read only `<theme>/theme.md` and `<theme>/demo.typ` for the chosen theme.
4. Copy `template.typ` and any assets from the chosen theme directory without treating them
   as an external runtime dependency.
5. Adapt the demo's valid imports and theme entry point, then write focused source-backed
   slides. Add speaker notes when the framework supports them.
6. Run `tylina_validate_document`, `tylina_render_summary`, and visual inspection of every
   page. Fix overflow, clipping, collisions, unreadable text, and accidental blank pages.

## Boundaries

- Do not create `content_design_spec.md`, research a new theme, generate images, or load the
  complex executor library unless the user switches to the complex presentation Skill.
- Do not silently replace an existing theme with a bundled theme.
- Do not shrink a whole slide to hide overflow; shorten or split content.
- Compilation success is necessary but does not replace page-by-page visual review.
