#set page(paper: "a4", margin: (x: 2.2cm, y: 1.9cm), numbering: "1")
#set text(size: 10.5pt, fill: rgb("#252936"))
#set par(leading: 0.72em, spacing: 0.82em)
#show link: set text(fill: rgb("#176b91"))
#show heading.where(level: 1): set text(size: 22pt, fill: rgb("#173b57"))
#show heading.where(level: 2): set text(size: 15pt, fill: rgb("#245877"))
#show raw.where(block: true): body => block(width: 100%, fill: rgb("#f0f0f0"), inset: 8pt, radius: 4pt, body)

= Privacy Policy

_Applies to Tylina 0.4.1._

Tylina is open-source software developed by OrangeX4 and contributors. This document describes the Desktop application and standalone Web editor. Embedded editors also use the storage and services supplied by their containing application; those applications and external services have their own privacy policies.

== Documents and application data

The standalone editor does not require a Tylina account or upload documents to a Tylina document-storage service. Connecting an Agent or GitHub account explicitly enables the data transfers described below.

Desktop files stay in the locations you open; drafts, preferences and history use Tylina's application-data folder. Web documents, imported project copies and history use the current browser's local storage. Web compilation normally runs locally in a Worker.

When you explicitly recognize scanned PDF pages, Tylina renders and recognizes those pages on this device. Page images are not sent to a remote OCR service. The bundled recognition runtime and selected language models may be cached by the browser.

An embedded editor sends saves to its containing application. The Harness plugin saves to the selected project; its native variant also sends compilation snapshots to the Harness server.

Tylina 0.4.1 does not include advertising, usage analytics, or automatic crash-report uploads.

== Network access

Tylina may use the network in the following situations:

- Template Gallery loads public package information and thumbnails from `packages.typst.org`.
- Desktop periodically reads its public update manifest and also checks it when you request an update check.
- Typst and Tinymist may download a package used by your document.
- Import Content may download an image from a public `http` or `https` address found in content you choose to import.
- Desktop profiling may open a Tinymist trace in Perfetto after you start profiling.
- Web downloads its application, fonts, Help and other packaged assets as needed; verified derived assets may be cached locally.
- Opening a Web repository downloads its content and history from GitHub or the selected GitLab instance. GitHub push sends local commits to that repository. GitLab edits and commits currently remain in this browser; they are not uploaded.
- Website, Feedback, and document links open in a browser.

Requests sent to third-party services are covered by the privacy policy of that service.

== Agent tools

Desktop starts an ACP Agent only after you explicitly choose one. The selected local Agent may read or modify workspace
files through its granted tools and may send prompts or document content to its configured provider. Its network and data
handling follow that Agent and provider's terms; Tylina does not proxy those requests through a Tylina service.

The Web Agent sends messages, selected document context and tool receipts to the model API you configure when you start a turn. Its API key is separate from document files, exported ZIP archives, workspace URLs and version history. Disconnect the model connection to remove its saved credential. Harness conversations use the Harness Agent and its configured provider.

== Files, export, and terminal

Tylina reads files and folders that you choose to open or import. Desktop exports to your chosen destination; Web uses browser downloads.

The Desktop integrated terminal runs your local shell in the workspace folder. Commands entered in the terminal may read files, start programs, or access the network. Their behavior is outside Tylina's control.

== Feedback

The Feedback menu opens a GitHub issue form in your browser. Do not attach confidential documents, passwords, personal information, or private project material unless you intend to share it. Information sent through GitHub is handled under the #link("https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement")[GitHub Privacy Statement].

== Removing data

Removing an item from Recents does not delete the original file or folder. Deleting a draft removes that draft from Tylina. You may remove preferences, draft recovery data, and local version history by closing Tylina and deleting its application-data folder.

Clearing Tylina site data removes browser workspaces, local history, settings and caches. Download a ZIP backup before clearing it. It does not delete a remote GitHub repository or the project managed by an embedding host.

== Changes and contact

This policy may be updated when Tylina changes. Privacy questions can be submitted through the #link("https://github.com/tylina/tylina/issues")[Tylina feedback page].
