#set page(paper: "a4", margin: (x: 2.2cm, y: 1.9cm), numbering: "1")
#set text(size: 10.5pt, fill: rgb("#252936"))
#set par(leading: 0.72em, spacing: 0.82em)
#show link: set text(fill: rgb("#176b91"))
#show heading.where(level: 1): set text(size: 22pt, fill: rgb("#173b57"))
#show heading.where(level: 2): set text(size: 15pt, fill: rgb("#245877"))
#show raw.where(block: true): body => block(width: 100%, fill: rgb("#f0f0f0"), inset: 8pt, radius: 4pt, body)

= 隐私条款

_适用于 Tylina 0.3.1。_

Tylina 是 OrangeX4 开发的专有桌面软件。本条款适用于 Tylina 桌面应用；从 Tylina 打开的网站与服务适用各自的隐私政策。

== 文档与应用数据

Tylina 不要求注册账号，也不会把你的文档或工作区文件上传到 Tylina 服务。

文件和文件夹保留在你打开的位置。草稿、偏好设置、最近项目、本地版本历史与模板设置保存在设备上的 Tylina 应用数据目录。

Tylina 0.3.1 不包含广告、使用情况统计或自动上传的崩溃报告。

== 网络访问

以下情况可能使用网络：

- 模板库从 `packages.typst.org` 读取公开的包信息与缩略图。
- Tylina 会定期读取公开的更新清单；你手动检查更新时也会读取该清单。
- Typst 与 Tinymist 可能下载文档所使用的包。
- “导入内容”可能下载你所选内容中引用的公开 `http` 或 `https` 图像。
- 开始性能分析后，可以在 Perfetto 中打开 Tinymist trace。
- “网站”“反馈”和文档中的链接会在默认浏览器中打开。

发送给第三方服务的请求适用该服务自己的隐私政策。

== Agent 工具

只有在你明确选择后，Tylina 才会启动 ACP Agent。选中的本地 Agent 可以通过获准工具读取或修改工作区文件，
也可能把提示词或文档内容发送给其配置的服务商。其网络与数据处理遵循该 Agent 和服务商的条款；
Tylina 不会通过 Tylina 服务中转这些请求。

== 文件、导出与终端

Tylina 会读取你选择打开或导入的文件与文件夹。导出内容只会写入你选择的位置。

集成终端会在工作区文件夹中运行本地 shell。你在终端中输入的命令可能读取文件、启动程序或访问网络，这些行为不受 Tylina 控制。

== 反馈

“反馈”菜单会在浏览器中打开 GitHub issue 表单。除非你有意分享，否则请勿附上机密文档、密码、个人信息或私有项目内容。通过 GitHub 提交的信息按 #link("https://docs.github.com/zh/site-policy/privacy-policies/github-general-privacy-statement")[GitHub 隐私声明]处理。

== 删除数据

从“最近项目”中移除一项，不会删除原文件或文件夹。删除草稿会从 Tylina 中移除该草稿。关闭 Tylina 后，删除其应用数据目录，可以清除偏好设置、草稿恢复数据与本地版本历史。

== 变更与联系

Tylina 发生变化时，本条款可能随之更新。隐私相关问题可以通过 #link("https://github.com/tylina/tylina-issues")[Tylina 反馈页面]提交。
