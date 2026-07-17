#set page(paper: "a4", margin: (x: 2.2cm, y: 1.9cm), numbering: "1")
#set text(size: 10.5pt, fill: rgb("#252936"))
#set par(leading: 0.72em, spacing: 0.82em)
#show link: set text(fill: rgb("#176b91"))
#show heading.where(level: 1): set text(size: 22pt, fill: rgb("#173b57"))
#show heading.where(level: 2): set text(size: 15pt, fill: rgb("#245877"))
#show raw.where(block: true): body => block(width: 100%, fill: rgb("#f0f0f0"), inset: 8pt, radius: 4pt, body)

= 更多主题

== 编辑源码

当前选区附近的一小段源码，可以使用源码 Lens。第一段可见内容之前的导入和设置，可以在前置源码区中修改。大范围修改、查找替换或多文件编辑，则适合使用双栏模式。

双栏模式还会提供 Tinymist 的补全、错误提示、格式化与导航等功能。

== 幻灯片与演示者

选择 *显示 → 幻灯片模式*，可以在编辑时一次只显示一页。按 `F5` 会打开演示者模式，其中包含演示控制和独立观众窗口。

== 文件保存位置

- 文件和文件夹保留在你打开的位置。
- 草稿、偏好设置、最近项目与本地版本历史保存在 Tylina 的应用数据目录。
- 从“最近项目”中移除一项，不会删除原文件或文件夹。

== 学习 Typst

#table(
  columns: (1.15fr, 2fr),
  inset: 7pt,
  stroke: 0.5pt + rgb("#c8d5df"),
  [*入门教程*], [#link("https://typst.app/docs/tutorial/")[typst.app/docs/tutorial]],
  [*语言参考*], [#link("https://typst.app/docs/reference/")[typst.app/docs/reference]],
  [*语法*], [#link("https://typst.app/docs/reference/syntax/")[typst.app/docs/reference/syntax]],
  [*包*], [#link("https://typst.app/universe/")[typst.app/universe]],
)

== 排查问题

- 文档没有显示时，请在文件侧栏中检查主文件。
- 图像或数据文件缺失时，请检查路径和字母大小写。
- 字体不正确时，请打开 *工具 → 字体…*，确认所需字体已经安装。
- 找不到包时，请检查包名称、版本与网络连接。
- 页面上的某段内容不便直接编辑时，请打开源码 Lens 或双栏模式。

更多帮助与产品信息请访问 #link("https://tylina.github.io/")[Tylina 网站]。
