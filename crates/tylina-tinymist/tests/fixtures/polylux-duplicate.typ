#import "@preview/polylux:0.4.0": *

#set page(paper: "presentation-16-9")
#set text(size: 18pt)

#let deck-card(title, body) = slide[
  #text(size: 24pt, weight: "bold", title)
  #v(1em)
  #body
]

#slide[
  = Polylux title

  A source-owned title slide.
]

#slide[
  == Static slide

  A source-owned static slide.
]

#slide[
  == Overlay slide

  Always visible.

  #uncover(2)[Visible on the second overlay.]
  #only(3)[Visible only on the third overlay.]
]

#deck-card([Custom wrapper], [
  A source-owned custom wrapper whose name does not end in slide.
])
