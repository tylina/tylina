#set page(paper: "a4", margin: (x: 2.2cm, y: 1.9cm), numbering: "1")
#set text(size: 10.5pt, fill: rgb("#252936"))
#set par(leading: 0.72em, spacing: 0.82em)
#show link: set text(fill: rgb("#176b91"))
#show heading.where(level: 1): set text(size: 22pt, fill: rgb("#173b57"))
#show heading.where(level: 2): set text(size: 15pt, fill: rgb("#245877"))
#show raw.where(block: true): body => block(width: 100%, fill: rgb("#f0f0f0"), inset: 8pt, radius: 4pt, body)

= 隐私条款

_适用于 Tylina 0.4.1。_

Tylina 是 OrangeX4 与贡献者开发的开源软件。本文说明桌面应用与独立 Web 编辑器的数据处理。嵌入式编辑器还使用所在应用提供的存储和服务；这些应用及外部服务适用各自的隐私政策。

== 文档与应用数据

独立编辑器不要求注册 Tylina 账号，也不把文档上传到 Tylina 文档存储服务。主动连接 Agent 或 GitHub 账号后，会发生下文说明的数据传输。

桌面版文件保留在打开的位置，草稿、偏好设置和历史保存在 Tylina 应用数据目录。Web 文档、导入的项目副本和历史使用当前浏览器的本地存储，通常在本地 Worker 中编译。

你显式识别 PDF 扫描页时，Tylina 会在此设备上渲染并识别这些页面，不把页面图像发送给远端 OCR 服务。浏览器可能缓存内置识别运行文件和所选语言模型。

嵌入式编辑器把保存内容发送给所在应用。Harness 插件保存到所选项目，原生编译版还会把编译快照发送给 Harness 服务器。

Tylina 0.4.1 不包含广告、使用情况统计或自动上传的崩溃报告。

== 网络访问

以下情况可能使用网络：

- 模板库从 `packages.typst.org` 读取公开的包信息与缩略图。
- 桌面版会定期读取公开的更新清单；你手动检查更新时也会读取该清单。
- Typst 与 Tinymist 可能下载文档所使用的包。
- “导入内容”可能下载你所选内容中引用的公开 `http` 或 `https` 图像。
- 在桌面版开始性能分析后，可以在 Perfetto 中打开 Tinymist trace。
- Web 按需下载应用、字体、帮助等资源，并可能在本地缓存已校验的衍生资源。
- 打开 Web 远程仓库会从 GitHub 或所选 GitLab 实例下载内容和历史。GitHub 推送会把本地提交发送到远程仓库；GitLab 的编辑和提交当前仅保存在此浏览器中，不会上传。
- “网站”“反馈”和文档中的链接会在浏览器中打开。

发送给第三方服务的请求适用该服务自己的隐私政策。

== Agent 工具

只有在你明确选择后，桌面版才会启动 ACP Agent。选中的本地 Agent 可以通过获准工具读取或修改工作区文件，
也可能把提示词或文档内容发送给其配置的服务商。其网络与数据处理遵循该 Agent 和服务商的条款；
Tylina 不会通过 Tylina 服务中转这些请求。

开始 Web Agent 回合时，消息、选定的文档上下文和工具回执会发送到你配置的模型 API。API key 与文档文件、导出 ZIP、工作区链接及版本历史分开保存，断开模型连接会移除其保存的凭据。Harness 会话使用 Harness Agent 及其配置的服务商。

== 文件、导出与终端

Tylina 会读取你选择打开或导入的文件与文件夹。桌面版导出到所选位置，Web 版使用浏览器下载。

桌面版集成终端会在工作区文件夹中运行本地 shell。你在终端中输入的命令可能读取文件、启动程序或访问网络，这些行为不受 Tylina 控制。

== 反馈

“反馈”菜单会在浏览器中打开 GitHub issue 表单。除非你有意分享，否则请勿附上机密文档、密码、个人信息或私有项目内容。通过 GitHub 提交的信息按 #link("https://docs.github.com/zh/site-policy/privacy-policies/github-general-privacy-statement")[GitHub 隐私声明]处理。

== 删除数据

从“最近项目”中移除一项，不会删除原文件或文件夹。删除草稿会从 Tylina 中移除该草稿。关闭 Tylina 后，删除其应用数据目录，可以清除偏好设置、草稿恢复数据与本地版本历史。

清除 Tylina 网站数据会移除浏览器中的工作区、本地历史、设置与缓存，请先下载 ZIP 备份。它不会删除远程 GitHub 仓库或嵌入宿主管理的项目。

== 变更与联系

Tylina 发生变化时，本条款可能随之更新。隐私相关问题可以通过 #link("https://github.com/tylina/tylina/issues")[Tylina 反馈页面]提交。
