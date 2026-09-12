#set page(paper: "a4", margin: (x: 2.2cm, y: 1.9cm), numbering: "1")
#set text(size: 10.5pt, fill: rgb("#252936"))
#set par(leading: 0.72em, spacing: 0.82em)
#show link: set text(fill: rgb("#176b91"))
#show heading.where(level: 1): set text(size: 22pt, fill: rgb("#173b57"))
#show heading.where(level: 2): set text(size: 15pt, fill: rgb("#245877"))
#show raw.where(block: true): body => block(width: 100%, fill: rgb("#f0f0f0"), inset: 8pt, radius: 4pt, body)

= Typst 语法参考

Typst 结合了简洁标记、数学记号与脚本语言。本页列出文档中最常用的写法。

== 文字与结构

#table(
  columns: (1.05fr, 1.25fr, 1.9fr),
  inset: 6pt,
  stroke: 0.5pt + rgb("#c8d5df"),
  table.header([*结构*], [*源码*], [*结果*]),
  [标题], [`= 标题`], [章节标题],
  [粗体强调], [`*重要*`], [粗体强调文字],
  [强调], [`_术语_`], [强调文字],
  [项目符号列表], [`- 项目`], [无序列表],
  [编号列表], [`+ 项目`], [有序列表],
  [术语列表], [`/ 术语: 解释`], [术语及其说明],
  [标签], [`<result>`], [可以被引用的位置],
  [引用], [`@result`], [对标签的引用],
)

空行表示新段落。在行尾放置反斜杠可以显式换行。

== 代码

在普通文字中，`#` 会开始代码表达式。函数参数使用代码语法，方括号中则可以书写文档内容。

```typst
#set text(size: 11pt)

#let callout(title, body) = block(
  inset: 10pt,
  fill: luma(95%),
)[*#title* \ #body]

#callout("提示")[内容中仍然可以使用 *标记*。]
```

使用 `set` 规则修改后续元素的样式；需要改变某类内容的显示方式时，可以使用 `show` 规则。

== 数学

美元符号用来书写数学公式。定界符紧贴内容时，得到 $x^2 + y^2$ 这样的行内公式；在定界符内侧留空格，则得到单独显示的公式：

$ integral_0^1 x^2 dif x = 1/3 $

Typst 提供 `alpha` 等符号名称、`x_1` 和 `x^2` 等上下标、用 `/` 表示的分式，以及 `sqrt`、`sum`、`mat` 等函数。

== 页面与文字设置

```typst
#set page(paper: "a4", margin: 2cm)
#set text(size: 11pt)
#set par(justify: true, leading: 0.7em)
#show heading.where(level: 1): set text(fill: navy)
```

完整语言参考请访问 #link("https://typst.app/docs/")[Typst 文档]。
