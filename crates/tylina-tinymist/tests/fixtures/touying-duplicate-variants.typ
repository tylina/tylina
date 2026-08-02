#import "@preview/touying:0.7.4": *
#import themes.simple: *

#show: simple-theme.with(
  aspect-ratio: "16-9",
  config-page(width: 320pt, height: 180pt),
)
#set text(size: 12pt)

#title-slide[
  = Variant deck

  Title slide body.
]

= Foundations

== Implicit heading slide

Implicit slide body.

#speaker-note[Keep this note with the implicit slide.]

#slide[
  Explicit content-block slide.
]

#focus-slide[
  Focus slide from the active theme.
]

#slide(
  repeat: 3,
  self => [
    Callback slide overlay #self.subslide.
  ],
)
