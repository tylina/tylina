#set page(paper: "a4", margin: (x: 2.2cm, y: 1.9cm), numbering: "1")
#set text(size: 10.5pt, fill: rgb("#252936"))
#set par(leading: 0.72em, spacing: 0.82em)
#show link: set text(fill: rgb("#176b91"))
#show heading.where(level: 1): set text(size: 22pt, fill: rgb("#173b57"))
#show heading.where(level: 2): set text(size: 15pt, fill: rgb("#245877"))
#show raw.where(block: true): body => block(width: 100%, fill: rgb("#f0f0f0"), inset: 8pt, radius: 4pt, body)

= Workspaces and Files

You can use Tylina for a quick draft, a single Typst file, or a folder containing a complete project.

== Ways to begin

#table(
  columns: (1fr, 2.2fr),
  inset: 7pt,
  stroke: 0.5pt + rgb("#c8d5df"),
  table.header([*Type*], [*Best for*]),
  [Draft], [A new untitled document. Tylina saves it in the application's data folder.],
  [File], [One `.typ` file and resources stored beside it.],
  [Workspace], [A folder with several source files, images, fonts, data files, and other resources.],
)

Open the file sidebar, then choose *Open Typst file or folder*. Recently opened items appear below the current workspace.

== Main file and current file

The *main file* is the document Typst compiles. The *current file* is the file open in the source editor. They do not have to be the same.

- Click a file to open it in the source editor.
- Double-click a `.typ` file to make it the main file.
- If the document is not shown, check that the correct main file is selected.

== Use more than one source file

Keep reusable source beside your document and import it with a relative path:

```typst
#import "styles/report.typ": report
#import "sections/results.typ": results

#show: report.with(title: "Field Notes")
#results
```

Relative paths also work for images, bibliography files, CSV data, and other project resources.

== File operations

Use the file sidebar to create, rename, move, import, or delete items in the current workspace. Version History is saved in Tylina's application-data folder. The integrated terminal starts in the workspace folder.

#block(width: 100%, fill: rgb("#fff5dc"), inset: 8pt, radius: 4pt)[
  *Moving a project?* Keep its `.typ` files and resources together, and use relative paths whenever possible.
]
