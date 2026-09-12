#set page(paper: "a4", margin: (x: 2.2cm, y: 1.9cm), numbering: "1")
#set text(size: 10.5pt, fill: rgb("#252936"))
#set par(leading: 0.72em, spacing: 0.82em)
#show link: set text(fill: rgb("#176b91"))
#show heading.where(level: 1): set text(size: 22pt, fill: rgb("#173b57"))
#show heading.where(level: 2): set text(size: 15pt, fill: rgb("#245877"))
#show raw.where(block: true): body => block(width: 100%, fill: rgb("#f0f0f0"), inset: 8pt, radius: 4pt, body)

= 可视化工具

公式、表格和图表手写起来比较麻烦时，可以使用 Tylina 的可视化工具。

== 快速插入

按 `Cmd/Ctrl + Shift + I`，或点击空段落旁的 `+`。搜索所需项目，然后选择一种文档结构或打开可视化工具。

== 公式与符号

- *可视化公式* 可以输入公式、查看预览，并在插入前检查 Typst 源码。
- 选择 Tylax 可以生成 Typst 数学公式；希望在文档中保留 LaTeX 时，可以选择 MiTeX。
- *符号选择器* 支持搜索或手写符号，并插入对应的 Typst 名称。

== 表格

*可视化表格* 可以建立 `table`，也可以建立包含表格与标题的 `figure`。你可以增删行列、编辑单元格，或粘贴从电子表格中复制的矩形区域。

```typst
#table(
  columns: (1fr, auto),
  table.header([*项目*], [*数量*]),
  [草稿], [3],
  [审阅], [2],
)
```

如果表格使用了自定义函数或复杂样式，请在源码 Lens 或双栏模式中编辑。

== 图表

- *Mermaid 图表* 提供模板、源码编辑器与预览；新建流程图时还可以使用节点画布排布内容。
- *交换图* 会打开内置 Quiver 编辑器，并把 Fletcher 代码插入文档。

如果某个图表无法再次用可视化工具打开，仍可以在双栏模式中编辑它的源码。

== 导入内容

选择 *文件 → 导入内容…*，可以导入纯文本、Markdown、Typst、HTML、TeX、MathML 或图像。检查预览和源码后，再把结果插入当前位置。

#block(width: 100%, fill: rgb("#edf6fb"), inset: 8pt, radius: 4pt)[
  *提示：* 可视化工具中的“源码”标签页会显示即将插入的 Typst 内容。
]
