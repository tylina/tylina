<p align="center"><img src="docs/media/tylina.svg" width="72" alt="Tylina"></p>
<h1 align="center">Tylina</h1>
<p align="center"><strong>直接在页面上写作，用 Typst 完成排版。</strong></p>
<p align="center"><a href="README.md">English</a> · <strong>简体中文</strong></p>
<p align="center"><a href="https://tylina.github.io/app/">打开 Web 编辑器</a> · <a href="https://tylina.github.io/download/">下载桌面版</a> · <a href="https://github.com/tylina/tylina/releases">发行版</a> · <a href="https://tylina.github.io/demo/">观看演示</a></p>

Tylina 是一款以文档为中心的 [Typst](https://typst.app/) 编辑器，可以在浏览器和桌面使用。
直接在排版后的页面上写作，需要精细调整时，再打开旁边的源码。

[![在 Tylina 中编辑 Typst 文档](https://tylina.github.io/demo.gif)](https://tylina.github.io/demo/)

## 从想法到完整文档

**简历、海报、学术 Slides、图表、论文、笔记、报告、书籍**，都可以从这里开始。
浏览模板库，打开已有 Typst 项目，或让 AI 助手帮你完成初稿。

- **自然地写作。** 默认在文档上编辑；Split 提供完整源码编辑器，Source Lens 可以就地修改一小段源码。
- **与 Agent 一起创作。** 会话与文档工具就在侧边栏。Web 与桌面版均内置 Pi Agent，在设置里配置模型 API 和 Key 即可，无需安装额外 CLI；桌面版还支持外部 ACP Agent。
- **演示与交付。** Slides Mode、演讲者视图、公式和图表工具，以及 PDF 和工作区导出，都在同一个编辑器中。
- **保留自己的文件。** 项目始终是普通 Typst 源码与资源，支持本地工作区、版本历史和 GitHub/GitLab 导入。支持的完整仓库还可以通过 Git 同步。
- **适应你的习惯。** 浅色与深色模式、中文与英文界面，字体随文档需要加载。

[浏览模板与示例 →](https://tylina.github.io/#scenes)

## 选择你的使用方式

| | 开始使用 | 编译在哪里运行 |
| --- | --- | --- |
| **Web** | [打开 Tylina](https://tylina.github.io/app/) | 浏览器内的 WASM Worker，无需 Tylina 服务器或本地安装 |
| **桌面版** | [下载 macOS、Windows 或 Linux 版本](https://tylina.github.io/download/) | 电脑上的原生 Typst/Tinymist 进程 |
| **DeepSeek Harness** | [dsh-tylina](https://github.com/tylina/dsh-tylina) | 浏览器 WASM 或 Harness 主机上的原生进程，与当前会话共享工作区 |
| **MCP Apps（实验）** | [Tylina MCP App](integrations/mcp-app/) | 在兼容宿主中使用原生编译和交互文档预览 |
| **编程 Agent** | [Tylina Skill](https://github.com/tylina/tylina-skill) | 使用已连接编辑器的运行时，或通过 CLI/SDK 使用匹配的原生运行时 |

Web 工作区保存在当前浏览器中，可以下载工作区 ZIP 留存副本。
AI 是可选功能，使用你配置的服务和 API key；模型请求直接发给相应服务商。

### Windows 常见问题

- **安装后找不到 Tylina？** 请按 Windows 系统类型选择安装包：ARM64 用 `win-arm64.exe`，x64 用 `win-x64.exe`。下载的 EXE 是安装程序，不是安装后的应用。可以从「开始」菜单或桌面快捷方式启动 Tylina，也可以检查安装时选定的目录。如果仍无法启动，请查看 Windows 安全中心的「保护历史记录」，不要关闭防护或添加排除项。反馈时请附上 Windows 版本、安装包文件名，并注明是快捷方式还是安装后的应用文件缺失。
- **Oh My Posh 图标显示成方框？** 在提供「设置 → 终端 → 终端字体」的版本中，输入已安装的 Nerd Font 的准确字体名称，例如 `Hack Nerd Font Mono, monospace`。清空输入框可恢复默认。Tylina 不会代为安装字体。

## 开发与接入

Web 与 Electron 共用编辑器，通过独立的宿主适配层处理存储、菜单和运行时能力。
其他 Web 平台也可以通过嵌入 SDK 接入同一个编辑器。
共用的原生/WASM Rust 引擎 [tylina-tinymist](crates/tylina-tinymist/) 就在本仓库中，基于我们固定版本的 [Tinymist 分支](vendor/tinymist) 构建。[Tinymist Tylina VS Code 集成](https://github.com/tylina/tinymist-tylina) 则是独立的适配层。

[开发指南](docs/development.md) · [Web 开发](docs/web-development.md) · [嵌入 API](packages/embed/README.md) · [版本发布](docs/releasing.md)

Tylina 仍在持续开发中。欢迎[反馈问题](https://github.com/tylina/tylina/issues)，尽可能附上复现步骤和示例文档。

## 许可证与贡献

Tylina 采用 [MIT 许可证](LICENSE) 开源。第三方组件、模板、字体和素材保留各自的许可证及声明。欢迎贡献，详见 [贡献指南](CONTRIBUTING.md) 和[开发指南](docs/development.md)。
