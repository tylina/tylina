#set page(width: 300pt, height: 220pt, margin: 18pt)
#set text(size: 9pt)

// Long Preamble acceptance 01.
// Long Preamble acceptance 02.
// Long Preamble acceptance 03.
// Long Preamble acceptance 04.
// Long Preamble acceptance 05.
// Long Preamble acceptance 06.
// Long Preamble acceptance 07.
// Long Preamble acceptance 08.
// Long Preamble acceptance 09.
// Long Preamble acceptance 10.
// Long Preamble acceptance 11.
// Long Preamble acceptance 12.
// Long Preamble acceptance 13.
// Long Preamble acceptance 14.
// Long Preamble acceptance 15.
// Long Preamble acceptance 16.
// Long Preamble acceptance 17.
// Long Preamble acceptance 18.
// Long Preamble acceptance 19.
// Long Preamble acceptance 20.
// Long Preamble acceptance 21.
// Long Preamble acceptance 22.
// Long Preamble acceptance 23.
// Long Preamble acceptance 24.
// Long Preamble acceptance 25.
// Long Preamble acceptance 26.
// Long Preamble acceptance 27.
// Long Preamble acceptance 28.
// Long Preamble acceptance 29.
// Long Preamble acceptance 30.
// Long Preamble acceptance 31.
// Long Preamble acceptance 32.
// Long Preamble acceptance 33.
// Long Preamble acceptance 34.
// Long Preamble acceptance 35.
// Long Preamble acceptance 36.
// Long Preamble acceptance 37.
// Long Preamble acceptance 38.
// Long Preamble acceptance 39.
// Long Preamble acceptance 40.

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

#block(inset: 4pt)[
  #quote(block: true)[
    #grid(columns: (1fr, 1fr), gutter: 6pt)[
      #block(inset: 3pt)[Deep nested alpha includes *emphasis*, `code`, and $alpha + beta$.]
    ][
      Deep nested omega remains a separate provider target.
    ]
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
