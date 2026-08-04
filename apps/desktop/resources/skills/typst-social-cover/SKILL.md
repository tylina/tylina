---
name: typst-social-cover
description: Create or improve fixed-canvas social covers, cards, carousels, and platform graphics in Typst with exact dimensions, source-backed copy, and full-size plus feed-size review.
---

# Typst Social Cover

Compose this Skill with Typst Authoring. A social graphic is a fixed-canvas document,
not a slide deck.

## Entry Mode

- `create`: create or improve a cover, social card, carousel, WeChat header, or sibling-ratio
  campaign asset. Run the shared workspace intent gate before writing.

## Workflow

1. Confirm the platform, exact dimensions, page or card count, required copy, assets, identity,
   call to action, privacy boundaries, and output formats. Never invent evidence or product state.
2. Read
   `typst-slides/references/seaslides/references/scenarios/social-cover.md` for the detailed
   workflow. Resolve its `templates/scenarios/social-cover` paths as
   `_shared/scenarios/social-cover`.
3. Read `_shared/scenarios/social-cover/index.json`. Choose a declared canvas and visual stance,
   then list category `social-cover` and inspect the exact
   `tylina:scenario/social-cover/...` template spec.
4. Materialize the complete leaf directory with `tylina_materialize_template`. Reuse its
   `template.typ`, entrypoint, and local assets; do not resize a 16:9 slide theme into a card.
5. Compress the source into one accurate hook and one audience move per page. Recompose each
   additional ratio in a sibling entry rather than mechanically scaling or cropping the first.
6. Validate each production canvas separately. Render at exact dimensions and inspect full size,
   around 360 px feed width, and in sequence. Check clipping, safe zones, glyphs, contrast, assets,
   factual integrity, and lower-edge resolution before export.

For an optional upstream helper, resolve the upstream reference's scripts directory to
`<skillsRoot>/typst-slides/scripts`, read `typst-slides/scripts/TYLINA.md`, and keep all work
inside the current workspace. Prefer Tylina MCP validation, rendering, main-file selection,
and export.

## Non-negotiables

- Use exact requested dimensions and independently compose each production ratio.
- Keep copy editable and source-backed; do not hide meaningful text inside SVG paths or images.
- Preserve asset provenance, privacy, and the distinction between evidence and decoration.
- Inspect every page at full and feed size; compilation alone is insufficient.
