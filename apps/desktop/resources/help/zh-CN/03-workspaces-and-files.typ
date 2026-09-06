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
  [草稿], [一份新的未命名文档，保存在桌面版应用数据目录或 Web 浏览器存储中。],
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

可以在文件侧栏中新建、重命名、移动、导入或删除当前工作区中的项目。桌面版把版本历史保存在应用数据目录，并可在工作区文件夹中启动终端。Web 版把文档与历史保存在当前浏览器中；导入的文件夹是副本，导出使用浏览器下载。

== Web 链接与远程仓库

*从链接打开…* 接受仓库、文件或 Tylina 工作区链接。选择 GitHub 或 GitLab 后也可以填写仓库路径；GitLab 还可以指定实例站点。GitHub 支持已连接账号有权访问的仓库，GitLab 当前支持公开仓库。

项目包含多个文档或需要指定版本时，可以展开 *分支与主文件*。手动填写的选项会覆盖所粘贴工作区链接中的对应值。*工作区链接…* 区分当前浏览器中的可编辑副本与可分享给别人的固定远程提交。

Git 侧栏可以暂存文件的精确版本并创建本地提交。GitHub 可以通过已连接账号拉取或推送。GitLab 可以查看远程提交历史、比较文件，并为不同分支保留独立工作副本；GitLab 登录、拉取和推送暂未开放。远程链接只包含已发布的内容，尚未推送的修改仍留在本地副本中。清除浏览器存储前，请下载 ZIP 备份。

== 嵌入式编辑器

嵌入 Tylina 的应用决定保存位置。Harness 插件编辑所选会话中的实际项目；隐藏文档窗口会保留会话，切换聊天不会自动切换文档项目。

#block(width: 100%, fill: rgb("#fff5dc"), inset: 8pt, radius: 4pt)[
  *需要移动项目？* 请把 `.typ` 文件和相关资源放在一起，并尽量使用相对路径。
]
