#set page(paper: "a4", margin: 18mm)
#set text(size: 10pt)
#set par(justify: true, leading: 0.72em)

= Incremental Renderer Paper Fixture

Performance paper edit target for repeatable warm input measurement.

#let section-body(index) = [
  #heading(level: 2)[Section #index]

  #for paragraph in range(7) [
    #lorem(90)

  ]

  #figure(
    table(
      columns: (1fr, 1fr, 2fr),
      [Metric], [Value], [Notes],
      [Section], [#index], [Incremental rendering fixture],
      [Rows], [7], [Repeated mixed document content],
    ),
    caption: [Synthetic benchmark table for section #index],
  )
]

#for section in range(18) {
  section-body(section)
}
