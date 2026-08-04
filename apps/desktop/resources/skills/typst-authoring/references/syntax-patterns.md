# Typst Syntax Patterns

Use these patterns as a lookup aid, then validate them with the workspace's real compiler.
They are adapted from Tinymist's canonical grammar examples and the progressive reference
structure of `claude-skill-typst`.

## Markup

```typ
= Heading
== Subheading

*Strong*, _emphasis_, `inline raw`, and $x^2 + y^2$.

- Bullet
+ Numbered item
/ Term: Definition

#figure(
  image("asset.png", width: 70%),
  caption: [Source-backed caption],
) <figure-label>

See @figure-label.
```

Typst strong uses one `*` on each side. A display equation has spaces inside its delimiters:
`$ x^2 + y^2 $`. Headings use `=`, not Markdown `#`.

## Content and Code Modes

Inside `[...]`, prose is markup and embedded code needs `#`:

```typ
#block(inset: 8pt)[
  Text with #strong[semantic content].
  #align(center)[Centered content]
]
```

Inside `{...}` and function argument lists, expressions are already code:

```typ
#let panel(body) = {
  block(width: 100%, inset: 8pt, body)
}
```

Do not add `#` mechanically. Every edit must respect the actual syntax mode reported by
the parser/compiler.

Use `#(...)` when a compound code expression needs an explicit boundary inside markup, and use
`#{...}` for multiple code statements. To return from code to markup, use `[content]`. For the
complete boundary matrix, read `${TYLINA_SKILLS_ROOT}/_shared/docs/typst/language-modes.md`.

## Tables

```typ
#table(
  columns: (1fr, 2fr),
  align: (left, right),
  table.header([Item], [Value]),
  [Alpha], [10],
  [Beta], [20],
)
```

Use `table.cell(colspan:)` and `table.cell(rowspan:)` for semantic spans. Use `grid` for
layout, not for related data.

When a table is nested in another function's argument list, the nested call is already in code
mode:

```typ
#figure(
  table(columns: 2, [Item], [Value]),
  caption: [Source-backed caption],
)
```

Read `${TYLINA_SKILLS_ROOT}/_shared/docs/typst/tables.md` before changing cell modes, spans, or a
provider-confirmed custom table.

## Labels, References, and Bibliography

```typ
== Result <result>

See @result and cite @source-key.

#bibliography("references.bib")
```

Keep labels attached to the semantic element they identify. Reuse bibliography files and
keys; never fabricate a reference record.

## Reusable Styling

```typ
#set text(size: 11pt)
#show heading.where(level: 1): set text(weight: "bold")

#let notice(body) = block(
  width: 100%,
  inset: 10pt,
  radius: 4pt,
  fill: luma(245),
  body,
)
```

Put repeated presentation in `set`, `show`, or a reusable function. Keep one-off content
structure in the document body.

## Validation

Prefer Tylina's real provider tools:

1. `tylina_validate_document` for structured compile diagnostics.
2. `tylina_render_summary` for page count and geometry.
3. `tylina_render_overview` only to locate suspicious pages.
4. `tylina_render_page` for readable visual inspection.

HTML or raw SVG can be a diagnostic aid, but neither replaces the canonical Typst source or
rendered page review.
