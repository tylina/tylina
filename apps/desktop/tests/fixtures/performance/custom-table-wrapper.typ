#set page(width: 420pt, height: 320pt, margin: 18pt)
#set text(size: 10pt)

= Custom table wrapper

Custom table wrapper edit target.

#let project-table(..args) = table(
  align: (left, center, center, left),
  inset: 7pt,
  stroke: rgb("#e5e7eb"),
  fill: (x, y) => if y == 0 { rgb("#eef2ff") },
  ..args,
)

#figure(
  project-table(
    columns: (2fr, 1fr, 1fr, 1.5fr),
    [*Stage*], [*Tasks*], [*Progress*], [*Status*],
    [Planning], [8], [100%], [Done],
    [Writing], [12], [75%], [In progress],
    [Review], [4], [25%], [Not started],
  ),
  caption: [Custom wrapper table interaction],
)
