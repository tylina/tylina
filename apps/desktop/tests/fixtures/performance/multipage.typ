#set page(width: 180pt, height: 120pt, margin: 12pt)
#set text(size: 9pt)

= Compact Multipage Fixture

Multipage edit target for repeatable warm input measurement.

#for page-index in range(12) {
  [
    == Page #page-index

    #lorem(30)
  ]
  if page-index < 11 {
    pagebreak()
  }
}
