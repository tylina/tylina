#set page(paper: "a4", margin: (x: 2.2cm, y: 1.9cm), numbering: "1")
#set text(size: 10.5pt, fill: rgb("#252936"))
#set par(leading: 0.72em, spacing: 0.82em)
#show link: set text(fill: rgb("#176b91"))
#show heading.where(level: 1): set text(size: 22pt, fill: rgb("#173b57"))
#show heading.where(level: 2): set text(size: 15pt, fill: rgb("#245877"))
#show raw.where(block: true): body => block(width: 100%, fill: rgb("#f0f0f0"), inset: 8pt, radius: 4pt, body)

= Quick Start

Thank you for trying Tylina. This guide covers the basics of writing, opening files, and exporting a document.

== Create or open a document

Choose *File → New* for a draft. To work with an existing project, choose *File → Open* and select either a `.typ` file or a folder.

Tylina opens in Document view. Click the page and start typing, or switch to Split view to edit the complete source.

== Write a small document

```typst
= A short report

This paragraph contains *strong text*, _emphasis_,
and `inline raw text`.

== Checklist

- Collect the material
- Write the first draft
- Review the result

The area of a circle is $A = pi r^2$.
```

A blank line starts a new paragraph. Add more `=` characters for lower-level headings. Start a line with `-` for a bullet list or `+` for a numbered list.

== Editing views

- *Document* — write and select text on the typeset page.
- *Source Lens* — edit the source for the current part of the document.
- *Preamble Area* — edit imports, `set` rules, and other source before the first visible content.
- *Split* — use the full source editor and the document together.

== Useful shortcuts

#table(
  columns: (1.35fr, 1.8fr),
  inset: 7pt,
  stroke: 0.5pt + rgb("#c8d5df"),
  table.header([*Shortcut*], [*Action*]),
  [`Cmd/Ctrl + Shift + I`], [Open Quick Insert],
  [`Cmd/Ctrl + P`], [Show or hide the Preamble Area],
  [`Cmd/Ctrl + Enter`], [Add a paragraph below the current block],
  [`Cmd/Ctrl + Shift + Enter`], [Insert a page break],
  [`Cmd/Ctrl + F5`], [Turn Slides Mode on or off],
  [`F5`], [Open Presenter Mode],
)

== Export

Choose *File → Export → Export as PDF* to create a PDF. Open *Export Tool* when you need another format or more options.

#block(width: 100%, fill: rgb("#fff5dc"), inset: 8pt, radius: 4pt)[
  *Tip:* Open Split whenever you need to see or change every line of the document.
]
