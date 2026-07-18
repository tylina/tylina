# Tylina 当前任务

这里只保留未完成且已经确认有产品价值的任务。完成后删除条目；历史由 git 和测试保存。行为契约分别见 `product-design.md`、`document-editing-model.md` 与 `architecture.md`。

## P0: Document 可靠性

### Target invariant

- [ ] 把 `text > visible/invisible/coarse > placeholder` 做成统一 target resolution pipeline，删除剩余 source-offset、空白和旧坐标 fallback。
- [ ] 为 Document-active 状态增加统一 invariant 断言: 每次 click、arrow、input、delete、compile result 后恰有一种 feedback。
- [ ] 覆盖 Document-only 与 Split-right 的同一状态矩阵，禁止 `mode === 'document'` 造成行为分叉。

### Navigation 与 selection

- [ ] 让 Up/Down 使用 rendered visual target，而不是 source line/column 近似；覆盖跨视觉行、分页和不同字号。
- [ ] 完整测试 nested/multi-content structure 的内外导航、return target 与方向边界，避免 structure/text 循环。
- [ ] 覆盖 `#box[Text]`、多参数 content blocks、table cells、figure caption+label、theorem title/body 的 Left/Right/Up/Down sequence。
- [ ] 完成 Shift+Arrow、Primary+Shift+Arrow、Shift-click、drag 与 selection ladder 的跨结构语义；结构作为原子范围进入扩选。
- [ ] 完成跨页拖选、拖动自动滚动和 provider 明确允许时的跨文件 selection。

### Delete、Enter 与 history

- [ ] 完整实现相邻 visible structure 的 Backspace/Delete: 第一次选中，第二次校验并删除；失败时在受影响行打开 Lens。
- [ ] 完成 text、text selection、structure selection、empty structure 与 invisible segment 的 Delete/Backspace 矩阵。
- [ ] 完成 empty heading/list/enum/term/style/raw 的退化、合并与连续删除，不留下坏 marker。
- [ ] 完成 Enter、Shift+Enter、Cmd+Enter 在 text caret、text selection、structure selection 与 lens 中的跨平台矩阵。
- [ ] 把 `MonacoUndoAdapter` 扩展到 create/rename/delete/binary resource element，并接入 revisioned durability queue。

### Placeholder 与空白

- [ ] 统一 preview-only anchor mapping，覆盖空文档、空行、行尾空格、heading/list/enum/term slot 与结构外边界。
- [ ] 验证连续 Enter 产生的多个空编辑位都可达、可删除、可恢复，并且 canonical source 不含 anchor。
- [ ] 完成 term description、empty style/raw run 和 composition+anchor 组合。
- [ ] Anchor compile 失败时明确报 target/anchor regression，不回退到 guessed caret。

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

- [ ] 实现 Save、Save As 与 `Cmd+S`，覆盖 Draft、单文件和 workspace source/resource。
- [ ] 实现多 Draft collection、重命名、删除确认、autosave、crash recovery 与保存后移出 Draft。
- [ ] 真实文件 autosave 处理写入失败、权限、外部修改冲突和不丢内存状态。
- [ ] 完成 recent file/workspace 重命名或移除 UX；移除不删除用户磁盘，删除 Draft 才删除 app data。
- [ ] 把 active Source、main file、open models、Tinymist pin 与 preview compile lifecycle 做成独立状态测试。
- [ ] 完成 workspace 内文件/resource 创建、移动、复制、重命名、删除后的 Monaco/LSP/sidecar 同步与可撤销 durability transaction。
- [ ] 把文件增删与 binary resource 生命周期纳入统一 durability transaction 后，让 Version History 可原子恢复不同 file/resource set。
- [ ] 处理 source rename cache invalidation 与 imported/include dependency 更新。
- [x] 单文件打开只加载入口文件；外部 workspace session 不保存正文或 resource bytes，编译从选定 root 按需读取未 materialize 依赖，目录文本分类使用有界 probe。
- [ ] 补 fonts、bib、data、images 与 package cache 的用户可见管理和错误体验。
- [ ] 重启验收 settings/recent/templates/drafts、sidebar、split ratio、active/main file 与 first render；不持久化 SVG 或 transient draft。

## P1: 增量性能

- [ ] 用小文档、论文、Touying、Lilaq 和 Fletcher 建立可重复 cold/warm benchmark，输出 compile/render/IPC/DOM/mapping 的 p50/p95。
- [ ] 把真实 Electron 输入、Backspace、paste、IME、lens、scroll 与 stale-result 统计纳入 benchmark。
- [ ] 对照 Tinymist/typst.ts 实现 SVG page cache、worker render queue、generation guard、idle prefetch 与 cleanup。
- [ ] 验证 viewport rendering 不让 offscreen pages 空白，项目/模式切换不把 frame patch 到 detached root。
- [ ] 量化大文档瓶颈后再决定 artifact、IPC 与 page update 优化，不把所有延迟归因于 compile。
- [ ] 验证 packaged release sidecar、系统字体、package cache 与 dev release/debug profile 的性能差异。

## P2: Source、Split 与 Tinymist 工具

- [ ] 验收并补齐 Source/Document active range、scroll、errors 与跨文件跳转的剩余路径。
- [ ] 稳定 inlay hints refresh/cache，提供用户开关；新结果前不闪烁，真实空结果能清空。
- [ ] 完善 Symbol Palette 的键盘导航、Lens 持续插入和 packaged 离线手写验收。
- [ ] 用 packaged Electron 验收离线 Quiver insert-only 实验的绘制、真实 Fletcher preview、Source/Document/Prefix 目标、一次 Undo、暗色模式与键盘焦点；通过使用频率和生成源码质量验收后再决定产品化或 round-trip reopen。
- [x] 参考 Tinymist 实现 mode-aware 图片 paste 与“插入 → 图像”的剪贴板/本地文件入口，默认写入 `assets/`，并覆盖真实 sidecar resource compile。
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

- [x] 提供随应用语言切换的内置 Typst 帮助工作区，并从 Help 菜单直接打开对应真实 `.typ` 文档。
- [ ] 用真实 macOS/Windows/Linux 窗口和单/双显示器验收 Presenter 的 audience 全屏、speaker controls、全部快捷键、PDFPC notes、关闭/崩溃清理与 packaged preload。
- [ ] 收敛原生 titlebar、Zen chrome、键盘可发现性、focus-visible 与 accessibility。
- [ ] 迁移 Templates、Export、workspace dialogs 等次级界面的遗留固定英文。
- [ ] 完成 Template Gallery offline/error/cancel/cache 体验和 Draft/Folder 初始化真实窗口矩阵。
- [ ] 设计设置 UI，覆盖 whitespace hints、inlay hints、autosave、fonts/packages、formatter/lint 与 preview preferences。
- [ ] 完成安装、更新、数据迁移、日志、崩溃恢复和 sidecar/LSP lifecycle。
- [ ] 建立 macOS/Windows/Linux 的 IME、font、path、dialog、shortcut 与 packaging 验收。

## 验证清理

- [ ] 清理仍在保护旧 scaffold、heuristic、Source-only、Outline 占位或错误 UI 的测试。

## 暂不进入任务队列

以下不是当前承诺，除非新的用户需求和真实设计证据使其进入 roadmap:

- cloud sync、实时协作、插件市场；
- browser-only/WASM 产品线；
- AI 作为核心编辑入口；
- 为每个 Typst package 建专用基础编辑器；
- 直接复制 Hilbert 的全部 visual builders 或 Tinymist 的 VS Code views。
