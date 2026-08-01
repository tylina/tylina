#import "@preview/mitex:0.2.7": mitex
#import "@preview/theorion:0.4.0": *
#import "@preview/fletcher:0.5.8" as fletcher: diagram, node, edge
#import "@preview/merman:0.1.0": mermaid

#show: show-theorion
#show raw.where(lang: "mermaid"): mermaid
#set page(width: 420pt, height: 520pt, margin: 18pt)
#set text(size: 10pt)

= Generated semantic interaction fixture

Generated semantics edit target for repeatable warm input measurement.

#mitex(`\int_0^1 x^2 \, dx = \frac{1}{3}`)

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

#table(columns: 2, [copy-test], [copy-text])
