#set page(paper: "a4", margin: (x: 2.2cm, y: 1.9cm), numbering: "1")
#set text(size: 10.5pt, fill: rgb("#252936"))
#set par(leading: 0.72em, spacing: 0.82em)
#show link: set text(fill: rgb("#176b91"))
#show heading.where(level: 1): set text(size: 22pt, fill: rgb("#173b57"))
#show heading.where(level: 2): set text(size: 15pt, fill: rgb("#245877"))
#show raw.where(block: true): body => block(width: 100%, fill: rgb("#f0f0f0"), inset: 8pt, radius: 4pt, body)

= 更新日志

== 0.1.0 — 开发预览版

=== 编辑器

- 新增文档模式与双栏模式。
- 支持在排版页面上直接写作和选择内容。
- 新增源码 Lens 与前导源码区，便于在文档附近编辑 Typst 代码。
- 新增快速插入、格式命令、上下文工具与中文输入法支持。

=== 文件与项目

- 新增草稿、单文件项目与文件夹工作区。
- 新增文件侧栏、最近项目、主文件选择与多文件源码编辑。
- 新增本地版本历史、模板、资源导入与集成终端。
- 通过 Tinymist 提供 Typst 代码补全、错误提示、格式化、导航与包支持。

=== 写作工具

- 新增公式、表格、Mermaid 图表与交换图的可视化编辑器。
- 新增符号搜索、手写识别、字体浏览、文档统计与文档设置。
- 支持导入纯文本、Markdown、HTML、TeX、MathML 与图像。
- 新增 PDF 导出，以及支持其它格式的导出工具。

=== 演示与应用

- 新增幻灯片模式，以及带演讲者备注的演示者模式。
- 新增 English 与简体中文界面语言。
- 新增浅色、深色与跟随系统外观。
- 新增内置帮助、鸣谢、更新日志、隐私条款、网站与反馈入口。

Tylina 0.1.0 仍在开发中，正式发布前功能与界面细节可能继续调整。

最新产品信息请访问 #link("https://tylina.github.io/")[Tylina 网站]。
