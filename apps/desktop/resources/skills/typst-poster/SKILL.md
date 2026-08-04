---
name: typst-poster
description: Create or improve a one-page academic, research, public-evidence, or Better Poster artifact in Typst using reviewed poster templates and exact physical-output checks.
---

# Typst Poster

Compose this Skill with Typst Authoring. A poster is one physical document page, not a slide deck.

## Entry Mode

- `create`: create or improve a conference poster, research poster, public evidence board,
  field-study summary, or Better Poster. Run the shared workspace intent gate before writing.

## Workflow

1. Confirm the audience, viewing distance, physical size, orientation, required evidence, assets,
   citations, logos, and delivery formats. Preserve all claims, numbers, authors, and affiliations.
2. Read
   `typst-slides/references/seaslides/references/scenarios/poster.md` for the detailed workflow.
   Resolve its `templates/scenarios/poster` paths as `_shared/scenarios/poster`.
3. Read `_shared/scenarios/poster/index.json`. Choose an entry whose declared paper and orientation
   match the brief, then list category `poster` and inspect the exact
   `tylina:scenario/poster/...` template spec.
4. Materialize it with `tylina_materialize_template` and author from the returned entrypoint.
   Preserve the reviewed package API and useful design language instead of rebuilding it locally.
5. Build one clear result or question at thumbnail scale, readable evidence at viewing distance,
   and an intentional lower edge. Do not fill space with unsupported content or global shrinking.
6. Validate exactly one physical page. Render and inspect full size plus a thumbnail; verify paper
   dimensions, overflow, typography, charts, captions, citations, asset provenance, and exports.

For an optional upstream helper, resolve the upstream reference's scripts directory to
`<skillsRoot>/typst-slides/scripts`, read `typst-slides/scripts/TYLINA.md`, and keep all work
inside the current workspace. Prefer Tylina MCP validation, rendering, main-file selection,
and export.

## Non-negotiables

- Produce exactly one deliberate physical poster page unless the user changes the deliverable.
- Keep evidence and reader-visible text in editable Typst content, not flattened imagery.
- Never invent claims, measurements, citations, affiliations, logos, or contact routes.
- Inspect the real-size page and thumbnail; compilation alone is insufficient.
