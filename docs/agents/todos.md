# Tylina 当前任务

这里只保留未完成且已经确认有产品价值的任务。完成后删除条目；历史由 git 和测试保存。行为契约分别见 `product-design.md`、`document-editing-model.md` 与 `architecture.md`。

## 当前已授权：统一 Agent 接口

设计与取舍见 `../notes/active/2026-09-08-agent-command-interface.md`。
以下工作已获用户授权；此前“暂不执行”的建议顺序不限制此范围。最终统一 CI 前只做本地验证。

- [ ] 完成 one MCP/function tool + SDK command client 的三宿主真实验收；
      覆盖选区移焦、精确编辑、能力发现、图片结果、取消和会话切换。
- [ ] 统一 Electron 与 Web/DSH 的 canonical 文件编辑入口，消除只能全文件写入和持久化版本差异。
- [ ] 将侧栏、视图、Slides、Presenter、窗口、受支持设置与粘贴接到同一产品命令层；
      读取真实状态，保留焦点、IME、History 和用户手势限制。
- [ ] 提供 CLI 和独立 `tylina/tylina-skill` 仓库/submodule，供 Codex、Claude Code 等外部 Agent 安装；
      通过 npm SDK 自包含使用，真实验收发现、选区、编辑、编译、渲染与 PDF/PNG/SVG 导出。
- [ ] 梳理全部 Skills 的渐进发现、核心约束、领域资源和脚本；用实际 Agent 验证任务闭环。
- [ ] 对照 Typst Web Playground、typst-assets、Noto CJK 与 IBM Plex 审核字体覆盖、许可和懒加载。
- [ ] 完成下文既有稳定性、内存、性能、发布、网站与 Native 验收；最后再统一跨平台 CI。

## 建议下一轮顺序（暂不执行）

本节只记录下一轮的建议顺序。没有新的明确指令时，不据此自动开始实现。
详细任务与验收仍以本文后续条目、`roadmap.md` 和各行为契约为准。

1. 收口 Workspace 与自动保存生命周期。
   独立验证 active file、main file、Tinymist pin 与 preview lifecycle，
   并覆盖 Folder、Draft、File 切换、外部修改、rename、move、delete、
   resource transaction 与重启恢复。
2. 完成一次可归因的性能基线。
   分别记录 `pnpm dev` 空闲和持续输入时 Electron main、renderer、Vite、LSP、sidecar 的 CPU、RSS
   与 event-loop delay；再用 release 大文档量化 compile、IPC、SVG merge、DOM patch 和 mapping，
   根据数据决定 page cache、worker queue、idle prefetch 与 cleanup。
3. 最后收口 Slides Mode。
   重点处理复杂多 speaker-note/subslide owner、真实 Touying/Polylux 大工程、
   animation/overflow group 操作、packaged 内存预算、accessibility 与 Presenter 跨平台验收。

在前两项完成前，默认不继续扩张 Matrix、Plot 或其它 visual builder。
既有 Table 与 Mermaid 应先进入同一 selection、transaction、compile-validity 和压力测试体系，
不能继续形成各自独立的编辑规则。

## P0: Document 可靠性

### Target invariant

- [ ] 把真实 sidecar 的固定 seed 混合编辑 trace 扩到多文件、跨结构/跨页 selection、clipboard、IME 与 undo/redo；
      失败输出 seed、第一处失败步骤、最短操作前缀与 source，不为 fixture 写特例。

### Navigation 与 selection

- [ ] 在现有 provider-backed visual Up/Down 与单段落跨多条 source line 回归上，
      补跨视觉行、分页、不同字号和不可见 source 边界。
- [ ] 完整测试 nested/multi-content structure 的内外导航、return target 与方向边界，避免 structure/text 循环。
- [ ] 覆盖 `#box[Text]`、多参数 content blocks、table cells、figure caption+label、
      theorem title/body 的 Left/Right/Up/Down sequence。
- [ ] 完成 Shift+Arrow、Primary+Shift+Arrow、Shift-click、drag 与 selection ladder 的跨结构语义；
      exact rendered text 端点保留字符边界，非文本结构才作为原子范围进入扩选。
- [ ] 完成跨页拖选、拖动自动滚动和 provider 明确允许时的跨文件 selection。

### Delete、Enter 与 history

- [ ] 完成 text、text selection、structure selection、empty structure 与 invisible segment 的 Delete/Backspace 矩阵。
- [ ] 完成 Enter、Shift+Enter、Cmd+Enter 在 text caret、text selection、structure selection 与 lens 中的跨平台矩阵。
- [ ] 把 `MonacoUndoAdapter` 的 file lifecycle 支持扩展到 rename 和 binary resource element，并接入文件树的 revisioned durability queue。

### IME 与慢编译

- [ ] 建立 macOS 中文 IME 真实窗口矩阵: preedit、空格/Enter 选词、Backspace 改候选、取消、确认和确认后首字符。
- [ ] 覆盖 anchor、lens、Document-only、Split-right 和慢编译期间的 IME，不让候选窗跳到左上角。
- [ ] 补 single-flight queue 的端到端测试，覆盖 Document、Source、lens、paste 与 IME，并拒绝 stale result。

## P1: Lens 与 Invisible Parts

### Lens UI 与语言能力

- [ ] 用真实 inline math、code、reference、label、figure、Theorion 和 CeTZ 样例验收 lens viewport
      placement、四边独立缩放、对边固定、视口夹取、焦点和浮动按钮。
- [ ] 完成 lens source caret/selection 与 rendered preview 的双向 provider mapping。
- [ ] 设计跨文件 definition/references/rename 的 lens UX；默认不允许不可审计的外部 edit。

### Invisible Parts

- [ ] 用真实 Electron 窗口验收长 Preamble、空 Preamble、反向/向上拖选、Split 双 Monaco、
      中文 IME、completion/rename、local undo/redo、成功 finish、失败回退与边界重分类。
- [ ] 为 Preamble 与 Lens 设计可撤销的 source/resource 联合 draft transaction；完成前图片和其它
      resource action 必须明确拒绝，不能写 canonical source、history 或遗留文件。

## P1: 文件、Draft 与 Workspace

- [x] 原生 embedding transport 按真实缺失文件请求调用宿主 FS；验证与 PDF、PNG、SVG 导出通过真实浏览器验收。
- [ ] 构建并发布匹配的跨平台 Native runtime、SDK 与 Web assets，再为 Native DSH 启用按需工作区。
- [x] SDK、共享浏览器文件树与 Node partial store 按目录读取 metadata，取消自动递归扫描；
      文件内容、目录项和已访问目录分别设预算，保存使用独立的明确删除集合。
- [x] DSH 接入新版目录与保存接口，发布匹配的 SDK、Web assets 和 WASM bundle；
      普通侧栏与 Better Sidebar 通过实际安装验收。
- [ ] Native bundle 更新等待配套跨平台运行时；本机 macOS arm64 已通过实际安装验收。
- [x] Node workspace pool 以视图 lease 释放旧工作集，共享视图保留同一队列，关闭等待已接纳的操作。
- [x] Node lazy pool 共用跨项目字节预算，读取预留容量，保存前检查合并后的工作集。
- [ ] 为单层超大目录增加分页；继续量化浏览器、编译器和临时编码缓冲的内存占用。
- [ ] 把 active Source、main file、open models、Tinymist pin 与 preview compile lifecycle 做成独立状态测试。
- [ ] 完成 workspace 内文件/resource 创建、移动、复制、重命名、删除后的 Monaco/LSP/sidecar 同步与可撤销 durability transaction。
- [ ] 把 binary resource 生命周期纳入统一可撤销 durability transaction；Version History 仍只记录 canonical text，不复制资源 bytes。
- [ ] 处理 source rename cache invalidation 与 imported/include dependency 更新。
- [ ] 补 fonts、bib、data、images 与 package cache 的用户可见管理和错误体验。
- [ ] 重启验收 settings/recent/templates/drafts、sidebar、split ratio、active/main file 与 first render；
      不持久化 SVG 或 transient draft。

## P1: 增量性能

- [ ] 缩短大型文档首次 semantic index 构建的阻塞时间；队列合并不能替代 provider 本身的冷查询优化。
- [ ] 对照 Tinymist/typst.ts 实现 SVG page cache、worker render queue、generation guard、idle prefetch 与 cleanup。
- [ ] 验证 viewport rendering 不让 offscreen pages 空白，项目/模式切换不把 frame patch 到 detached root。
- [ ] 量化大文档瓶颈后再决定 artifact、IPC 与 page update 优化，不把所有延迟归因于 compile。
- [ ] 验证 packaged release sidecar、系统字体、package cache 与 dev release/debug profile 的性能差异。
- [ ] 对常驻 `pnpm dev` 的 idle 与持续输入分别记录 Electron main/renderer、Vite、LSP、sidecar 的 CPU、RSS
      与 event-loop delay；用相同 fixture 和采样窗口区分开发工具开销与 Tylina 自身泄漏，再决定优化位置。

## P1: Agent、Skills 与 MCP

- [ ] 后续评估单一 Tylina MCP 入口与 Skills 渐进式能力发现，减少常驻工具描述占用的上下文；
      保留现有 PNG、SVG、PDF 导出及完整文档工具能力，本轮不改工具协议。

- [x] 把内置 Skill 正文迁移到 packaged `resources/skills`，
      领域能力使用统一命名的真实 Skill 包，界面入口通过 catalog 映射到 `skill + mode`，
      由 main process 渐进加载共享 Typst core 与单一 domain resource；
      提供快速/复杂 Slides、图表、diagram、伪代码、定理和表格模式，
      并由 Tylina MCP 的只读 Skill resource tool 按 portable path 有界读取所需 packaged reference。
- [x] 把 SeaSlides Canvas、Plain 与 Rich 主题接入 Template Gallery；
      使用真实 Typst 预生成可复现的惰性本地预览，并支持离线 Draft/Folder 初始化。
- [x] 让 Agent 与 Gallery 共用 exact-version Template Registry；
      Agent 可以把已 inspect 的模板冲突安全地物化到当前 active workspace，
      自动隔离已有不同文件，并获得真实 destination、entrypoint 与文件结果。
- [x] 为 Skill Picker 全部入口声明 create/edit、transform、review 或 diagnose intent；
      顶层 workflow 对 blank、续写、选区、明确覆写、新 main 与多文件场景，
      使用同一 intent gate。
- [x] 打包有精确 revision 的 Typst/Touying 文档与 SeaSlides helper scripts；
      通过单一 MCP runtime surface 优先复用全局 `uv`，缺失时非阻塞准备私有副本，
      并把所有脚本约束在当前 workspace。
- [x] 用 production Electron、release sidecar 与 `GPT-5.6-Luna / Medium` 逐项运行 23 个内置 Skill；
      保存真实会话证据，并回归 domain resource、模板物化、main-file 切换、编译、渲染、
      权限与工具边界。
- [ ] 在现有内置 catalog、共享 Typst core 和按需领域 references 上，
      为论文、定理与证明、表格、笔记、报告和作业补齐可复用 templates 与真实 fixtures；
      保持 Touying 当前 recipe 的 package-version fixture；
      每项覆盖 Agent、selection、空行、失败和撤销。
- [ ] 内置 Skills 稳定后，实现 user/workspace Skills 的安装、启停、更新、来源、信任、
      配置和失败恢复。
- [ ] 为 Tylina MCP 2.0 增加跨 include 的 compiled/exported outline 等只读工具。
- [ ] 为会话资料库补重命名、置顶、归档和导出；
      在会话切换器中把等待授权或输入与普通后台运行明确区分。
- [ ] 在 packaged macOS、Windows、Linux 记录真实 ACP Agent 的启动、权限、恢复、
      MCP、退出清理与 Document benchmark；
      fixture smoke 不能替代真实 Agent、系统 IME 和进程树验收。

## P2: Source、Split 与 Tinymist 工具

- [ ] 验收并补齐 Source/Document active range、scroll、errors 与跨文件跳转的剩余路径。
- [ ] 稳定 inlay hints refresh/cache，提供用户开关；新结果前不闪烁，真实空结果能清空。
- [ ] 完善 Symbol Palette 的键盘导航、Lens 持续插入和 packaged 离线手写验收。
- [ ] 用 packaged Electron 验收离线 Quiver insert-only 实验的绘制、真实 Fletcher preview、
      Source/Document/Preamble 目标、一次 Undo、暗色模式与键盘焦点；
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
- [ ] 用 table/figure/theorem/container 验收内部文本 direct edit、外层 selection、ladder、delete 与 lens；
      partial-copy 继续补三层嵌套结构、跨文件不可扩展边界和反向 selection。

## P2: Package 与真实项目

- [ ] 为 native、CeTZ、Fletcher、Lilaq、Theorion/showybox、Touying 建立统一 Level 0-4 验收表，不按包写前端特判。
- [ ] 每个优先 package 至少覆盖 compile、生成内容的唯一 semantic hit、嵌套/跨页 selection、text/lens edit、
      commit/cancel、undo、error 与多文件歧义；不能让内层视觉结构吸收外层 shape/container。
- [ ] 用 `local/github/compiled` 选择真实 fixture，并记录必要资源/字体/package；不复制整批语料。
- [ ] 以大型论文/模板验证 imports、show/set、outline、bibliography、pagebreak、figure/table/math 与 multi-file lifecycle。

## P3: 产品化

- [x] 完成 Slides Mode 的 provider-backed drag reorder、候选编译与 Undo 真实 Electron 验收。
- [x] 完成 Slides Mode 的 custom constructor compile probe、compiled section 分隔、
      完整 filmstrip 键盘操作与草稿 note 切页保留。
- [x] 完成 Slides Mode 的 Outline 工具面 filmstrip、按页惰性 raster 缩略图、跟手菜单、
      滚动末尾追加入口、provider-backed 双向 pointer/keyboard 重排、
      constructor 预分析与底部 speaker-note 控制；
      25 页真实 Electron deck 的三轮开关保持 heap、DOM nodes 与 listeners 有界。
- [x] 用 Touying notes/overlay、大型 section、title/implicit/explicit/focus/callback
      与 Polylux overlay fixtures，
      对每个 provider-owned logical slide 验证逐字复制、重新编译、标题、subslide、physical pages、
      overlay identity 与 speaker notes 保持。
- [x] 区分 logical slide、subslide 与 physical page；用 Touying 自然溢出、callback repeat、
      缺失 PDFPC 和 Polylux overlay fixture 验证降级分组，显示独立 overflow 序号，
      并完成 compile-validated 新增动画步骤。
- [x] Slides 结构重排保留 active logical/physical page identity；唯一 speaker-note owner 覆盖组内
      subslides/overflow pages；外部 AI transition 跨页时逐个跟随 mapped focus。
- [x] 完成 Outline 大纲/缩略图的分 mode nullable 偏好、provider `entryCaret`、
      native heading/continuation/call source slots，以及由实际 planner 产生的结构操作 capability；
      Document 缩略图使用独立居中 page reveal，不再借 caret 导航滚页；
      Slides 缩略图入口先经 provider target 确认并采用 latest-wins；
      导航 anchor 在写入 DOM 前保持 physical page 数，拒绝后恢复或跳过 unsafe range；
      结构焦点跨安全 anchor frame 保持，视图重挂载也不复用已撤销图片 URL。
- [ ] 完成 Slides Mode 的复杂多 note/subslide source owner、真实窗口 accessibility 与真实大 deck 内存验收。
- [ ] 为 Slides 的 sidecar/LSP 常驻内存和多轮 open/exit RSS 建立 packaged budget；
      renderer heap、DOM nodes 与 listeners 已通过 25 页三轮真实 Electron 有界验收。
- [ ] 用真实 Touying/Polylux workspace 继续验收新建/删除、overlay 分组、跨平台 Outline 工具恢复、
      animation step、speaker notes edit/add/cancel、候选编译失败不落 history，
      以及 Document caret/selection/Lens 保持同一状态机。
- [ ] 用真实 macOS/Windows/Linux 窗口和单/双显示器验收 Presenter 的 audience 全屏、speaker controls、全部快捷键、PDFPC notes、
      关闭/崩溃清理与 packaged preload。
- [ ] 收敛原生 titlebar、Zen chrome、键盘可发现性、focus-visible 与 accessibility。
- [ ] 完成 Template Gallery offline/error/cancel/cache 体验和 Draft/Folder 初始化真实窗口矩阵。
- [ ] 补齐 autosave、fonts/packages、formatter/lint 与 preview preferences 的可持久化 Settings controls。
- [ ] 在已有 link-only 更新检查上设计签名 artifact、用户确认、下载、安装与失败恢复；
      同时完成数据迁移、日志、崩溃恢复和 sidecar/LSP lifecycle。
- [ ] 建立 macOS/Windows/Linux 的 IME、font、path、dialog、shortcut 与 packaging 验收。

## 暂不进入任务队列

以下不是当前承诺，除非新的用户需求和真实设计证据使其进入 roadmap:

- cloud sync、实时协作、插件市场；
- AI 作为核心编辑入口；
- 为每个 Typst package 建专用基础编辑器；
- 直接复制 Hilbert 的全部 visual builders 或 Tinymist 的 VS Code views。
