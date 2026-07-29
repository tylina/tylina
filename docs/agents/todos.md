# Tylina 当前任务

这里只保留未完成且已经确认有产品价值的任务。完成后删除条目；历史由 git 和测试保存。行为契约分别见 `product-design.md`、`document-editing-model.md` 与 `architecture.md`。

## P0: Document 可靠性

### Target invariant

- [ ] 把 `text > visible/invisible/coarse > placeholder` 做成统一 target resolution pipeline，删除剩余 source-offset、
      空白和旧坐标 fallback。
- [ ] 用真实 Electron 为 Document-only 与 Split-right 建立同一 click、arrow、input、delete、IME、Lens 状态矩阵；
      只保留真实发现的模式分叉修复。

### Navigation 与 selection

- [ ] 让 Up/Down 使用 rendered visual target，而不是 source line/column 近似；覆盖跨视觉行、分页和不同字号。
- [ ] 完整测试 nested/multi-content structure 的内外导航、return target 与方向边界，避免 structure/text 循环。
- [ ] 覆盖 `#box[Text]`、多参数 content blocks、table cells、figure caption+label、
      theorem title/body 的 Left/Right/Up/Down sequence。
- [ ] 完成 Shift+Arrow、Primary+Shift+Arrow、Shift-click、drag 与 selection ladder 的跨结构语义；结构作为原子范围进入扩选。
- [ ] 完成跨页拖选、拖动自动滚动和 provider 明确允许时的跨文件 selection。

### Delete、Enter 与 history

- [ ] 完成 text、text selection、structure selection、empty structure 与 invisible segment 的 Delete/Backspace 矩阵。
- [ ] 完成 empty heading/list/enum/term/style/raw 的退化、合并与连续删除，不留下坏 marker。
- [ ] 完成 Enter、Shift+Enter、Cmd+Enter 在 text caret、text selection、structure selection 与 lens 中的跨平台矩阵。
- [ ] 把 `MonacoUndoAdapter` 的 file lifecycle 支持扩展到 rename 和 binary resource element，并接入文件树的 revisioned durability queue。

### Placeholder 与空白

- [ ] 验证连续 Enter 产生的多个空编辑位都可达、可删除、可恢复，并且 canonical source 不含 anchor。
- [ ] 完成 term description、empty style/raw run 和 composition+anchor 组合。

### IME 与慢编译

- [ ] 建立 macOS 中文 IME 真实窗口矩阵: preedit、空格/Enter 选词、Backspace 改候选、取消、确认和确认后首字符。
- [ ] 覆盖 anchor、lens、Document-only、Split-right 和慢编译期间的 IME，不让候选窗跳到左上角。
- [ ] 补 single-flight queue 的端到端测试，覆盖 Document、Source、lens、paste 与 IME，并拒绝 stale result。

## P1: Lens 与 Invisible Parts

### Lens lifecycle

- [ ] Lens error 复用克制的文档错误位置，不在编辑器下方堆显眼面板。

### Lens UI 与语言能力

- [ ] 用真实 inline math、code、reference、label、figure、Theorion 和 CeTZ 样例验收 lens viewport placement、尺寸、焦点和浮动按钮。
- [ ] 完成 lens source caret/selection 与 rendered preview 的双向 provider mapping。
- [ ] 设计跨文件 definition/references/rename 的 lens UX；默认不允许不可审计的外部 edit。

### Invisible Parts

- [ ] 用真实 Electron 窗口验收长 Prefix、空 Prefix、Split 双 Monaco、中文 IME、completion/rename、undo/redo 与成功 compile 后的边界重分类。
- [ ] 补齐 Backspace 从 visible target 遇到 invisible segment 时进入编辑面的覆盖；不得静默跳过或画假 caret。

## P1: 文件、Draft 与 Workspace

- [ ] 把 active Source、main file、open models、Tinymist pin 与 preview compile lifecycle 做成独立状态测试。
- [ ] 完成 workspace 内文件/resource 创建、移动、复制、重命名、删除后的 Monaco/LSP/sidecar 同步与可撤销 durability transaction。
- [ ] 把 binary resource 生命周期纳入统一可撤销 durability transaction；Version History 仍只记录 canonical text，不复制资源 bytes。
- [ ] 处理 source rename cache invalidation 与 imported/include dependency 更新。
- [ ] 补 fonts、bib、data、images 与 package cache 的用户可见管理和错误体验。
- [ ] 重启验收 settings/recent/templates/drafts、sidebar、split ratio、active/main file 与 first render；
      不持久化 SVG 或 transient draft。

## P1: 增量性能

- [ ] 把真实 Electron lens 生命周期纳入 benchmark。
- [ ] 对照 Tinymist/typst.ts 实现 SVG page cache、worker render queue、generation guard、idle prefetch 与 cleanup。
- [ ] 验证 viewport rendering 不让 offscreen pages 空白，项目/模式切换不把 frame patch 到 detached root。
- [ ] 量化大文档瓶颈后再决定 artifact、IPC 与 page update 优化，不把所有延迟归因于 compile。
- [ ] 验证 packaged release sidecar、系统字体、package cache 与 dev release/debug profile 的性能差异。

## P1: Agent、Skills 与 MCP

- [ ] 产生 source-backed selection 时自动显示可移除的 composer 附件；Nodes selection 同样附加 provider-backed semantic node。
      用户移除后，同一 composer draft 不得秘密重新附加，也不得自动发送。
- [ ] 建立可复用的 Typst 核心 Skill，再完善 Touying、论文、定理与证明、表格、笔记、报告和作业 Skills；
      每项覆盖 Agent、selection 与空行入口，以及编译、视觉复核、失败和撤销。
- [ ] 内置 Skills 稳定后，实现 user/workspace Skills 的安装、启停、更新、来源、信任、配置和失败恢复。
- [ ] 为 Tylina MCP 2.0 增加结构化 diagnostics、按 page/PPI 获取 PNG、overview、outline、
      provider-backed semantic targets 与 templates 列表等只读工具。
- [ ] 完善会话资料库的搜索、重命名、置顶、归档、按 workspace 分组和导出；
      区分后台运行、等待授权或输入、完成、断开与可恢复状态。
- [ ] 在 packaged macOS、Windows、Linux 记录真实 ACP Agent 的启动、权限、恢复、MCP、退出清理与 Document benchmark；
      fixture smoke 不能替代真实 Agent、系统 IME 和进程树验收。

## P2: Source、Split 与 Tinymist 工具

- [ ] 验收并补齐 Source/Document active range、scroll、errors 与跨文件跳转的剩余路径。
- [ ] 稳定 inlay hints refresh/cache，提供用户开关；新结果前不闪烁，真实空结果能清空。
- [ ] 完善 Symbol Palette 的键盘导航、Lens 持续插入和 packaged 离线手写验收。
- [ ] 用 packaged Electron 验收离线 Quiver insert-only 实验的绘制、真实 Fletcher preview、Source/Document/Prefix 目标、一次 Undo、暗色模式与键盘焦点；
      通过使用频率和生成源码质量验收后再决定产品化或 round-trip reopen。
- [ ] 继续参考 Tinymist 完成 on-enter、lint、resource drop 与文件选择导入，避免前端复制 Typst 语义。
- [ ] 为 Import Content 增加真实 TeX parser/converter 与 Word/PowerPoint/Excel 二进制文件解析；未接入前对应格式必须明确 unavailable，不能用正则或纯文本冒充转换。
- [ ] 用 CJK、math、table、code、image、font、package 与多页 fixture 验收 PDF/PNG/SVG/HTML/Markdown/TeX/Text/Query 输出质量、错误提示和命名覆盖。
- [ ] 完成外部 package/source 的只读 navigation UX，不允许 Document 或 lens 编辑 workspace 外文件。

## P2: Typst 写作结构

- [ ] 完成 heading/list/enum/term 的自然输入、续写、退化、嵌套与 placeholder UX。
- [ ] 完成 fenced raw/code block surface，使语言 tag 与正文拥有正确的独立编辑边界。
- [ ] 验证 Codly/Zebraw 装饰下的 raw mapping；无法定位时进入 raw lens/Split。
- [ ] 完成 URL、reference、citation、attachable label、escape、linebreak 与 comment 的 source-context 行为。
- [ ] 完成 table/figure/theorem/container 的内部文本 direct edit、外层 selection、ladder、copy/delete 与 lens。

## P2: Package 与真实项目

- [ ] 为 native、CeTZ、Fletcher、Lilaq、Theorion/showybox、Touying 建立统一 Level 0-4 验收表，不按包写前端特判。
- [ ] 每个优先 package 至少覆盖 compile、hit/target、selection、text/lens edit、commit/cancel、undo、error 与多页/跨文件。
- [ ] 用 `local/github/compiled` 选择真实 fixture，并记录必要资源/字体/package；不复制整批语料。
- [ ] 以大型论文/模板验证 imports、show/set、outline、bibliography、pagebreak、figure/table/math 与 multi-file lifecycle。

## P3: 产品化

- [ ] 用真实 macOS/Windows/Linux 窗口和单/双显示器验收 Presenter 的 audience 全屏、speaker controls、全部快捷键、PDFPC notes、
      关闭/崩溃清理与 packaged preload。
- [ ] 收敛原生 titlebar、Zen chrome、键盘可发现性、focus-visible 与 accessibility。
- [ ] 完成 Template Gallery offline/error/cancel/cache 体验和 Draft/Folder 初始化真实窗口矩阵。
- [ ] 补齐 autosave、fonts/packages、formatter/lint 与 preview preferences 的可持久化 Settings controls。
- [ ] 完成安装、更新、数据迁移、日志、崩溃恢复和 sidecar/LSP lifecycle。
- [ ] 建立 macOS/Windows/Linux 的 IME、font、path、dialog、shortcut 与 packaging 验收。

## 暂不进入任务队列

以下不是当前承诺，除非新的用户需求和真实设计证据使其进入 roadmap:

- cloud sync、实时协作、插件市场；
- browser-only/WASM 产品线；
- AI 作为核心编辑入口；
- 为每个 Typst package 建专用基础编辑器；
- 直接复制 Hilbert 的全部 visual builders 或 Tinymist 的 VS Code views。
