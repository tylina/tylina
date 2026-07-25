#import "@preview/lilaq:0.6.0" as lq

#set page(width: 320pt, height: 240pt, margin: 16pt)
#set text(size: 9pt)

= Lilaq performance fixture

Lilaq edit target for repeatable warm input measurement.

#for page-index in range(4) [
  #lq.diagram(
    width: 7cm,
    height: 4.2cm,
    title: [Series #page-index],
    xlabel: [X axis],
    ylabel: [Y axis],
    legend: (position: top),
    xlim: (0, 3),
    ylim: (0, 9),
    lq.plot(
      (0, 1, 2, 3),
      (0, 1, 4, 9),
      mark: "o",
      color: blue,
      label: [Quadratic],
    ),
  )
  #if page-index < 3 {
    pagebreak()
  }
]
