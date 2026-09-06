#set page(paper: "a4", margin: (x: 2.2cm, y: 1.9cm), numbering: "1")
#set text(size: 10.5pt, fill: rgb("#252936"))
#set par(leading: 0.72em, spacing: 0.82em)
#show link: set text(fill: rgb("#176b91"))
#show heading.where(level: 1): set text(size: 22pt, fill: rgb("#173b57"))
#show heading.where(level: 2): set text(size: 15pt, fill: rgb("#245877"))
#show raw.where(block: true): body => block(width: 100%, fill: rgb("#f0f0f0"), inset: 8pt, radius: 4pt, body)

= More Topics

== Working with source

Use Source Lens for a short section near the current selection. Use the Preamble Area for imports and settings before the first visible part of the document. Open Split for larger changes, search and replace, or work across several files.

Split also provides completion, error messages, formatting, navigation, and other editing help from Tinymist.

== Slides and Presenter

Turn on *View → Slides Mode* to show one page at a time while editing. Press `F5` for Presenter Mode, which opens presentation controls and a separate audience window.

== Where files are stored

- Desktop files and folders stay in the locations you opened. Desktop drafts, preferences and history use Tylina's application-data folder.
- Web documents, imported project copies and history use this browser's local storage. Clearing site data removes these copies. Use *Download ZIP* for an independent backup.
- Embedded editors save through their containing application; Harness uses the selected project directory.
- Removing a Desktop file or folder from Recents does not delete the original. Deleting a draft removes its local copy.

== Offline Help

Web downloads the selected language's Help documents when you first open Help. They become a local workspace you can read and edit without another Help download. Switching Help pages preserves your edits. An updated Help edition creates a separate copy, so it does not overwrite earlier notes.

An embedded editor opens Help in a separate window, preserving the host project. Initial application loading, uncached fonts and packages can still require a connection.

== Learn Typst

#table(
  columns: (1.15fr, 2fr),
  inset: 7pt,
  stroke: 0.5pt + rgb("#c8d5df"),
  [*Tutorial*], [#link("https://typst.app/docs/tutorial/")[typst.app/docs/tutorial]],
  [*Language reference*], [#link("https://typst.app/docs/reference/")[typst.app/docs/reference]],
  [*Syntax*], [#link("https://typst.app/docs/reference/syntax/")[typst.app/docs/reference/syntax]],
  [*Packages*], [#link("https://typst.app/universe/")[typst.app/universe]],
)

== Troubleshooting

- If no document appears, check the main file in the file sidebar.
- If an image or data file is missing, check its path and letter case.
- If text uses the wrong font, open *Tools → Fonts…* and confirm that the font is available. Import font files into a Web workspace when needed.
- If a package cannot be found, check the package name, version, and network connection.
- If a section is difficult to edit on the page, open Source Lens or Split and edit its source.

Visit the #link("https://tylina.github.io/")[Tylina website] for further Help and product information.
