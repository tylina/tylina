#set page(paper: "a4", margin: (x: 2.2cm, y: 1.9cm), numbering: "1")
#set text(size: 10.5pt, fill: rgb("#252936"))
#set par(leading: 0.72em, spacing: 0.82em)
#show link: set text(fill: rgb("#176b91"))
#show heading.where(level: 1): set text(size: 22pt, fill: rgb("#173b57"))
#show heading.where(level: 2): set text(size: 15pt, fill: rgb("#245877"))
#show raw.where(block: true): body => block(width: 100%, fill: rgb("#f0f0f0"), inset: 8pt, radius: 4pt, body)

= 快速开始

感谢你使用 Tylina。这篇文档介绍写作、打开文件和导出的基本操作。

== 新建或打开文档

选择 *文件 → 新建* 可以建立草稿。桌面版通过 *文件 → 打开* 选择 `.typ` 文件或文件夹；Web 版用 *打开…* 导入文件或 ZIP，用 *导入文件夹…* 导入完整项目。Web 在当前浏览器中保留可编辑副本，*下载 ZIP* 可以备份到电脑。

Tylina 默认打开文档模式。点击页面即可开始输入；需要编辑完整源码时，切换到双栏模式。

== 写一份小文档

```typst
= 一份简短报告

这一段包含 *粗体强调*、_强调_ 与 `行内原始文本`。

== 待办事项

- 收集材料
- 写出初稿
- 检查结果

圆的面积是 $A = pi r^2$。
```

空行会开始一个新段落。增加 `=` 的数量可以建立下一级标题。以 `-` 开头的是项目符号列表，以 `+` 开头的是编号列表。

== 编辑界面

- *文档*：在排版页面上写作和选择文字。
- *源码 Lens*：编辑当前这部分内容的源码。
- *前导源码区*：编辑第一段可见内容之前的导入、`set` 规则等源码。
- *双栏模式*：同时使用完整源码编辑器与文档。

== 常用快捷键

#table(
  columns: (1.35fr, 1.8fr),
  inset: 7pt,
  stroke: 0.5pt + rgb("#c8d5df"),
  table.header([*快捷键*], [*操作*]),
  [`Cmd/Ctrl + Shift + I`], [打开快速插入],
  [`Cmd/Ctrl + P`], [显示或隐藏前导源码区],
  [`Cmd/Ctrl + Enter`], [在行末使用 Document 的回车偏好],
  [`Cmd/Ctrl + Shift + Enter`], [在行末插入一个换行],
  [`Cmd/Ctrl + F5`], [打开或关闭幻灯片模式],
  [`F5`], [打开演示者模式],
)

== 导出

选择文件菜单中的 *导出为 PDF* 可以生成 PDF。需要其它格式或更多选项时，请打开 *导出工具*。桌面版可选择保存位置，Web 版会下载导出结果。

#block(width: 100%, fill: rgb("#fff5dc"), inset: 8pt, radius: 4pt)[
  *提示：* 需要查看或修改文档中的每一行源码时，打开双栏模式即可。
]
