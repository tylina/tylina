#set page(paper: "a4", margin: (x: 2.2cm, y: 1.9cm), numbering: "1")
#set text(size: 10.5pt, fill: rgb("#252936"))
#set par(leading: 0.72em, spacing: 0.82em)
#show link: set text(fill: rgb("#176b91"))
#show heading.where(level: 1): set text(size: 22pt, fill: rgb("#173b57"))
#show heading.where(level: 2): set text(size: 15pt, fill: rgb("#245877"))
#show raw.where(block: true): body => block(width: 100%, fill: rgb("#f0f0f0"), inset: 8pt, radius: 4pt, body)

= What's New

_Tylina 0.4.0 development preview_

This development preview includes Tylina's document-first writing, project, presentation, and Agent features.

== Writing

- Write directly on the typeset page in Document view.
- Open Split view whenever you want the complete Typst source beside the document.
- Use Source Lens for a short piece of source, or the Preamble Area for imports and document settings.
- Insert headings, lists, links, references, math, images, tables, quotes, and footnotes from the menus or Quick Insert.

== Files and projects

- Start with a draft, open one `.typ` file, or open a folder as a workspace.
- Browse source files, images, fonts, data, and other resources in the file sidebar.
- Choose a main file for compilation while keeping another file open in the source editor.
- Reopen recent work, browse local version history, and use the Desktop terminal in the current workspace.

== Tools

- Create formulas and tables with visual editors.
- Find symbols and fonts, or make Mermaid and commutative diagrams.
- Import text, Markdown, HTML, TeX, MathML, and images.
- Export to PDF and other formats supported by Tinymist.

== Web and Harness

- The Web editor runs Typst in a browser Worker and shares Document, Split, tools, history and presentations with Desktop.
- Open GitHub projects and public GitLab projects, keep local working copies, or use the editor inside another Web application.
- Configure a browser model connection, such as DeepSeek, before starting its Agent.
- Harness offers browser WASM and server-native compilation with the same document tools and Skills.

== Desktop Agents and updates

- Tylina now uses an installed system Codex instead of bundling a separate Codex runtime.
- Choose a detected ACP Agent or configure your own command before starting a conversation.
- Use built-in Skills and MCP tools for Typst authoring, templates, validation, rendering, and export.
- Check for app updates in Tylina; background checks stay silent when no update is available.
- When both Tylina and another program edit a file, choose the external version, current changes, or Save As.

== Smaller downloads

Installer downloads are now more than 50% smaller while retaining the complete editor and native Typst workflow.

== Presentations

Slides Mode shows one page at a time while you edit. Presenter Mode opens a separate presentation window with speaker notes and controls.

#block(width: 100%, fill: rgb("#edf6fb"), inset: 8pt, radius: 4pt)[
  Open the file sidebar to read Quick Start, Typst Reference, and the other Help documents.
]
