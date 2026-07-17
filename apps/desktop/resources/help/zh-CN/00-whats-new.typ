#set page(paper: "a4", margin: (x: 2.2cm, y: 1.9cm), numbering: "1")
#set text(size: 10.5pt, fill: rgb("#252936"))
#set par(leading: 0.72em, spacing: 0.82em)
#show link: set text(fill: rgb("#176b91"))
#show heading.where(level: 1): set text(size: 22pt, fill: rgb("#173b57"))
#show heading.where(level: 2): set text(size: 15pt, fill: rgb("#245877"))
#show raw.where(block: true): body => block(width: 100%, fill: rgb("#f0f0f0"), inset: 8pt, radius: 4pt, body)

= Tylina 新功能

_Tylina 0.1.0 开发预览版_

这是 Tylina 的第一个预览版本，包含桌面编辑器主要的写作、项目与演示功能。

== 写作

- 在文档模式中直接面对排版页面写作。
- 需要查看完整 Typst 源码时，打开双栏模式。
- 使用源码 Lens 编辑局部源码，或在前置源码区修改导入和文档设置。
- 通过菜单或快速插入添加标题、列表、链接、引用、公式、图像、表格、引述与脚注。

== 文件与项目

- 新建草稿，打开单个 `.typ` 文件，或把整个文件夹作为工作区打开。
- 在文件侧栏中浏览源码、图像、字体、数据及其它资源。
- 可以指定一个编译主文件，同时在源码编辑器中打开另一个文件。
- 重新打开最近项目，查看本地版本历史，或在当前工作区使用终端。

== 工具

- 使用可视化编辑器制作公式和表格。
- 查找符号与字体，制作 Mermaid 图表和交换图。
- 导入纯文本、Markdown、HTML、TeX、MathML 与图像。
- 导出 PDF 及 Tinymist 支持的其它格式。

== 演示

幻灯片模式可在编辑时一次显示一页；演示者模式会打开独立演示窗口，并提供演讲者备注与翻页控制。

#block(width: 100%, fill: rgb("#edf6fb"), inset: 8pt, radius: 4pt)[
  打开文件侧栏，可以继续阅读“快速开始”“Typst 语法参考”等帮助文档。
]
