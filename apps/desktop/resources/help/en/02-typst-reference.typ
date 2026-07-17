#set page(paper: "a4", margin: (x: 2.2cm, y: 1.9cm), numbering: "1")
#set text(size: 10.5pt, fill: rgb("#252936"))
#set par(leading: 0.72em, spacing: 0.82em)
#show link: set text(fill: rgb("#176b91"))
#show heading.where(level: 1): set text(size: 22pt, fill: rgb("#173b57"))
#show heading.where(level: 2): set text(size: 15pt, fill: rgb("#245877"))
#show raw.where(block: true): body => block(width: 100%, fill: rgb("#f0f0f0"), inset: 8pt, radius: 4pt, body)

= Typst Reference

Typst combines simple markup, mathematical notation, and scripting. This page is a short reference for the syntax used most often in documents.

== Text and structure

#table(
  columns: (1.05fr, 1.25fr, 1.9fr),
  inset: 6pt,
  stroke: 0.5pt + rgb("#c8d5df"),
  table.header([*Structure*], [*Source*], [*Result*]),
  [Heading], [`= Heading`], [A section heading],
  [Strong], [`*important*`], [Strong emphasis],
  [Emphasis], [`_term_`], [Emphasized text],
  [Bullet list], [`- item`], [An unordered list],
  [Numbered list], [`+ item`], [An ordered list],
  [Term list], [`/ Term: meaning`], [A term and its description],
  [Label], [`<result>`], [A location that can be referenced],
  [Reference], [`@result`], [A reference to a label],
)

Use a blank line to begin a new paragraph. Put a backslash at the end of a line for an explicit line break.

== Code

A `#` begins a code expression inside normal text. Function arguments use code, while square brackets contain document content.

```typst
#set text(size: 11pt)

#let callout(title, body) = block(
  inset: 10pt,
  fill: luma(95%),
)[*#title* \ #body]

#callout("Note")[Content can contain *markup*.]
```

Use `set` rules to change the style of following elements. Use `show` rules when you want to change how matching content is displayed.

== Math

Dollar signs enclose math. Write delimiters close to the content for inline math such as $x^2 + y^2$. Add spaces just inside them for a displayed equation:

$ integral_0^1 x^2 dif x = 1/3 $

Typst provides named symbols such as `alpha`, attachments such as `x_1` and `x^2`, fractions with `/`, and functions such as `sqrt`, `sum`, and `mat`.

== Page and text settings

```typst
#set page(paper: "a4", margin: 2cm)
#set text(size: 11pt)
#set par(justify: true, leading: 0.7em)
#show heading.where(level: 1): set text(fill: navy)
```

For the complete language reference, visit #link("https://typst.app/docs/")[Typst Documentation].
