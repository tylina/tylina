#import "@preview/mitex:0.2.7": mitex
#import "@preview/theorion:0.4.0": *
#import "@preview/fletcher:0.5.8" as fletcher: diagram, node, edge
#import "@preview/merman:0.1.0": mermaid
#import "@preview/touying:0.7.4": cols

#show: show-theorion
#show raw.where(lang: "mermaid"): mermaid
#set page(width: 420pt, height: 520pt, margin: 18pt)
#set text(size: 10pt)

= Generated semantic interaction fixture

Generated semantics edit target for repeatable warm input measurement.

#cols[
  #mitex(`\int_0^1 x^2 \, dx = \frac{1}{3}`)

  #v(0.25em)

  Left-column generated formula.
][
  #block(width: 100%, inset: 10pt, stroke: 0.5pt)[
    *Disjoint semantic surface*

    The right column must not absorb a click on the left formula.
  ]
]

#theorem(title: "Generated theorem surface")[
  The theorem frame, title, and body remain one source-backed structure.
]

#diagram(
  node-stroke: 1pt,
  spacing: (2cm, 1.2cm),
  node((0, 0), [Start], shape: rect, fill: rgb("#E3F2FD")),
  node((1, 0), [Target], shape: rect, fill: rgb("#C8E6C9")),
  edge((0, 0), (1, 0), "->", label: [flow]),
)

```mermaid
flowchart TD
  A[Select generated diagram] --> B[Open Lens explicitly]
```

#rect(
  width: 72pt,
  height: 24pt,
  fill: rgb("#E8EAF6"),
)[Copy structure]

== Copy heading

#quote(block: true)[
  Copy quote completion
]

#figure(
  table(
    columns: (2fr, 1fr, 1fr, 1.5fr),
    align: (left, center, center, left),
    inset: 7pt,
    stroke: rgb("#e5e7eb"),
    fill: (x, y) => if y == 0 { rgb("#eef2ff") },
    [*Stage*], [*Tasks*], [*Progress*], [*Status*],
    [copy-test], [copy-text], [100%], [Done],
    [Writing], [12], [75%], [In progress],
    [Review], [4], [25%], [Not started],
  ),
  caption: [Custom source-style table interaction],
)
