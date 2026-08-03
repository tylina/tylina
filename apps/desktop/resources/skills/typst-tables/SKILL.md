---
name: typst-tables
description: Build and clarify semantic Typst tables while preserving every supplied value, header, unit, label, grouping, and source attribution.
---

# Typst Tables

Compose this Skill with Typst Authoring.

Before writing reader-visible text as a string, verify the API type. Prefer `[content]` when
the parameter accepts content; keep strings only where the signature actually requires `str`.

## Entry Modes

- `build`: create a semantic table from supplied data and the intended comparison. Choose
  headers, grouping, alignment, caption, labels, and spans without changing data meaning.
- `clarify`: improve an existing table's hierarchy, scan path, wrapping, and presentation.
  Preserve every value, unit, ordering constraint, missing-value meaning, and attribution.

## Contract

1. Use `table` for related data and `grid` only for layout.
2. Preserve every value, unit, header, label, order, missing-value meaning, and source.
   Never invent, interpolate, aggregate, or normalize data without explicit approval.
3. Use `table.header` for semantic headers. Use `table.cell(colspan:)` and
   `table.cell(rowspan:)` for spans, and keep cell order consistent with the declared columns.
4. Wrap a table in `figure` when it needs a caption, label, or document reference.
5. Reuse custom table wrappers ending in `-table` or `.table` when the workspace owns their
   style. Read the actual definition or provider-resolved call before editing its cells.
6. Validate and visually inspect width, wrapping, alignment, spans, repeated headers,
   captions, and page breaks.

Read a package recipe under `${TYLINA_SKILLS_ROOT}/_shared/packages` only when native `table`
cannot express the requested input or the workspace already uses that package.
