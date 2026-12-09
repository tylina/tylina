#set page(paper: "a4", margin: (x: 2.2cm, y: 1.9cm), numbering: "1")
#set text(size: 10pt, fill: rgb("#252936"))
#set par(leading: 0.72em, spacing: 0.76em)
#show link: set text(fill: rgb("#176b91"))
#show heading.where(level: 1): set text(size: 22pt, fill: rgb("#173b57"))
#show heading.where(level: 2): set text(size: 15pt, fill: rgb("#245877"))
#show heading.where(level: 3): set text(size: 11.5pt, fill: rgb("#2c607c"))
#show raw.where(block: true): body => block(width: 100%, fill: rgb("#f0f0f0"), inset: 8pt, radius: 4pt, body)

= 鸣谢

#link("https://tylina.github.io/")[Tylina] 由 #link("https://github.com/OrangeX4")[OrangeX4] 开发。采用 MIT 许可证开源。#link("https://github.com/tylina/tylina")[源代码]。

Tylina 使用了以下软件。感谢它们的作者与贡献者。

== Typst 与文档支持

=== #link("https://github.com/typst/typst")[Typst 0.15.0]

由 Typst Project Developers 开发，为 Tylina 提供 Typst 语言、编译器、标准库、排版与文档导出功能。

*许可证：* #link("https://github.com/typst/typst/blob/main/LICENSE")[Apache-2.0]

=== #link("https://github.com/Myriad-Dreamin/tinymist")[Tinymist]

由 Myriad-Dreamin、Nathan Varner 与其他贡献者开发，提供编译、代码补全、错误提示、格式化、项目支持与导出功能。

*许可证：* #link("https://github.com/Myriad-Dreamin/tinymist/blob/main/LICENSE")[Apache-2.0]

=== #link("https://github.com/Myriad-Dreamin/typst.ts")[typst.ts / Reflexo 0.8.0-rc3]

由 Myriad-Dreamin 与其他贡献者开发，用于在编辑器中显示编译后的 Typst 页面。

*许可证：* #link("https://github.com/Myriad-Dreamin/typst.ts/blob/main/LICENSE")[Apache-2.0]

=== #link("https://github.com/typstyle-rs/typstyle")[Typstyle 0.14.4]

由 Wenzhuo Liu、QuadnucYard 与其他贡献者开发，用于格式化 Typst 代码。

*许可证：* #link("https://github.com/typstyle-rs/typstyle/blob/master/LICENSE")[Apache-2.0]

=== #link("https://github.com/serde-rs/serde")[Serde 与 serde_json]

由 David Tolnay 与其他贡献者开发，用于原生 Typst 服务中的数据序列化。

*许可证：* #link("https://github.com/serde-rs/serde#license")[MIT OR Apache-2.0]

== Agent Skills 与演示资源

=== #link("https://github.com/vercel/ai")[AI SDK 7.0.93]

由 Vercel 与其他贡献者开发。浏览器 Agent 使用 ToolLoopAgent 调度模型与工具；会话管理和文档工具在浏览器内执行。

*许可证：* #link("https://github.com/vercel/ai/blob/main/LICENSE")[Apache-2.0]

=== #link("https://github.com/touying-typ/seaslides")[SeaSlides]

Tylina 的复杂幻灯片 Skill 与内置主题资源派生自 SeaSlides。当前同步基线为
`e17f6dbc6d8304ccb42312a481dec62e5e831938`。

*许可证：* #link("https://github.com/touying-typ/seaslides/blob/e17f6dbc6d8304ccb42312a481dec62e5e831938/README.md#license")[MIT]

== 桌面界面与编辑器

=== #link("https://github.com/electron/electron")[Electron 43]

Electron 提供桌面运行环境、窗口、菜单、对话框与应用打包功能。

*许可证：* #link("https://github.com/electron/electron/blob/main/LICENSE")[MIT]

=== #link("https://github.com/facebook/react")[React 与 React DOM 19]

由 Meta 与其他贡献者开发，用于构建 Tylina 的桌面界面。

*许可证：* #link("https://github.com/facebook/react/blob/main/LICENSE")[MIT]

=== #link("https://github.com/microsoft/monaco-editor")[Monaco Editor 0.55.1]

由 Microsoft 与其他贡献者开发，用于双栏模式和其它源码面板中的编辑器。

*许可证：* #link("https://github.com/microsoft/monaco-editor/blob/main/LICENSE.txt")[MIT]

=== #link("https://github.com/microsoft/vscode-textmate")[vscode-textmate] 与 #link("https://github.com/microsoft/vscode-oniguruma")[vscode-oniguruma]

由 Microsoft 与其他贡献者开发，为源码编辑器提供 TextMate grammar 支持与语法高亮。

*许可证：* #link("https://github.com/microsoft/vscode-textmate/blob/main/LICENSE.md")[vscode-textmate — MIT]；#link("https://github.com/microsoft/vscode-oniguruma/blob/main/LICENSE.txt")[vscode-oniguruma — MIT]

=== #link("https://github.com/tabler/tabler-icons")[Tabler Icons 3.44.0]

由 Paweł Kuna 与其他贡献者开发，提供 Tylina 界面中使用的图标。

*许可证：* #link("https://github.com/tabler/tabler-icons/blob/main/LICENSE")[MIT]

=== #link("https://github.com/xtermjs/xterm.js")[xterm.js 6.0.0]

由 xterm.js 的作者与贡献者开发，用于显示工作区终端。

*许可证：* #link("https://github.com/xtermjs/xterm.js/blob/master/LICENSE")[MIT]

=== #link("https://github.com/microsoft/node-pty")[node-pty 1.2.0-beta.14]

由 Microsoft 与其他贡献者开发，用于把集成终端连接到本地 shell。

*许可证：* #link("https://github.com/microsoft/node-pty/blob/main/LICENSE")[MIT]

=== #link("https://github.com/xyflow/xyflow")[React Flow / XYFlow 12.11.2]

由 XYFlow 团队与其他贡献者开发，提供流程图编辑器中的节点与连线画布。

*许可证：* #link("https://github.com/xyflow/xyflow/blob/main/LICENSE")[MIT]

== 数学、符号与内容导入

=== #link("https://github.com/arnog/mathlive")[MathLive 0.110.0]

由 Arno Gourdol 与其他贡献者开发，提供可视化公式工具中的交互式公式输入框。

*许可证：* #link("https://github.com/arnog/mathlive/blob/master/LICENSE.txt")[MIT]

=== #link("https://github.com/QuarticCat/detypify")[Detypify 0.2.4]

由 QuarticCat 与其他贡献者开发，用于在设备上识别手写的 Typst 符号。

*许可证：* #link("https://github.com/QuarticCat/detypify#license")[MIT]

=== #link("https://github.com/microsoft/onnxruntime")[ONNX Runtime Web 1.17.1]

由 Microsoft 与其他贡献者开发，用于运行 Detypify 的识别模型。

*许可证：* #link("https://github.com/microsoft/onnxruntime/blob/main/LICENSE")[MIT]

=== #link("https://github.com/SabrinaJewson/cmarker.typ")[cmarker.typ]

由 Sabrina Jewson 与其他贡献者开发，用于把 CommonMark 文档转换为 Typst。

*许可证：* #link("https://github.com/SabrinaJewson/cmarker.typ/blob/main/LICENSE")[MIT]

=== #link("https://github.com/markdown-it-rust/markdown-it")[markdown-it 0.6.1]

由 Alex Kocharin 与其他贡献者开发，用于在导入内容时解析 Markdown。

*许可证：* #link("https://github.com/markdown-it-rust/markdown-it#license")[MIT]

=== #link("https://github.com/raphlinus/pulldown-cmark")[pulldown-cmark]

由 Raph Levien 与其他贡献者开发，为 cmarker 提供 CommonMark 解析功能。

*许可证：* #link("https://github.com/raphlinus/pulldown-cmark/blob/master/LICENSE")[MIT]

=== #link("https://github.com/syntax-tree")[unified、hast 与 mdast 工具]

由 unified 与 syntax-tree 社区开发，用于解析 HTML，并把剪贴板中的富文本转换为 Markdown。

*许可证：* #link("https://github.com/syntax-tree/hast-util-from-html/blob/main/license")[MIT]

=== #link("https://github.com/mitex-rs/mitex")[MiTeX 0.2.x]

由 Enter-tainer、Myriad-Dreamin 与其他贡献者开发，用于转换 LaTeX，并在 Typst 文档中使用 LaTeX 公式。

*许可证：* #link("https://github.com/mitex-rs/mitex/blob/main/LICENSE")[Apache-2.0]

=== #link("https://github.com/scipenai/tylax")[Tylax 0.3.6]

由 SciPenAI 与其他贡献者开发，用于把 LaTeX 公式转换为 Typst 数学公式。

*许可证：* #link("https://github.com/scipenai/tylax/blob/main/LICENSE")[Apache-2.0]

=== #link("https://github.com/asnunes/mathml-to-latex")[mathml-to-latex 1.8.0]

由 Alexandre Nunes 与其他贡献者开发，用于在导入内容时转换 MathML。

*许可证：* #link("https://github.com/asnunes/mathml-to-latex/blob/main/LICENSE.md")[MIT]

=== #link("https://github.com/mozilla/pdf.js")[PDF.js 6.3.289]

由 Mozilla 与其他贡献者开发，用于提取 PDF 文字层，并把扫描页渲染给本机识别器。

*许可证：* #link("https://github.com/mozilla/pdf.js/blob/master/LICENSE")[Apache-2.0]

=== #link("https://github.com/naptha/tesseract.js")[Tesseract.js 与 Tesseract.js Core 7.0.0]

由 Tesseract.js 作者与其他贡献者开发，通过 WebAssembly 在本机识别 PDF 扫描页。

*许可证：* #link("https://github.com/naptha/tesseract.js/blob/master/LICENSE.md")[Apache-2.0]

=== #link("https://github.com/naptha/tessdata")[Tesseract.js 语言数据 1.0.0]

内置的英语、简体中文、繁体中文和日语模型为 OCR 提供语言数据。

*许可证：* #link("https://www.npmjs.com/package/@tesseract.js-data/eng")[MIT]

=== #link("https://github.com/Brooooooklyn/canvas")[\@napi-rs/canvas 1.0.9]

由 Brooooooklyn 与其他贡献者开发，用于在 Node 宿主中为本机 OCR 渲染 PDF 页面。

*许可证：* #link("https://github.com/Brooooooklyn/canvas/blob/main/LICENSE")[MIT]

== 图表

=== #link("https://github.com/varkor/quiver")[Quiver 1.6.0]

由 varkor 与其他贡献者开发，是 Tylina 内置的交换图编辑器。

*许可证：* #link("https://github.com/varkor/quiver/blob/master/LICENSE")[MIT]

=== #link("https://github.com/aburousan/hilbert-editor")[Hilbert Editor]

由 Kazi Abu Rousan 开发。Tylina 的 Quiver 桌面集成以该项目的集成方式为起点。

*许可证：* #link("https://github.com/aburousan/hilbert-editor/blob/main/LICENSE")[MIT]

=== #link("https://github.com/KaTeX/KaTeX")[KaTeX]

由 Khan Academy 与其他贡献者开发，用于在 Quiver 中显示数学标签。

*许可证：* #link("https://github.com/KaTeX/KaTeX/blob/main/LICENSE")[MIT]

=== #link("https://github.com/qwinsi/tex2typst")[tex2typst.js 0.6.2]

由 qwinsi 与其他贡献者开发，用于把 Quiver 标签从 TeX 转换为 Typst。

*许可证：* #link("https://github.com/qwinsi/tex2typst/blob/main/LICENSE")[Apache-2.0]

=== #link("https://github.com/Jollywatt/typst-fletcher")[Fletcher 0.5.8]

由 Joseph Wilson（Jollywatt）与其他贡献者开发，用于在 Typst 中绘制交换图。

*许可证：* #link("https://github.com/Jollywatt/typst-fletcher/blob/main/LICENSE")[MIT]

=== #link("https://github.com/cetz-package/cetz")[CeTZ]

由 CeTZ 贡献者开发，为 Fletcher 提供绘图功能。

*许可证：* #link("https://github.com/cetz-package/cetz/blob/master/LICENSE")[LGPL-3.0]

=== #link("https://github.com/Latias94/merman")[Merman 0.1.0]

由 Mingzhen Zhuang 与其他贡献者开发，用于在 Typst 中渲染 Mermaid 图表。

*许可证：* #link("https://github.com/Latias94/merman/blob/main/LICENSE-MIT")[MIT] 或 #link("https://github.com/Latias94/merman/blob/main/LICENSE-APACHE")[Apache-2.0]

== 其它库

=== #link("https://github.com/kpdecker/jsdiff")[jsdiff 9.0.0]

由 Kevin Decker 与贡献者维护。jsdiff 用于比较 Git 与编辑历史中的源码版本。

*许可证：* #link("https://github.com/kpdecker/jsdiff/blob/master/LICENSE")[BSD-3-Clause]

=== #link("https://github.com/TooTallNate/proxy-agents/tree/main/packages/data-uri-to-buffer")[data-uri-to-buffer 8.0.0]

由 Nathan Rajlich 与其他贡献者开发，用于在导入图像时解码 data URL。

*许可证：* #link("https://github.com/TooTallNate/proxy-agents/blob/main/packages/data-uri-to-buffer/LICENSE")[MIT]

=== #link("https://github.com/whitequark/ipaddr.js")[ipaddr.js 2.2.0]

由 whitequark 与其他贡献者开发，用于检查远程图像导入中的网络地址。

*许可证：* #link("https://github.com/whitequark/ipaddr.js/blob/master/LICENSE")[MIT]

=== #link("https://github.com/marshallpierce/rust-base64")[base64 0.22]

由 Marshall Pierce 与其他贡献者开发，用于在原生服务中处理 Base64 数据。

*许可证：* #link("https://github.com/marshallpierce/rust-base64#license")[MIT OR Apache-2.0]

== 许可证说明

以上项目的著作权归各自作者所有。完整许可证内容请查看对应链接；随内置文件提供的著作权与许可证声明仍是 Tylina 发行内容的一部分。

感谢所有维护这些软件与标准的人。
