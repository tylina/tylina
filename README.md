<p align="center"><img src="docs/media/tylina.svg" width="72" alt="Tylina"></p>
<h1 align="center">Tylina</h1>
<p align="center"><strong>Write on the page. Create with Typst.</strong></p>
<p align="center"><strong>English</strong> · <a href="README.zh-CN.md">简体中文</a></p>
<p align="center"><a href="https://tylina.github.io/app/">Open the Web editor</a> · <a href="https://tylina.github.io/download/">Download for desktop</a> · <a href="https://github.com/tylina/tylina/releases">Releases</a> · <a href="https://tylina.github.io/demo/">Watch the demo</a></p>

Tylina is an open-source, document-first editor for [Typst](https://typst.app/), available in your browser and on your desktop.
Write directly on the typeset page, then open the source beside it whenever you need more control.

[![Editing a Typst document in Tylina](https://tylina.github.io/demo.gif)](https://tylina.github.io/demo/)

## From an idea to a finished document

Create a **résumé, poster, academic presentation, chart, paper, notebook, report, or book**.
Browse the template library, bring your own Typst project, or ask your AI assistant to help you get started.

- **Write naturally.** Document is the default surface. Split gives you the full source editor; Source Lens opens a small section in place.
- **Work with your agent.** Keep conversations and document tools beside your writing. Both Web and desktop include the Pi Agent: configure your model API endpoint and key in Settings without installing a CLI. Desktop also supports external ACP agents.
- **Present and publish.** Use Slides Mode, presenter view, visual tools for equations and diagrams, and PDF or workspace export.
- **Keep your files.** Projects remain ordinary Typst source and resources, with local workspaces, version history, and GitHub/GitLab import. Complete supported repositories can sync through Git.
- **Make it yours.** Light and dark themes, English and 简体中文, and fonts loaded when your document needs them.

[Explore templates and examples →](https://tylina.github.io/#scenes)

## Choose where to write

| | Get started | Where compilation runs |
| --- | --- | --- |
| **Web** | [Open Tylina](https://tylina.github.io/app/) | WASM Workers in your browser; no Tylina server or local installation |
| **Desktop** | [Download for macOS, Windows, or Linux](https://tylina.github.io/download/) | Native Typst/Tinymist processes on your computer |
| **DeepSeek Harness** | [dsh-tylina](https://github.com/tylina/dsh-tylina) | Browser WASM or native processes on the Harness host, sharing the conversation's workspace |
| **MCP Apps (experimental)** | [Tylina MCP App](integrations/mcp-app/) | Native compilation and interactive previews in compatible Agent hosts |
| **Coding Agent** | [Tylina Skill](https://github.com/tylina/tylina-skill) | Use the connected editor's runtime, or a matching native runtime through the CLI/SDK |

Web workspaces are stored in this browser. Download a workspace ZIP to keep a portable copy.
AI is optional and uses your configured provider and API key; model requests go to that provider.

### Windows troubleshooting

- **Can't find Tylina after installing?** Choose the installer for your Windows system type: `win-arm64.exe` for ARM64 or `win-x64.exe` for x64. The downloaded EXE is the installer, not the installed app. Launch **Tylina** from Start or the desktop shortcut, or check the installation folder selected in setup. If it still won't open, check Windows Security's **Protection history** without disabling protection or adding an exclusion. When reporting the problem, include the Windows version, installer filename, and whether the shortcut or installed app is missing.
- **Oh My Posh icons show as boxes?** In builds with **Settings → Terminal → Terminal font family**, enter the exact family name of an installed Nerd Font, such as `Hack Nerd Font Mono, monospace`. Clear the field to restore the default. Tylina doesn't install fonts for you.

## Build and integrate

The Web and Electron apps share the editor, with separate host adapters for storage, menus, and runtime capabilities.
The embedding SDK lets other Web platforms host the same editor.
The shared native/WASM Rust engine, [tylina-tinymist](crates/tylina-tinymist/), is part of this repository and builds against our [pinned Tinymist fork](vendor/tinymist). The [Tinymist Tylina VS Code integration](https://github.com/tylina/tinymist-tylina) is a separate adapter.

[Development guide](docs/development.md) · [Web development](docs/web-development.md) · [Embedding API](packages/embed/README.md) · [Releases](docs/releasing.md)

Tylina is under active development. [Report a problem](https://github.com/tylina/tylina/issues) with the steps to reproduce it and a sample document when possible.

## License and contributions

Tylina is released under the [MIT License](LICENSE). Third-party components, templates, fonts, and assets retain their respective licenses and notices. Contributions are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md) and the [development guide](docs/development.md).
