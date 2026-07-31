#set page(paper: "a4", margin: (x: 2.2cm, y: 1.9cm), numbering: "1")
#set text(size: 10.5pt, fill: rgb("#252936"))
#set par(leading: 0.72em, spacing: 0.82em)
#show link: set text(fill: rgb("#176b91"))
#show heading.where(level: 1): set text(size: 22pt, fill: rgb("#173b57"))
#show heading.where(level: 2): set text(size: 15pt, fill: rgb("#245877"))
#show raw.where(block: true): body => block(width: 100%, fill: rgb("#f0f0f0"), inset: 8pt, radius: 4pt, body)

= Change Log

== 0.1.0 — Development Preview

=== Editor

- Added Document and Split views.
- Added direct writing and selection on the typeset page.
- Added Source Lens and the Preamble Area for editing Typst code near the document.
- Added Quick Insert, formatting commands, contextual tools, and Chinese input-method support.

=== Files and projects

- Added drafts, single-file projects, and folder workspaces.
- Added the file sidebar, recent projects, main-file selection, and multi-file source editing.
- Added local version history, templates, resource import, and an integrated terminal.
- Added Typst code completion, diagnostics, formatting, navigation, and package support through Tinymist.

=== Writing tools

- Added visual editors for formulas, tables, Mermaid diagrams, and commutative diagrams.
- Added symbol search, handwriting recognition, a font browser, document statistics, and document setup.
- Added import for plain text, Markdown, HTML, TeX, MathML, and images.
- Added PDF export and the Export Tool for other supported formats.

=== Presentation and application

- Added Slides Mode and Presenter Mode with speaker notes.
- Added English and Simplified Chinese interface languages.
- Added light, dark, and system appearance settings.
- Added built-in Help, Credits, Change Log, Privacy Policy, Website, and Feedback items.

Tylina 0.1.0 is still under development. Features and interface details may change before release.

Visit the #link("https://tylina.github.io/")[Tylina website] for current product information.
