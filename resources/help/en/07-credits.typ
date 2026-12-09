#set page(paper: "a4", margin: (x: 2.2cm, y: 1.9cm), numbering: "1")
#set text(size: 10pt, fill: rgb("#252936"))
#set par(leading: 0.72em, spacing: 0.76em)
#show link: set text(fill: rgb("#176b91"))
#show heading.where(level: 1): set text(size: 22pt, fill: rgb("#173b57"))
#show heading.where(level: 2): set text(size: 15pt, fill: rgb("#245877"))
#show heading.where(level: 3): set text(size: 11.5pt, fill: rgb("#2c607c"))
#show raw.where(block: true): body => block(width: 100%, fill: rgb("#f0f0f0"), inset: 8pt, radius: 4pt, body)

= Credits

#link("https://tylina.github.io/")[Tylina] is developed by #link("https://github.com/OrangeX4")[OrangeX4]. Released under the MIT License. #link("https://github.com/tylina/tylina")[Source code].

The following software is used in Tylina. Thank you to its authors and contributors.

== Typst and document support

=== #link("https://github.com/typst/typst")[Typst 0.15.0]

Created by the Typst Project Developers. Typst provides the language, compiler, standard library, layout, and document export.

*License:* #link("https://github.com/typst/typst/blob/main/LICENSE")[Apache-2.0]

=== #link("https://github.com/Myriad-Dreamin/tinymist")[Tinymist]

Created by Myriad-Dreamin, Nathan Varner, and contributors. Tinymist provides compilation, code completion, diagnostics, formatting, project support, and export.

*License:* #link("https://github.com/Myriad-Dreamin/tinymist/blob/main/LICENSE")[Apache-2.0]

=== #link("https://github.com/Myriad-Dreamin/typst.ts")[typst.ts / Reflexo 0.8.0-rc3]

Created by Myriad-Dreamin and contributors. It displays compiled Typst pages in the editor.

*License:* #link("https://github.com/Myriad-Dreamin/typst.ts/blob/main/LICENSE")[Apache-2.0]

=== #link("https://github.com/typstyle-rs/typstyle")[Typstyle 0.14.4]

Created by Wenzhuo Liu, QuadnucYard, and contributors. Typstyle formats Typst code.

*License:* #link("https://github.com/typstyle-rs/typstyle/blob/master/LICENSE")[Apache-2.0]

=== #link("https://github.com/serde-rs/serde")[Serde and serde_json]

Created by David Tolnay and contributors. These libraries handle data serialization in the native Typst service.

*License:* #link("https://github.com/serde-rs/serde#license")[MIT OR Apache-2.0]

== Agent Skills and presentation resources

=== #link("https://github.com/vercel/ai")[AI SDK 7.0.93]

Created by Vercel and contributors. The browser Agent uses ToolLoopAgent for model and tool orchestration; conversations and document tools run in the browser.

*License:* #link("https://github.com/vercel/ai/blob/main/LICENSE")[Apache-2.0]

=== #link("https://github.com/touying-typ/seaslides")[SeaSlides]

Tylina's complex slides Skill and bundled theme resources are derived from SeaSlides. The
current synchronized baseline is `e17f6dbc6d8304ccb42312a481dec62e5e831938`.

*License:* #link("https://github.com/touying-typ/seaslides/blob/e17f6dbc6d8304ccb42312a481dec62e5e831938/README.md#license")[MIT]

== Desktop interface and editing

=== #link("https://github.com/electron/electron")[Electron 43]

Electron provides the desktop runtime, windows, menus, dialogs, and application packaging.

*License:* #link("https://github.com/electron/electron/blob/main/LICENSE")[MIT]

=== #link("https://github.com/facebook/react")[React and React DOM 19]

Created by Meta and contributors. React is used to build the Tylina interface.

*License:* #link("https://github.com/facebook/react/blob/main/LICENSE")[MIT]

=== #link("https://github.com/microsoft/monaco-editor")[Monaco Editor 0.55.1]

Created by Microsoft and contributors. Monaco powers the source editor in Split view and other source panels.

*License:* #link("https://github.com/microsoft/monaco-editor/blob/main/LICENSE.txt")[MIT]

=== #link("https://github.com/microsoft/vscode-textmate")[vscode-textmate] and #link("https://github.com/microsoft/vscode-oniguruma")[vscode-oniguruma]

Created by Microsoft and contributors. They provide TextMate grammar support and syntax highlighting in source editors.

*Licenses:* #link("https://github.com/microsoft/vscode-textmate/blob/main/LICENSE.md")[vscode-textmate — MIT] and #link("https://github.com/microsoft/vscode-oniguruma/blob/main/LICENSE.txt")[vscode-oniguruma — MIT]

=== #link("https://github.com/tabler/tabler-icons")[Tabler Icons 3.44.0]

Created by Paweł Kuna and contributors. Tabler Icons provides the icons used throughout the interface.

*License:* #link("https://github.com/tabler/tabler-icons/blob/main/LICENSE")[MIT]

=== #link("https://github.com/xtermjs/xterm.js")[xterm.js 6.0.0]

Created by the xterm.js authors and contributors. xterm.js displays the workspace terminal.

*License:* #link("https://github.com/xtermjs/xterm.js/blob/master/LICENSE")[MIT]

=== #link("https://github.com/microsoft/node-pty")[node-pty 1.2.0-beta.14]

Created by Microsoft and contributors. node-pty connects the integrated terminal to the local shell.

*License:* #link("https://github.com/microsoft/node-pty/blob/main/LICENSE")[MIT]

=== #link("https://github.com/xyflow/xyflow")[React Flow / XYFlow 12.11.2]

Created by the XYFlow team and contributors. XYFlow provides the node-and-connection canvas used by the flowchart editor.

*License:* #link("https://github.com/xyflow/xyflow/blob/main/LICENSE")[MIT]

== Math, symbols, and import

=== #link("https://github.com/arnog/mathlive")[MathLive 0.110.0]

Created by Arno Gourdol and contributors. MathLive provides the interactive formula field.

*License:* #link("https://github.com/arnog/mathlive/blob/master/LICENSE.txt")[MIT]

=== #link("https://github.com/QuarticCat/detypify")[Detypify 0.2.4]

Created by QuarticCat and contributors. Detypify recognizes hand-drawn Typst symbols on the device.

*License:* #link("https://github.com/QuarticCat/detypify#license")[MIT]

=== #link("https://github.com/microsoft/onnxruntime")[ONNX Runtime Web 1.17.1]

Created by Microsoft and contributors. ONNX Runtime Web runs the Detypify recognition model.

*License:* #link("https://github.com/microsoft/onnxruntime/blob/main/LICENSE")[MIT]

=== #link("https://github.com/SabrinaJewson/cmarker.typ")[cmarker.typ]

Created by Sabrina Jewson and contributors. cmarker converts CommonMark documents to Typst.

*License:* #link("https://github.com/SabrinaJewson/cmarker.typ/blob/main/LICENSE")[MIT]

=== #link("https://github.com/markdown-it-rust/markdown-it")[markdown-it 0.6.1]

Created by Alex Kocharin and contributors. markdown-it parses Markdown during content import.

*License:* #link("https://github.com/markdown-it-rust/markdown-it#license")[MIT]

=== #link("https://github.com/raphlinus/pulldown-cmark")[pulldown-cmark]

Created by Raph Levien and contributors. pulldown-cmark provides CommonMark parsing used by cmarker.

*License:* #link("https://github.com/raphlinus/pulldown-cmark/blob/master/LICENSE")[MIT]

=== #link("https://github.com/syntax-tree")[unified, hast, and mdast utilities]

Created by the unified and syntax-tree communities. These packages parse HTML and convert rich clipboard content to Markdown.

*License:* #link("https://github.com/syntax-tree/hast-util-from-html/blob/main/license")[MIT]

=== #link("https://github.com/mitex-rs/mitex")[MiTeX 0.2.x]

Created by Enter-tainer, Myriad-Dreamin, and contributors. MiTeX converts LaTeX and supports LaTeX formulas in Typst documents.

*License:* #link("https://github.com/mitex-rs/mitex/blob/main/LICENSE")[Apache-2.0]

=== #link("https://github.com/scipenai/tylax")[Tylax 0.3.6]

Created by SciPenAI and contributors. Tylax converts LaTeX formulas to Typst math.

*License:* #link("https://github.com/scipenai/tylax/blob/main/LICENSE")[Apache-2.0]

=== #link("https://github.com/asnunes/mathml-to-latex")[mathml-to-latex 1.8.0]

Created by Alexandre Nunes and contributors. It converts MathML during content import.

*License:* #link("https://github.com/asnunes/mathml-to-latex/blob/main/LICENSE.md")[MIT]

=== #link("https://github.com/mozilla/pdf.js")[PDF.js 6.3.289]

Created by Mozilla and contributors. PDF.js extracts PDF text layers and renders scanned pages for local recognition.

*License:* #link("https://github.com/mozilla/pdf.js/blob/master/LICENSE")[Apache-2.0]

=== #link("https://github.com/naptha/tesseract.js")[Tesseract.js and Tesseract.js Core 7.0.0]

Created by the Tesseract.js authors and contributors. They recognize scanned PDF pages locally with WebAssembly.

*License:* #link("https://github.com/naptha/tesseract.js/blob/master/LICENSE.md")[Apache-2.0]

=== #link("https://github.com/naptha/tessdata")[Tesseract.js language data 1.0.0]

The bundled English, Simplified Chinese, Traditional Chinese, and Japanese models provide OCR language data.

*License:* #link("https://www.npmjs.com/package/@tesseract.js-data/eng")[MIT]

=== #link("https://github.com/Brooooooklyn/canvas")[\@napi-rs/canvas 1.0.9]

Created by Brooooooklyn and contributors. It renders PDF pages for local OCR in Node-based hosts.

*License:* #link("https://github.com/Brooooooklyn/canvas/blob/main/LICENSE")[MIT]

== Diagrams

=== #link("https://github.com/varkor/quiver")[Quiver 1.6.0]

Created by varkor and contributors. Quiver provides the commutative-diagram editor bundled with Tylina.

*License:* #link("https://github.com/varkor/quiver/blob/master/LICENSE")[MIT]

=== #link("https://github.com/aburousan/hilbert-editor")[Hilbert Editor]

Created by Kazi Abu Rousan. Its Quiver integration was used as the starting point for Tylina's desktop integration.

*License:* #link("https://github.com/aburousan/hilbert-editor/blob/main/LICENSE")[MIT]

=== #link("https://github.com/KaTeX/KaTeX")[KaTeX]

Created by Khan Academy and contributors. KaTeX displays mathematical labels inside Quiver.

*License:* #link("https://github.com/KaTeX/KaTeX/blob/main/LICENSE")[MIT]

=== #link("https://github.com/qwinsi/tex2typst")[tex2typst.js 0.6.2]

Created by qwinsi and contributors. tex2typst converts Quiver labels from TeX to Typst.

*License:* #link("https://github.com/qwinsi/tex2typst/blob/main/LICENSE")[Apache-2.0]

=== #link("https://github.com/Jollywatt/typst-fletcher")[Fletcher 0.5.8]

Created by Joseph Wilson (Jollywatt) and contributors. Fletcher draws commutative diagrams in Typst.

*License:* #link("https://github.com/Jollywatt/typst-fletcher/blob/main/LICENSE")[MIT]

=== #link("https://github.com/cetz-package/cetz")[CeTZ]

Created by CeTZ contributors. CeTZ provides drawing tools used by Fletcher.

*License:* #link("https://github.com/cetz-package/cetz/blob/master/LICENSE")[LGPL-3.0]

=== #link("https://github.com/Latias94/merman")[Merman 0.1.0]

Created by Mingzhen Zhuang and contributors. Merman renders Mermaid diagrams in Typst.

*License:* #link("https://github.com/Latias94/merman/blob/main/LICENSE-MIT")[MIT] or #link("https://github.com/Latias94/merman/blob/main/LICENSE-APACHE")[Apache-2.0]

== Other libraries

=== #link("https://github.com/kpdecker/jsdiff")[jsdiff 9.0.0]

Created by Kevin Decker and contributors. jsdiff compares source revisions in Git and edit history.

*License:* #link("https://github.com/kpdecker/jsdiff/blob/master/LICENSE")[BSD-3-Clause]

=== #link("https://github.com/TooTallNate/proxy-agents/tree/main/packages/data-uri-to-buffer")[data-uri-to-buffer 8.0.0]

Created by Nathan Rajlich and contributors. It decodes data URLs used during image import.

*License:* #link("https://github.com/TooTallNate/proxy-agents/blob/main/packages/data-uri-to-buffer/LICENSE")[MIT]

=== #link("https://github.com/whitequark/ipaddr.js")[ipaddr.js 2.2.0]

Created by whitequark and contributors. ipaddr.js checks network addresses used during remote image import.

*License:* #link("https://github.com/whitequark/ipaddr.js/blob/master/LICENSE")[MIT]

=== #link("https://github.com/marshallpierce/rust-base64")[base64 0.22]

Created by Marshall Pierce and contributors. The base64 crate handles Base64 data in the native service.

*License:* #link("https://github.com/marshallpierce/rust-base64#license")[MIT OR Apache-2.0]

== License notes

Each project remains the copyright of its respective authors. Follow the links above for the full license text. Copyright and license notices included with bundled files remain part of the Tylina distribution.

Thank you to everyone who maintains the software and standards used by Tylina.
