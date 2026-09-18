# Tylina 当前任务

这里只保留未完成且已经确认有产品价值的任务。完成后删除条目，历史由 Git 和测试保存。
行为契约分别见 `product-design.md`、`document-editing-model.md` 与 `architecture.md`。
设计记录按 [记录规则](../notes/README.md) 管理；
原有完成项已移至 [历史快照](../notes/archived/2026-09-08-completed-task-snapshot.md)。

## 当前已授权：完成 P0 和 P1

当前目标包含部署安全和以下 P1 能力，不能以发布候选通过替代整个目标完成。
暂停扩展目录分页、复杂缓存和其它未经证据确认必要的优化；保留按需读取与已有安全边界。

1. 本地构建实际发布产物，验证复杂 Slides 编辑、编译取消与恢复、工作区切换和保存。
2. 验证 Agent 读取当前选区、精确修改与保存，以及 DSH 跟随会话、按需文件读取和单工具入口。
3. 核对 npm 已发布版本，准备不冲突且相互匹配的 SDK、Web assets 与 DSH bundle。
4. 完成通用 SDK／tylina-skill 的可视化连接、真实 Agent 选区协作和客户端验收。
5. 完成无 main、Draft、main 删除及文件移动／重命名／删除的同步、保存与撤销。
6. 审核常用字体覆盖、许可与按需加载，完成启动、持续编辑与内存基线。

P0 关键流程通过后可先部署，随后继续完成 P1；不能把“暂缓”记作“完成”。
后续 Web 更新继续通过实际归档、本地组合站点及公开部署验收；
跨平台 Native CI 仍留到本地确认后的最终统一运行，不提前触发。
窗口、设置、粘贴、Presenter 全屏等剩余全应用控制，以及 Native Git、GitLab 同步和完整离线升级属 P2。
这些仍保留在下文长期任务中，不属于本轮 P0／P1 完成条件。

## 已授权：统一 Agent 接口

设计与取舍见 [统一 Agent 接口](../notes/active/2026-09-08-agent-command-interface.md)。
以下工作已获用户授权。跨平台发布运行统一 CI，普通 Web 与文档更新继续本地验证。

- [ ] 复核 Electron 综合冒烟脚本的富文本 Typst 粘贴与 Draft 自动保存；
      `node benchmarks/electron/external-edit-smoke.mjs` 在 `verifyWebTypstPaste` 接受粘贴后，
      等待磁盘正文超时，尚未进入外部编辑动画检查。先判断实际粘贴行为与测试预期是否一致，
      不以独立动画测试通过替代此项验收。
- [ ] 完成 one MCP/function tool + SDK command client 的三宿主真实验收；
      覆盖选区移焦、精确编辑、能力发现、图片结果、取消和会话切换。
      Web Pi 已通过真实 DeepSeek 的模型发现、编辑、编译、PDF 导出、Undo/Redo 和刷新后继续会话；
      真实模型也已通过 Agent 移焦后读取当前 Source 选区、精确修改、保存与刷新恢复，
      独立比较确认选区外每个字符不变；继续验收其它模型与失败边界。
      DSH 的 WASM 与 macOS arm64 Native bundle 已通过实际宿主的加载、编辑、保存、
      选区移焦、PDF/PNG/SVG 导出、会话隔离、窗口恢复与销毁验收，
      包含启用和未启用 Better Sidebar，以及提交前、提交后取消。
      这些流程使用受控模型回复及真实工具、编译器与文件系统；
      WASM bundle 0.4.6、Web assets 0.4.4、SDK 0.4.3（next）及字体包 0.4.1 已发布；
      已验证不使用本地覆盖的 npm 依赖构建和插件安装，以及指定版本的真实更新命令。
      DSH WASM 本地候选已通过真实 DeepSeek 的移焦选区读取、精确编辑、保存及 PDF/PNG/SVG 导出，
      完整流程含窗口恢复、取消与无未捕获错误检查；修复了连续 Source 选区触发 React 更新深度错误。
      Electron 已验证连续 Source 导航、移焦后 MCP 选区读取、精确编辑与文件／资源 Undo/Redo。
      Web assets 0.4.5 已发布并核对注册表摘要；DSH 0.4.7 已通过匹配依赖的安装验收，
      已推送公开仓库并创建 GitHub Release，npm 注册表摘要及真实隔离配置升级命令均已验证。
      官网 Web app 已部署此修复。实际归档检查通过，本地组合站点和公开站点各 36 项验收均通过；
      前两个版本的旧标签页升级兼容性两项通过。
      六个平台 Native 已通过统一发布 CI，运行时 0.4.3 已发布；
      DSH WASM／Native 0.4.12、SDK 0.4.4、Web assets 0.4.10 为当前匹配的稳定版本。
      不能把受控回复算作真实模型验收，也不能把 CI 替代所有平台的真人交互验收。
- [x] 0.15.2 已把 Web 的 Pi 失效模型显式重选修复
      同步到 Desktop、Web、SDK、Native、DSH、VS Code、官网与核心 Skill 集合；
      六个平台发布 CI、冷缓存 Skill 门禁、DSH WASM／Native packed-install 验收均通过，
      npm 包、独立 Skill、Web 归档、桌面下载与官网稳定频道均已发布并验证。
- [ ] 补齐 Draft 二进制资源、目录和文件生命周期的统一 Undo 与 durability；
      普通工作区的单文件移动、重命名和删除沿用同一源码 Undo，按需加载原始字节；
      目录移动、重命名和删除已接入所选子树 admission、整体 Undo 与统一保存；
      真实 Web 与 Electron 普通工作区、Draft 已验证多级正文、二进制、零字节文件和空目录的恢复。
      无 main 的 Web 目录操作已验证保存失败重试，Electron 普通工作区与 Draft 已验证目录恢复及重启。
      迟到目录枚举与并发删除的冲突已修复；Native／Draft 已验证整批失败时的回滚、外部改写保护、
      新增子文件保留与失败后重启、重试。Draft metadata 与正文、资源共用同一版本保护事务。
      Native 文件普通权限丢失已修复，真实 Electron 普通工作区和 Draft 验证了 `750`、`700`、`600`；
      目录迁移及 Undo/Redo 保留相应文件权限，独立 Node SDK 也已验证权限随快照恢复。
      目录自身的普通权限已随 `entryModes` 进入共享快照、Undo 与保存；
      真实 Web 已验证嵌入回调保真，Electron 普通工作区和 Draft 已验证 `770`、`750`、`700`。
      外部目录导入与懒加载 SDK 已验证已知权限保留，未知权限不推测，不读取无关文件内容。
      图片粘贴已改为只准备内存资源，再随正文接受与保存，不再提前写入磁盘或 Browser store；
      真实 Web 已验证首次保存失败后的 Undo、重试、Redo 与原始图片字节恢复，
      Electron 已验证粘贴、外部资源移除、联合 Undo/Redo、磁盘字节和真实编译。
      失败回滚已验证目录普通权限恢复、外部新增子文件保留，以及已发布文件被外部改写后的独立保护；
      纯资源工作区及图片粘贴已加入同一 Monaco Undo，资源与正文共同恢复；
      真实 Web 已验证资源删除、保存失败重试及恢复后编译，Electron 已验证原始磁盘字节与联合 Undo/Redo。
      Web 与 Electron 已将无 main 界面投影、Agent 文件命令、保存及全局 Undo 接入同一源码仓库。
      无 main 的手动文本编辑沿用 Source/Split、每文件 Undo 和实时 Agent 选区；
      真实窗口已验证无 main 编辑、main 创建和删除、Undo/Redo 后重新编译；
      Web 已验证保存失败后保留编辑并单独重试，Electron 已验证保存后重启恢复。
      桌面 Draft 已支持无 main 持久化、零字节资源和 main 删除后的 Undo/Redo 与真实窗口重启。
      Draft 文件树已接入新建、重命名、移动和删除；真实窗口验证了单文件 Undo/Redo 与空目录重启恢复。
      目录元信息已进入统一历史与保存，Electron 普通工作区和 Draft 已验证新建空目录 Undo/Redo 后的磁盘状态；
      Web Draft 已验证相同操作后的浏览器持久化与刷新恢复。
      main 路径变化保留同一 Draft recent 身份与用户名称，包含原本无 main 的草稿第一次选择入口；
      真实 Electron 已验证该流程随后删除 main、Undo/Redo 及重启，保存不再预先清空 Draft 目录。
      Electron 普通工作区与 Draft 导入已共用受保护 Node 事务；
      真实拖放验证文本、二进制与零字节资源整批 Undo/Redo，非空目录整体 Undo 不计入此验收。
      完成 Web/DSH/Electron 全部命令的一致性验收，覆盖持久化失败和并发用户编辑期间的验证回执。
- [ ] 在已接入侧栏子视图、History 和缩放的 `view.state` / `view.set` 上补齐窗口、
      受支持设置与粘贴；读取真实状态，保留焦点、IME、History 和用户手势限制。
      `presenter` 已接入状态、开始、跳页、停止、浏览器手势入口和所属编译、备注准备请求的取消；
      继续补齐全屏控制与剩余跨平台窗口验收。
- [ ] 在已接入模板与 Skill 运行时的独立磁盘 SDK/CLI/stdio 上补齐可视化窗口连接，发布匹配 SDK；
      外部 Codex 已通过独立磁盘报告任务验收发现、编辑、编译、渲染与 PDF/PNG/SVG 导出；
      表格任务已验证通过单工具按需读取领域 Skill、保留数据和无关文件，并独立验证一页导出结果。
      Electron 已授权连接已通过真实 Codex 的 Document 移焦选区、精确编辑、渲染、保存与 Undo/Redo。
      SDK/CLI 已支持显式 MCP JSON 配置；Electron 已提供直接导出／撤销入口，
      真实窗口和 MCP 验证无需内置会话的编辑、保存、撤销授权及 Undo。
      打包版 macOS 已通过真实界面导出授权、单工具发现、编译、页面图片、编辑、保存、
      撤销读写授权和 Undo；独立磁盘 SDK 与真实 Codex 报告任务也已使用匹配 Native 候选验收。
      继续完成其它宿主、客户端和跨平台验收；本机 Claude Code 尚未登录。
- [ ] 梳理全部 Skills 的渐进发现、核心约束、领域资源和脚本；用实际 Agent 验证任务闭环。
      内置核心集合已支持独立版本、最低 Tylina 版本、多兼容下限 release index、
      Web 随部署固定 snapshot；Electron／SDK／DSH 后台原子更新并在下次启动启用。
      正式统一到 0.15.2 时，因 `package.list.demoPath` 已成为 Skill 消费的宿主工具契约，
      将 `minimumTylinaVersion` 同步提高到 0.15.2；普通内容更新不提高该下限。
      继续完成真实发布资产、旧版宿主升级、断网／损坏回退及实际 Agent 的跨版本验收。
      全量复核 19 个内置 Skill、package recipes、入口文案和 progressive resources；
      显式选择 Skill 时先用其精确本地资源；
      只有资源缺失、不适用或证据不足才搜索 catalog 或外部资料。
      用真实 Pi Agent 重跑音乐、幻灯片、论文／学位论文、试卷、简历／海报、
      表格／图表和文献调研；保存 session log、最终源码、真实 validation 和页面截图，
      并记录不必要搜索、失败重试与工具调用数。
- [ ] 全量复核 Tylina Agent tools 的 schema、模型结果、错误、截断和 UI presentation；
      canonical structured value、模型可读文本和 Web／DSH 卡片分别投影，
      不再默认向模型或用户渲染完整 JSON。对照 Pi 与 DSH 的 read／edit／write、Skill loader
      和 replay-safe presentation，并验收旧版／当前 DSH 以及有／无 Better Sidebar。
- [ ] 盘点已在 App／sidecar 实现、但未在 Tylina command catalog 公开的文档能力；只纳入
      保持 canonical source/resource ownership 的语义工作流，并把宿主文件操作、用户手势
      与纯 UI 状态明确留在原 owner。优先将 Content Import 暴露为可预览、报告保真警告、
      明确确认后才写入新 `.typ` 或当前选区的能力：工作区 UTF-8 plain text、Markdown、Typst、
      HTML、TeX、MathML 与已有图像资源都须走其 parser/sidecar 路径，
      再用真实编译和渲染回执验收；不做正则或字符替换，也不把
      `document.import`（PDF/DOCX/PPTX/XLSX→Markdown）误称为反向转换。
- [ ] 对照 Typst Web Playground、typst-assets、Noto CJK 与 IBM Plex 审核字体覆盖、许可和懒加载。
      字体面板已传递实际 FontInfo.axes，真实 Native LSP 与 Web/WASM 验证了 Fira Code 的 300–700；
      列表不预加载该字体，点击样例后才下载；
      本地 WASM 与 macOS Native 已重建并对齐 Tinymist 提交 e783f482，真实 LSP 与生产 Web 字体检查通过；
      Web assets 0.4.6 已发布并核对注册表摘要，复用的 171 个字体资源文件与已发布 0.4.1 完全一致；
      DSH 0.4.8 已固定依赖 0.4.6，并通过不使用本地替换的隔离安装验收；
      公开源码与 GitHub Release 已更新，附件与 npm 注册表摘要匹配；
      隔离配置中的指定版本升级已成功，并确认安装 DSH 0.4.8 与 Web assets 0.4.6。
      官网已部署 3a4d48b60509，归档校验及 Pages 发布通过；
      本地组合站点与公开站点各 37 项验收通过，前两个版本的旧标签页升级两项通过。
      Native 正式产物及其它平台留到最终统一 CI。
      补充时固定上游文件和独立许可证，验证真实字体元数据与按需加载，不复制整个 Playground 目录。
      真实 WASM 已复现：纯拉丁文档的首选 Libertinus 尚未加载时，
      临时 fallback 会额外请求约 17 MB 的 Noto Sans SC；关闭 fallback 后只请求 Libertinus。
      优化须保留真实字体回退与并发下载，不能根据字体名称或源码文本猜测并屏蔽依赖。
- [ ] 完成下文既有稳定性、内存、性能、发布、网站与 Native 验收；最后再统一跨平台 CI。

## 可靠性工作的依赖顺序

当前 Agent 接口工作与可靠性验收共同推进；涉及编辑、工作区或编译的能力先满足对应前置边界。
以下顺序用于安排依赖，详细任务与验收以本文后续条目、`roadmap.md` 和各行为契约为准。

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
      固定交互 fixture 的真实 Electron Document／Split 各 75 项通过且指纹一致；
      两种布局均通过从多行段落跨嵌套块、grid、table、caption、theorem body 到后续物理页的四向连续导航，
      全程保留 provider feedback 与原始源码；仍需补齐其它结构边界与组合选择。
- [ ] 覆盖 `#box[Text]`、多参数 content blocks、table cells、figure caption+label、
      theorem title/body 的 Left/Right/Up/Down sequence。
- [ ] 完成 Shift+Arrow、Primary+Shift+Arrow、Shift-click、drag 与 selection ladder 的跨结构语义；
      exact rendered text 端点保留字符边界，非文本结构才作为原子范围进入扩选。
- [ ] 完成跨页拖选、拖动自动滚动和 provider 明确允许时的跨文件 selection。
      真实 Electron 的 Document／Split 已验证上下边缘停留触发自动滚动、跨页精确源码选区及松手停止；
      目标页不由测试主动滚动。组件回归验证取消清理、避免误提交和后续拖选恢复；
      操作系统实际取消事件及跨文件边界仍需验收。

### Delete、Enter 与 history

- [ ] 完成 text、text selection、structure selection、empty structure 与 invisible segment 的 Delete/Backspace 矩阵。
- [ ] 完成 Enter、Shift+Enter、Cmd+Enter 在 text caret、text selection、structure selection 与 lens 中的跨平台矩阵。
- [ ] 单文件 rename 与 binary resource element 已接入文件树和原写队列；
      继续完成目录事务，以及保存期间并发输入、切换工作区和失败恢复的完整验收。

### IME 与慢编译

- [ ] 建立 macOS 中文 IME 真实窗口矩阵: preedit、空格/Enter 选词、Backspace 改候选、取消、确认和确认后首字符。
- [ ] 覆盖 anchor、lens、Document-only、Split-right 和慢编译期间的 IME，不让候选窗跳到左上角。
- [ ] 补 single-flight queue 的端到端测试，覆盖 Document、Source、lens、paste 与 IME，并拒绝 stale result。

## P1: Lens 与 Invisible Parts

### Lens UI 与语言能力

- [ ] 继续用真实 reference、label、figure、Theorion 和 CeTZ 样例验收 lens viewport
      placement、视口夹取、焦点和浮动按钮。
- [ ] 完成 lens source caret/selection 与 rendered preview 的双向 provider mapping。
- [ ] 设计跨文件 definition/references/rename 的 lens UX；默认不允许不可审计的外部 edit。

### Invisible Parts

- [ ] 用真实 Electron 窗口验收长 Preamble、空 Preamble、反向/向上拖选、Split 双 Monaco、
      中文 IME、completion/rename、local undo/redo、成功 finish、失败回退与边界重分类。
- [ ] 为 Preamble 与 Lens 设计可撤销的 source/resource 联合 draft transaction；完成前图片和其它
      resource action 必须明确拒绝，不能写 canonical source、history 或遗留文件。

## P1: 文件、Draft 与 Workspace

- [ ] 构建并发布匹配的跨平台 Native runtime、SDK 与 Web assets，再为 Native DSH 启用按需工作区。
- [ ] Native bundle 更新等待配套跨平台运行时；本机 macOS arm64 已通过实际安装验收。
- [ ] 后续量化浏览器、编译器和临时编码缓冲的内存占用；
      真实嵌入式 Web/WASM 已通过五轮成对磁盘工作区检查：
      一侧额外含 1 GiB 稀疏文件和一万个 `.git` 条目，十次打开仅读取实际 include 与 SVG，共 1490 字节。
      每次销毁后 Worker 归零，宿主 GC 后堆约 24.13–24.28 MiB；
      该结果不替代 Browser Draft 资源持久化、DSH 传输或总进程内存验收。
      生产 Web 的四个本地 ZIP 工作区各含 2 MiB 资源，已通过十轮切换、40 次 Source 编辑、
      IndexedDB 保存、资源摘要与刷新恢复校验；资源外部存储约 9.88 MiB，Worker 数量保持为 3。
      宿主 GC 后堆从约 29.34 MiB 增至 39.99 MiB，刷新后约 29.43 MiB；
      后半程增长减缓；独立快照轮次的首末比较中，代码对象浅大小增长约 5.61 MB，
      普通对象与字符串浅大小净变化很小，说明该轮增长主要来自执行代码。
      已定位并修复常驻 Monaco context-view 服务保留首个卸载编辑器的问题；
      修复后的生产 Web 五轮堆快照不再包含该路径保留的旧 Source、Split 与预览容器。
      当前官网已更新为 `web-4aa838e20a70`；归档摘要、组合站点与 Pages 发布已核对。
      公开站点的保存、嵌入、Presenter、窄屏导入和复杂 Slides 检查通过；
      Agent 会话恢复、桌面／窄屏动画及冷字体超时后的撤销与继续输入已验证。
      undergradmath 匿名访问遇到 GitHub 限流，认证访问后的连续点击、拖选、输入与 Backspace 通过；
      一次 Slides 入口加载超过 12 秒，后续检查通过，不能据此声称冷启动网络延迟已解决。
      Web assets 0.4.9 与 DSH WASM 0.4.11 已发布，npm 与 GitHub Release 的摘要一致。
      DSH 已验证公开依赖安装、两种侧栏、刷新恢复、会话跟随、取消、保存与导出；
      README 使用不固定版本的安装和 `@latest` 更新命令。
      实际隔离配置验证了两条命令，但 pnpm 发布年龄限制暂选较早版本；指定 0.4.11 可立即更新。
      macOS arm64 的匹配 Native 候选已通过独立 SDK、真实 Codex、
      两种 DSH 侧栏及打包版单工具 MCP 连接验收。
      含最新选择反馈和提示布局修复的 macOS 0.4.0 已重新安装，应用正文包与两个运行时摘要一致；
      Native 跨平台正式包仍待最终统一 CI。
      五轮切换后关闭实际页面已验证专用 Worker 全部退出。
      文件选择器另有自动化 DevTools 引用；其它原生对象的长期增长仍需核对，不能据此判定无泄漏。
      嵌入文件树与 DSH 的超大单层目录策略按实际需求决定，不预设必须分页，不阻塞本次部署。
- [ ] 把 active Source、main file、open models、Tinymist pin 与 preview compile lifecycle 做成独立状态测试。
- [ ] 完成 workspace 内文件/resource 创建、移动、复制、重命名、删除后的 Monaco/LSP/sidecar 同步与可撤销 durability transaction。
      单文件 rename/move/delete 已接入共享 Undo，包含 Draft；目录 Undo、创建及导入的完整事务仍需补齐。
- [ ] 把 binary resource 生命周期纳入统一可撤销 durability transaction；Version History 仍只记录 canonical text，不复制资源 bytes。
- [ ] 处理 source rename cache invalidation 与 imported/include dependency 更新。
      真实 Web/WASM 已验证包含 main 与相对 include 的整个目录改名、移动后继续编辑依赖，
      实际编译从一页更新为两页，保存路径与正文一致；撤销编辑、移动和改名后恢复原路径与一页预览。
      共享 LSP 客户端已支持可取消的 `workspace/willRenameFiles`；真实 WASM 验证中文及特殊字符路径，
      返回编辑只改变 import 路径，其余源码逐字符保留。
      文件树已接入引用计划与统一快照事务；生产 Web 已验证单独改名 include 后自动更新主文件，
      一次 Undo／Redo 同时恢复路径与引用，实际编译保持成功。
      已验证把依赖移入另一目录时更新主文件中的相对 include，保存回执与新路径一致，
      移动的 Undo／Redo 均保持真实编译成功。
      等待期间的新正文、工作区切换与组合输入拒绝旧计划，不提交部分修改。
      尚未载入的引用文件已支持只按编译器返回路径登记并重新规划；
      状态回归验证按需读取、并发编辑、工作区切换和读取失败；
      真实 Electron 普通工作区与 Draft 已验证未打开的引用文件随主文件改名、跨目录移动及 Undo／Redo 保存。
      连续删除资源、新建目录和撤销已验证不丢失引用文件的磁盘基线；Draft 重启后路径与内容仍保留。
      Tinymist 已修复被移动源码自身的字面量相对 import/include；
      Native 定向查询覆盖两种语法，生产 Web 验证两层 include 移动后编译、保存及 Undo／Redo，
      既有 Native rename 回归通过。其它资源路径、计算得到的路径、跨子树目录引用和其它宿主仍需验证。
- [ ] 补 fonts、bib、data、images 与 package cache 的用户可见管理和错误体验。
- [ ] 重启验收 settings/recent/templates/drafts、sidebar、split ratio、active/main file 与 first render；
      不持久化 SVG 或 transient draft。

## P1: Web 与宿主验收

本节接收 [旧 Web 计划](../notes/archived/2026-09-08-web-plan-snapshot.md) 的剩余验收范围。
跨宿主编辑、语言工具、Agent 和发布分别复用本文对应任务；不维护第二份完成清单。
已有功能仍须完成剩余矩阵，本节未勾选不表示整个功能尚未实现。

文件事务修复 `59077a70` 的本地生产候选已完成核心回归：
真实 WASM 的恢复、Aurora Borealis 连续编辑和实际页面绘制共 12 项通过；
Electron 的 Document／Split 各 75 项交互通过，结果指纹一致。
单命令选区协作、无 main 保存恢复、按需读取取消和视图控制共 4 项通过；
字体导入、懒加载、失败重试、并发下载、变量轴及移动端面板与 Agent 设置共 8 项通过。
这些结果验证当前本地产物，不代替公开部署、真实模型、手机真机或其它操作系统的验收。

- [ ] 在真实 iOS Safari 与 Android 浏览器补验软键盘、中文 IME、旋转、选择手柄和下载。
      触屏视口模拟已覆盖抽屉、Agent 底部面板、连接与会话设置、短视口和关闭清理，不能替代真机键盘验收。
- [ ] 追查公开部署首次初始化偶发超过 30 秒、停留在 `first-render-pending` 的情况。
      `090099a71ba7` 公开验收出现一次，原用例复测通过；独立冷启动约 4.6 秒且无控制台错误。
      根因尚未确定，不能以复测通过代替修复；继续核对 Worker、字体加载和初始化阶段的耗时与恢复。
- [ ] 完成交互验收中的 Web/Electron Lens、selection、Undo/Redo、IME 与 stale preview 矩阵；
      保留 receipt-delay 和有界焦点、输入 trace，扩展跨结构导航与输入依赖的组合覆盖。
      不能只靠重跑通过判定修复；与前文 Document 可靠性任务共用证据。
- [ ] 为浏览器工作区恢复补写入故障、storage eviction 和重新初始化验收；
      保留当前 source 供 ZIP 恢复，不覆盖工作副本，覆盖资源、History 和模板流程。
- [ ] 完成自包含导出的关联资源与转换产物收集；用真实 HTML/Markdown/TeX 输出核对资源保真。
      其余导出、语言工具与恢复流程沿下文 Source、Split 与 Tinymist 工具任务验收。
- [ ] 为 Typst Bundle 建立 Web／Electron 共用的多文件 provider 契约：
      编译真实 bundle target，验证有界相对路径文件集，并分别交付 Web ZIP 与 native 目录。
      Tinymist 内存导出与 Typst Web 尚不支持该 target，完成前不显示伪 Bundle 入口。
- [ ] 验收浏览器 profiling 的真实 provider 与 UI 闭环；菜单入口存在不代表功能对齐。
- [ ] 对照 Electron 验收 Web 菜单与上下文操作：模板浏览、内置 Slides、插入模板、History、
      Presenter 和 Help；保持紧凑工具栏、caret、selection、键盘访问与焦点恢复。
- [ ] 收口可复现 WASM 构建、按需加载、缓存策略和体积审计；
      测量原始与压缩 chunk、真实浏览器冷暖启动和持续编辑，覆盖内置字体、中英文与数学、
      导入字体、缓存失效、离线复用和下载错误反馈。跨平台 CI 仍只在最终统一验收时运行。
- [ ] 完成对应 Native Rust/provider/UI 与 Electron 交互回归，核对运行、构建和部署说明；
      Desktop 全量类型检查已通过，nullable main、目录快照与宿主 mock 已对齐当前接口；
      涉及的 14 个测试文件、121 项回归通过，生产构建仍需与实际发布产物一同验收。
      第二宿主不能改变桌面行为，发布与跨平台状态沿现有 Native 任务跟踪。
- [ ] 完成物理页 URL 导航、远程 provider 扩展及 symlink、submodule、LFS 的加载策略；
      未支持或超过预算时明确返回错误，私有仓库路径纳入认证流程验收。
- [ ] 完成 GitLab 账户与认证同步，保留精确本地 Git 历史并在应用远端修改前供用户审阅；
      各 provider 独立验收，尚未支持的账户、pull、push 由 host capability 隐藏。
- [ ] 为 Electron 接入新仓库发布；
      用实际 GitHub 仓库验收已有 upstream 推送与审阅式拉取的系统凭据、取消和失败恢复，
      覆盖 commit/pull Visual Diff、段落历史、支持的系统 Git 版本、
      changed submodule 与多 merge base 提示；
      HTTP fixture 不代替线上验收。
- [ ] 完成离线缓存升级与未版本化静态资源的命名空间策略；
      验收跨部署更新和离线复用期间按需加载的工具与资源。

## P1: 增量性能

- [ ] 缩短大型文档首次 semantic index 构建的阻塞时间；队列合并不能替代 provider 本身的冷查询优化。
- [ ] 对照 Tinymist/typst.ts 实现 SVG page cache、worker render queue、generation guard、idle prefetch 与 cleanup。
- [ ] 验证 viewport rendering 不让 offscreen pages 空白，项目/模式切换不把 frame patch 到 detached root。
- [ ] 量化大文档瓶颈后再决定 artifact、IPC 与 page update 优化，不把所有延迟归因于 compile。
- [ ] 验证 packaged release sidecar、系统字体、package cache 与 dev release/debug profile 的性能差异。
- [ ] 对常驻 `pnpm dev` 的 idle 与持续输入分别记录 Electron main/renderer、Vite、LSP、sidecar 的 CPU、RSS
      与 event-loop delay；用相同 fixture 和采样窗口区分开发工具开销与 Tylina 自身泄漏，再决定优化位置。

## P1: Agent、Skills 与 MCP

统一命令、Skills 和三宿主接入的当前任务集中在本文开头，协议行为见 [MCP 契约](mcp-tools.md)。

- [ ] 在现有内置 catalog、共享 Typst core 和按需领域 references 上，
      论文、定理／证明、笔记、报告、作业、试卷和语义表格已有可物化的离线多文件
      scenario、真实 Typst 0.15 编译变体与 Gallery 预览；
      保持 Touying 当前 recipe 的 package-version fixture，
      并让每项覆盖真实 Agent、selection、空行、失败和撤销。
- [ ] 收口 user/workspace Skills 管理。
      标准 `SKILL.md` ZIP 已支持安装、启停、内容更新、版本化审阅与信任；
      Web 使用 IndexedDB，Electron 使用原子 registry 与独立 ZIP 对象，动态 `skill.list` 和资源读取
      只暴露当前 workspace 中已启用且受信的 Skill。
      继续完成目录／远端安装、宿主能力兼容提示、跨窗口更新、损坏恢复 UI，
      以及 packaged Electron 和真实 Web 的安装、更新、失败恢复验收。
- [ ] 为统一命令目录增加跨 include 的 compiled/exported outline 等只读能力。
- [ ] 为会话资料库补重命名、置顶和归档；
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
- [ ] 为 Import Content 增加真实 TeX parser/converter；
      未接入前 TeX 解释必须明确 unavailable，不能用正则或原文回贴冒充转换。
- [ ] DOCX/PPTX/XLSX 已把显式 relationship 图片、chart 根 part 与可达内部依赖、
      Office Math XML 片段和 inert embedded object 接入 Web/Electron/Agent 共用的受控
      source/resource transaction；图表以保留原 package 路径的标准 ZIP 发布；
      继续补可证明的公式／图表语义转换、
      真实 Office fixture 与跨客户端验收，
      不能把保留原始资源写成已完成可编辑转换。
- [ ] 用 packaged Electron 和真实中英日扫描文档验收 PDF OCR 的取消、缓存、低置信度、
      大页像素预算和多页内存；Web 的真实英文 raster-only 回归不能替代桌面与 CJK 验收。
      packaged macOS 的英文单页扫描、外部 MCP、固定离线 Node worker/WASM/model，
      以及独立 npm SDK tarball 的相同导入链路已经通过；Windows、Linux、CJK 与压力边界仍需验证。
- [ ] 用 CJK、math、table、code、image、font、package 与多页 fixture
      验收 PDF/PNG/SVG/HTML/Markdown/TeX/Text/Query/Eval 输出质量、错误提示和命名覆盖。
      Eval 已复用真实 compiled-document provider，并覆盖 JSON／YAML、warning、preview、download 与取消；
      仍需用真实 Web 和 packaged Electron 对照固定版本 `typst eval --in` 验收语义与大结果限额。
      同时用 PowerPoint 与 LibreOffice 验收 Visual/Editable PPTX 的 notes、字体替换、链接、
      editable text/math/image/shape、mixed page size、ordered SVG/PNG residual layer 与 Experimental 警告；
      focused Arial/CJK paragraph/table fixture 已通过真实 PowerPoint PDF 对照，
      仍需扩大到 Touying、复杂 CJK、复杂公式、代码、图片与字体替换；
      native paragraph reflow 已由真实 `ParElem` Tag、line measure、自动断词
      和显式 linebreak 回归约束，
      可证明的连续 fixed line 已合并为一个带 soft break 的禁止 wrap 文本框，
      不等宽缩进行保持独立的结构回归已覆盖；
      Web 已验证横向文档快捷下载 Editable PPTX、竖向文档隐藏入口、默认 Editable 模式，
      以及 CJK editable run 在 OOXML 中保留 compiler-selected typeface；
      真实 PowerPoint 已验收断行、fixed line、行距、justify 和 CJK 可见结果，
      code block、simple equation、hanging indent 与 RTL 已有真实 compiler regression；
      block raw 在一个可复制对象内保留高亮和空行，RTL 只在 isolated object 写入 base direction；
      Touying proof 的正文、样式与 simple inline math 已合成连续 fixed text box，
      并在真实 PowerPoint 验证视觉间距、soft break、上下标和无 repair 打开；
      图片验收另有无渐进空白页的单页 PNG/SVG showcase，上游 reveal fixture 仍独立保留；
      Touying 的 compiler page fill 已成为不可选中的 slide background，
      complex math group 的字形间空白已在真实 PowerPoint 中验证可首次点击选中整组；
      完整 Touying fixture 已在真实 PowerPoint 中无 repair 打开并导出 31 页 PDF，
      仍需人工验收整段改写、复杂 bidi，以及更广的 arrow/effect parity；
      并把同一 fixture 与上游 typ2pptx 输出做视觉和 object-count 对照；
      210 个 catalog-driven 内置模板已通过 release sidecar、PPTX 生成
      及 OOXML/relationship 完整性批量验收；
      浏览器 OOXML structure 回归不能替代真实客户端。
- [ ] 完成跨 Web／Electron／SDK 的 exact-version package inspection 与只读 source navigation；
      复用真实 package resolver，限制读取路径、文件数与字节数，不能用 repository HEAD、
      template-only command 或私有 cache 协议冒充所选版本；
      不允许 Document 或 lens 编辑 workspace 外文件。
      共享 `package.inspect`、Web Rust/WASM archive 校验、Electron/SDK Tinymist exact resolver、
      有界文本／清单和真实 SDK smoke 已完成；仍需 packaged Electron 与 Windows/Linux 验收。

## P2: Typst 写作结构

- [ ] 用真实 Native/Web 论文工作区验收 Citation Manager 的 Crossref/DataCite 在线错误、
      BibLaTeX 边界、
      跨文件去重、inactive bibliography 声明、一次 Undo、保存失败恢复和 diagnostics 导航。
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
