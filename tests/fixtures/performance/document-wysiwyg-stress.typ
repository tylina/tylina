#set page(width: 360pt, height: 560pt, margin: 22pt)
#set text(size: 10pt)
#let stress-card(body) = block(
  inset: 6pt,
  radius: 3pt,
  fill: luma(245),
  body,
)

= Document WYSIWYG stress

Stress click target remains visible after a pointer placement.

Stress double click target remains a normal editable text span.

Stress arrow target continues across several source lines so vertical and horizontal
navigation both have rendered neighbours without depending on a source-line boundary.

Stress selection target remains long enough for a real pointer drag.

Stress input target remains valid after printable text is inserted.

Stress backspace target remains valid after one text deletion.

Stress delete target remains valid after one forward deletion.

Stress enter target remains valid after a paragraph insertion.

Stress clipboard copy target remains a standalone rendered phrase.

Stress clipboard paste target remains valid after source-aware paste.

Stress IME target remains valid after a composition commit.

#block(width: 80pt)[
  #set text(size: 20pt)
  Alpha beta
]

#stress-card[
  Stress Lens target remains valid after a Source Lens transaction.
]
