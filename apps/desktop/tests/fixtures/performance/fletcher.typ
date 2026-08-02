#import "@preview/fletcher:0.5.8" as fletcher: diagram, node, edge
#let navigation-label(value) = value

#set page(width: 320pt, height: 220pt, margin: 16pt)
#set text(size: 9pt)

= Fletcher performance fixture

Fletcher edit target for repeatable warm input measurement.

#navigation-label(`Fletcher raw navigation`)

#for page-index in range(4) [
  #diagram(
    node-stroke: 1pt,
    spacing: (2cm, 1.2cm),
    node((0, 0), [Start #page-index], shape: rect, fill: rgb("#E3F2FD")),
    node((1, 0), [Review], shape: rect, fill: rgb("#FFF3E0")),
    node((2, 0), [Done], shape: rect, fill: rgb("#C8E6C9")),
    edge((0, 0), (1, 0), "->", label: [compile]),
    edge((1, 0), (2, 0), "->", label: [render]),
  )
  #if page-index < 3 {
    pagebreak()
  }
]
