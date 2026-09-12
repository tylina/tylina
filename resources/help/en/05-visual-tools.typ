#set page(paper: "a4", margin: (x: 2.2cm, y: 1.9cm), numbering: "1")
#set text(size: 10.5pt, fill: rgb("#252936"))
#set par(leading: 0.72em, spacing: 0.82em)
#show link: set text(fill: rgb("#176b91"))
#show heading.where(level: 1): set text(size: 22pt, fill: rgb("#173b57"))
#show heading.where(level: 2): set text(size: 15pt, fill: rgb("#245877"))
#show raw.where(block: true): body => block(width: 100%, fill: rgb("#f0f0f0"), inset: 8pt, radius: 4pt, body)

= Visual Tools

Visual tools make it easier to create formulas, tables, diagrams, and other content that can be awkward to type by hand.

== Quick Insert

Press `Cmd/Ctrl + Shift + I`, or click the `+` beside an empty paragraph. Search for an item, then choose a structure or open one of the visual tools.

== Formulas and symbols

- *Visual Formula* lets you enter a formula, see its preview, and review the Typst source before inserting it.
- Choose Tylax for Typst math or MiTeX when you want to keep LaTeX in the document.
- *Symbol Picker* lets you search or draw a symbol, then inserts its Typst name.

== Tables

*Visual Table* creates a `table`, or a `figure` containing a table and caption. You can add and remove rows or columns, edit cells, and paste a rectangular range copied from a spreadsheet.

```typst
#table(
  columns: (1fr, auto),
  table.header([*Item*], [*Count*]),
  [Drafts], [3],
  [Reviews], [2],
)
```

For tables that use custom functions or advanced styling, open Source Lens or Split.

== Diagrams

- *Mermaid Diagram* provides templates, a source editor, and a preview. New flowcharts can also be arranged on a node canvas.
- *Commutative Diagram* opens the bundled Quiver editor and inserts Fletcher code into the document.

If a diagram cannot be reopened in a visual editor, its source can still be edited in Split.

== Import Content

Choose *File → Import Content…* to import plain text, Markdown, Typst, HTML, TeX, MathML, or an image. Check the preview and source, then insert the result at the current position.

#block(width: 100%, fill: rgb("#edf6fb"), inset: 8pt, radius: 4pt)[
  *Tip:* Use the Source tab in a visual tool to review the Typst it will insert.
]
