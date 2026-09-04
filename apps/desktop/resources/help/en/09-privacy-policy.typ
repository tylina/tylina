#set page(paper: "a4", margin: (x: 2.2cm, y: 1.9cm), numbering: "1")
#set text(size: 10.5pt, fill: rgb("#252936"))
#set par(leading: 0.72em, spacing: 0.82em)
#show link: set text(fill: rgb("#176b91"))
#show heading.where(level: 1): set text(size: 22pt, fill: rgb("#173b57"))
#show heading.where(level: 2): set text(size: 15pt, fill: rgb("#245877"))
#show raw.where(block: true): body => block(width: 100%, fill: rgb("#f0f0f0"), inset: 8pt, radius: 4pt, body)

= Privacy Policy

_Applies to Tylina 0.3.1._

Tylina is proprietary desktop software developed by OrangeX4. This policy covers the Tylina desktop application. Websites and services opened from Tylina have their own privacy policies.

== Documents and application data

Tylina does not require an account. It does not upload your documents or workspace files to a Tylina service.

Files and folders stay in the locations you open. Drafts, preferences, recent items, local version history, and template settings are stored in Tylina's application-data folder on your device.

Tylina 0.3.1 does not include advertising, usage analytics, or automatic crash-report uploads.

== Network access

Tylina may use the network in the following situations:

- Template Gallery loads public package information and thumbnails from `packages.typst.org`.
- Tylina periodically reads its public update manifest and also checks it when you request an update check.
- Typst and Tinymist may download a package used by your document.
- Import Content may download an image from a public `http` or `https` address found in content you choose to import.
- Profiling may open a Tinymist trace in Perfetto after you start profiling.
- Website, Feedback, and links in documents open in your default browser.

Requests sent to third-party services are covered by the privacy policy of that service.

== Agent tools

Tylina starts an ACP Agent only after you explicitly choose one. The selected local Agent may read or modify workspace
files through its granted tools and may send prompts or document content to its configured provider. Its network and data
handling follow that Agent and provider's terms; Tylina does not proxy those requests through a Tylina service.

== Files, export, and terminal

Tylina reads files and folders that you choose to open or import. Export writes to a destination you choose.

The integrated terminal runs your local shell in the workspace folder. Commands entered in the terminal may read files, start programs, or access the network. Their behavior is outside Tylina's control.

== Feedback

The Feedback menu opens a GitHub issue form in your browser. Do not attach confidential documents, passwords, personal information, or private project material unless you intend to share it. Information sent through GitHub is handled under the #link("https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement")[GitHub Privacy Statement].

== Removing data

Removing an item from Recents does not delete the original file or folder. Deleting a draft removes that draft from Tylina. You may remove preferences, draft recovery data, and local version history by closing Tylina and deleting its application-data folder.

== Changes and contact

This policy may be updated when Tylina changes. Privacy questions can be submitted through the #link("https://github.com/tylina/tylina-issues")[Tylina feedback page].
