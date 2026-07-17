#set page(paper: "a4", margin: (x: 2.2cm, y: 1.9cm), numbering: "1")
#set text(size: 10.5pt, fill: rgb("#252936"))
#set par(leading: 0.72em, spacing: 0.82em)
#show link: set text(fill: rgb("#176b91"))
#show heading.where(level: 1): set text(size: 22pt, fill: rgb("#173b57"))
#show heading.where(level: 2): set text(size: 15pt, fill: rgb("#245877"))
#show raw.where(block: true): body => block(width: 100%, fill: rgb("#f0f0f0"), inset: 8pt, radius: 4pt, body)

= 工作区与文件

Tylina 既可以用来随手写一份草稿，也可以打开单个 Typst 文件或完整项目文件夹。

== 三种开始方式

#table(
  columns: (1fr, 2.2fr),
  inset: 7pt,
  stroke: 0.5pt + rgb("#c8d5df"),
  table.header([*类型*], [*适用场景*]),
  [草稿], [一份新的未命名文档，保存在 Tylina 的应用数据目录。],
  [文件], [一个 `.typ` 文件，以及与它放在一起的资源。],
  [工作区], [包含多个源码文件、图像、字体、数据与其它资源的文件夹。],
)

打开文件侧栏，然后选择 *打开 Typst 文件或文件夹*。最近打开的项目会显示在当前工作区下方。

== 主文件与当前文件

*主文件* 是 Typst 编译的文档；*当前文件* 是源码编辑器中正在打开的文件。它们可以不是同一个文件。

- 单击文件，可以在源码编辑器中打开它。
- 双击 `.typ` 文件，可以把它设为主文件。
- 如果文档没有显示，请先确认主文件是否正确。

== 使用多个源码文件

把可复用的源码放在文档旁边，再用相对路径导入：

```typst
#import "styles/report.typ": report
#import "sections/results.typ": results

#show: report.with(title: "现场记录")
#results
```

图像、参考文献、CSV 数据及其它项目资源也可以使用相对路径。

== 文件操作

可以在文件侧栏中新建、重命名、移动、导入或删除当前工作区中的项目。版本历史保存在 Tylina 的应用数据目录；集成终端则从工作区文件夹启动。

#block(width: 100%, fill: rgb("#fff5dc"), inset: 8pt, radius: 4pt)[
  *需要移动项目？* 请把 `.typ` 文件和相关资源放在一起，并尽量使用相对路径。
]
