#set page(width: 300pt, height: 220pt, margin: 18pt)
#set text(size: 9pt)

#let matrix-theorem(title, body) = block(
  width: 100%,
  inset: 6pt,
  stroke: 0.6pt + rgb("#5b6b8c"),
  radius: 3pt,
  [*#title* #body],
)

= Interaction matrix <matrix-heading>

Matrix paragraph alpha continues across
multiple source lines without a paragraph break and keeps a stable visual caret.

#block(
  width: 100%,
  inset: 6pt,
  fill: rgb("#f4f6fa"),
)[
  Nested content alpha lives inside an outer block.

  #grid(columns: (1fr, 1fr), gutter: 8pt)[
    Nested left alpha.
  ][
    Nested right alpha.
  ]
]

#figure(
  table(
    columns: (1fr, 1fr),
    align: (left, center),
    inset: 4pt,
    [Table alpha], [Table beta],
    [Table gamma], [Table delta],
  ),
  caption: [Figure caption alpha remains editable.],
) <matrix-figure>

#matrix-theorem([Matrix theorem], [
  Theorem body alpha remains editable inside generated content.
]) <matrix-theorem-label>

== Partial copy heading

#quote(block: true)[
  Partial copy quote alpha remains inside its complete quote structure.
]

#pagebreak()

Cross page anchor alpha starts the second physical page.

#pagebreak()

Cross page focus omega starts the following physical page.
