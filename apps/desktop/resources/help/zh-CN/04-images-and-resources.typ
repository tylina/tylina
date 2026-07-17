#set page(paper: "a4", margin: (x: 2.2cm, y: 1.9cm), numbering: "1")
#set text(size: 10.5pt, fill: rgb("#252936"))
#set par(leading: 0.72em, spacing: 0.82em)
#show link: set text(fill: rgb("#176b91"))
#show heading.where(level: 1): set text(size: 22pt, fill: rgb("#173b57"))
#show heading.where(level: 2): set text(size: 15pt, fill: rgb("#245877"))
#show raw.where(block: true): body => block(width: 100%, fill: rgb("#f0f0f0"), inset: 8pt, radius: 4pt, body)

= 图像与资源

Typst 项目可以包含图像、字体、参考文献、CSV 数据及其它文件。把相关文件放在同一个项目文件夹中，移动和备份都会更方便。

== 插入图像

选择 *插入 → 图像 → 插入本地图像…*。Tylina 会把选中的图像复制到工作区，并添加到文档中。也可以直接粘贴剪贴板中的图像。

在 Typst 源码中，图像使用 `image` 或 `figure`：

```typst
#image("assets/chart.svg", width: 70%)

#figure(
  image("assets/chart.svg", width: 70%),
  caption: [季度测量结果。],
) <quarterly-chart>

结果见 @quarterly-chart。
```

Typst 支持 PNG、JPEG、GIF、SVG、PDF 与 WebP。`figure` 还可以设置标题、标签、编号与替代文本。

== 数据与参考文献

数据可以保存在单独的文件中，并在编译文档时读取：

```typst
#let rows = csv("data/measurements.csv")
#bibliography("references.bib")
```

文本文件可以从文件侧栏打开；其它资源会留在工作区中，在文档需要时使用。

== 字体与包

选择 *工具 → 字体…* 可以查看 Typst 可用的字体家族。Typst 包使用下面的语法导入：

```typst
#import "@preview/example:1.0.0": *
```

文档使用包时，Typst 会从已经配置的包缓存中读取或下载它。

== 路径提示

- 优先使用相对于 `.typ` 文件的路径。
- 准备移动项目时，把资源放在项目文件夹中。
- 在所有操作系统上，Typst 路径都使用正斜杠。
- 移动文件后，请检查引用它的路径。
