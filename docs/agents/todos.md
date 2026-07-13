# Tylina 当前任务

这里只保留未完成且已经确认有产品价值的任务。完成后删除条目；历史由 git 和测试保存。行为契约分别见 `product-design.md`、`document-editing-model.md` 与 `architecture.md`。

## P0: Document 可靠性

### Target invariant

- [ ] 把 `text > visible/invisible/coarse > placeholder` 做成统一 target resolution pipeline，删除剩余 source-offset、空白和旧坐标 fallback。
- [ ] 为 Document-active 状态增加统一 invariant 断言: 每次 click、arrow、input、delete、compile result 后恰有一种 feedback。
- [ ] 覆盖 Document-only 与 Split-right 的同一状态矩阵，禁止 `mode === 'document'` 造成行为分叉。
- [ ] 点击非空 Document 空白时，由 provider 返回最近合法 target；provider miss 不清空已有 feedback。
- [ ] Anchor active 时点击文本、结构、invisible affordance 与其它空白位置都能迁移到新 target。
- [ ] Workspace 外部 source/package source 不能进入可编辑 Document target；内部 imported/include 文件可以切换 active Source。

### Navigation 与 selection

- [ ] 让 Up/Down 使用 rendered visual target，而不是 source line/column 近似；覆盖跨视觉行、分页和不同字号。
- [ ] 完整测试 nested/multi-content structure 的内外导航、return target 与方向边界，避免 structure/text 循环。
- [ ] 持续维护 caret-position target matrix：visual 外边界 anchor、visual 内部/空行进入 selection、invisible/coarse 双边界 Lens、provider miss 最终 anchor；任何 provider 重构不得删去等价覆盖。
- [ ] 覆盖 `#box[Text]`、多参数 content blocks、table cells、figure caption+label、theorem title/body 的 Left/Right/Up/Down sequence。
- [ ] 第一行 Up、最后一行 Down、结构前后空行与连续 leading blank lines 始终保持合法反馈且不循环。
- [ ] 完成 Shift+Arrow、Primary+Shift+Arrow、Shift-click、drag 与 selection ladder 的跨结构语义；结构作为原子范围进入扩选。
- [ ] 为 selection ladder 增加可发现的鼠标/菜单入口，并保持扩大/缩小来自 provider chain。
- [ ] 完成跨页拖选、拖动自动滚动和 provider 明确允许时的跨文件 selection。
- [ ] Source/Document mirror selection 只使用被动 decoration，避免 Monaco 原生 selection 双显。

### Delete、Enter 与 history

- [ ] 完整实现相邻 visible structure 的 Backspace/Delete: 第一次选中，第二次删除；删除失败恢复原 target。
- [ ] 完成 text、text selection、structure selection、empty structure 与 invisible segment 的 Delete/Backspace 矩阵。
- [ ] 完成 empty heading/list/enum/term/style/raw 的退化、合并与连续删除，不留下坏 marker。
- [ ] 完成 Enter、Shift+Enter、Cmd+Enter 在 text caret、text selection、structure selection 与 lens 中的跨平台矩阵。
- [ ] 把 `MonacoUndoAdapter` 从已完成的 single/multi-file text atomic element 扩展到 create/rename/delete/binary resource element，并接入 revisioned durability queue；保持 external baseline cascade、diverged-resource conflict 和 no split/flush contract。

### Placeholder 与空白

- [ ] 统一 preview-only anchor mapping，覆盖空文档、空行、行尾空格、heading/list/enum/term slot 与结构外边界。
- [ ] 验证连续 Enter 产生的多个空编辑位都可达、可删除、可恢复，并且 canonical source 不含 anchor。
- [ ] 完成 term description、empty style/raw run 和 composition+anchor 组合。
- [ ] Anchor compile 失败时明确报 target/anchor regression，不回退到 guessed caret。

### IME 与慢编译

- [ ] 建立 macOS 中文 IME 真实窗口矩阵: preedit、空格/Enter 选词、Backspace 改候选、取消、确认和确认后首字符。
- [ ] 覆盖 anchor、lens、Document-only、Split-right 和慢编译期间的 IME，不让候选窗跳到左上角。
- [ ] 让普通输入与连续 Backspace/Delete 在 compile pending 时全部先更新状态，最终 latest source 完整。
- [ ] 补 single-flight queue 的端到端测试，覆盖 Document、Source、lens、paste 与 IME，并拒绝 stale result。
- [ ] 检查 input bridge 在 compile/remap/loading 中的 mount、focus 与 composition identity，禁止靠禁用输入解决竞争。

## P1: Lens 与 Invisible Parts

### Lens lifecycle

- [ ] 完整测试 collapsed trigger 是零长度插入、selection lens 才替换，任何 lens 都不吞相邻空行或恢复旧文本。
- [ ] 统一 Enter/check、Escape/x、outside pointer 和 boundary arrow 的 session command；owned blur 不 finish，只有 exact current draft 编译成功才确认，outside/boundary 在 pending 时等待、失败时取消。
- [ ] Lens 原子 finish transition 保存 outside pointer/arrow continuation；commit 后只在 exact 新 artifact 上解析目标，失败时保留 source selection，不复用旧 hit geometry。
- [ ] 空 lens Backspace 取消；非空 lens 正常删除；Monaco suggest 可见时 Enter 先接受 completion。
- [ ] Lens close/unmount 清理 suggest、hover、color picker 与 overflow widgets，不拦截后续 Document。
- [ ] Lens error 复用克制的文档错误位置，不在编辑器下方堆显眼面板。

### Lens UI 与语言能力

- [ ] 用真实 inline math、code、reference、label、figure、Theorion 和 CeTZ 样例验收 lens viewport placement、尺寸、焦点和浮动按钮。
- [ ] 完成 lens source caret/selection 与 rendered preview 的双向 provider mapping。
- [ ] 验证 completion resolve/additional edits、diagnostics、hover、signature、rename、formatting、code action 和 inlay 在 lens range 内不会改写外部 source。
- [ ] 设计跨文件 definition/references/rename 的 lens UX；默认不允许不可审计的外部 edit。
- [ ] Tinymist 未支持 range semantic tokens 前，不注册或伪造该 capability。

### Invisible Parts

- [x] Provider 在 exact workspace revision 上返回主文件 `[0, firstVisualOrCoarseTarget.start)` 的连续 Prefix range；leading comments、空白与 invisible semantic nodes 不分段，首个 visible/coarse 之后不再收集。
- [x] Prefix Area 直接 attach canonical Monaco model，以 tracked provider range 共享 Source history、LSP、diagnostics 与 line numbers；不建立局部 source/history。
- [x] 从首个 Document target 按 Left/Up 自然进入 Prefix；第一条 source 行 Up 与 `Cmd/Ctrl+P` 共享显式打开路径，真实 leading blank 直接归 Prefix，只有空 Prefix 才建临时行；Prefix 末端 Right/Down 返回正常 Document target resolution。
- [x] Prefix 内的 text caret 与 visible structure selection 保持 Document semantics；只有 invisible/coarse Lens entry，以及 structure selection 的 Enter source edit，由 Prefix Area 接管。
- [x] Prefix-owned caret 的 `#`/`$`/`@` Lens trigger 由同一 source-edit surface resolver 接管，初始字符/配对与 caret 作为同步 canonical edit 进入 Prefix，不吞输入。
- [x] 空文件保留 offset 0 Prefix；非空文件首行不能归入 Prefix 时建立带 editor-core ownership/history session 的临时 leading line，无输入退出即精确回收且不误删真实空行；高度自适应且没有独立滚动条。
- [ ] 用真实 Electron 窗口验收长 Prefix、空 Prefix、Split 双 Monaco、中文 IME、completion/rename、undo/redo 与成功 compile 后的边界重分类。
- [ ] 文件中段、页间与 suffix invisible source 继续统一 Lens lifecycle，不建立启发式 code area。
- [ ] Arrow/Backspace/Delete 从 visible target 遇到 invisible segment 时进入编辑面，不静默跳过或画假 caret。

## P1: 文件、Draft 与 Workspace

- [ ] 实现 Save、Save As 与 `Cmd+S`，覆盖 Draft、单文件和 workspace source/resource。
- [ ] 实现多 Draft collection、重命名、删除确认、autosave、crash recovery 与保存后移出 Draft。
- [ ] 真实文件 autosave 处理写入失败、权限、外部修改冲突和不丢内存状态。
- [ ] 完成 recent file/workspace 重命名或移除 UX；移除不删除用户磁盘，删除 Draft 才删除 app data。
- [ ] 验证新 workspace 可无 main；双击设置 main，重新打开恢复上次 main，切换 workspace 清空旧 Document/Source。
- [ ] 把 active Source、main file、open models、Tinymist pin 与 preview compile lifecycle 做成独立状态测试。
- [ ] 完成 workspace 内文件/resource 创建、移动、复制、重命名、删除后的 Monaco/LSP/sidecar 同步与可撤销 durability transaction；同 root 外部 refresh 已保留未变 model/history并只对变化 resource 建立 baseline barrier。
- [x] 目录 workspace 的 Files tree 监听磁盘新增、删除与资源变化；导出文件无需手动刷新即可出现，刷新不得覆盖本地未保存的 Typst source。
- [x] canonical text workspace 使用 app-data Version History；内容去重/合并、改名迁移、Draft 删除清理、diff 查看与同 file-set 原子恢复可用，恢复动作本身可一次 Undo。
- [ ] 把文件增删与 binary resource 生命周期纳入统一 durability transaction 后，让 Version History 可原子恢复不同 file/resource set。
- [ ] 处理 source rename cache invalidation 与 imported/include dependency 更新。
- [ ] 补 fonts、bib、data、images 与 package cache 的用户可见管理和错误体验。
- [ ] 重启验收 settings/recent/templates/drafts、sidebar、split ratio、active/main file 与 first render；不持久化 SVG 或 transient draft。

## P1: 增量性能

- [ ] 用小文档、论文、Touying、Lilaq 和 Fletcher 建立可重复 cold/warm benchmark，输出 compile/render/IPC/DOM/mapping 的 p50/p95。
- [ ] 把真实 Electron 输入、Backspace、paste、IME、lens、scroll 与 stale-result 统计纳入 benchmark。
- [ ] 对照 Tinymist/typst.ts 实现 SVG page cache、worker render queue、generation guard、idle prefetch 与 cleanup。
- [ ] 验证 viewport rendering 不让 offscreen pages 空白，项目/模式切换不把 frame patch 到 detached root。
- [ ] 保持默认清晰 SVG、`#fafafa` 页间隔、无横向滚动和 caret/selection 坐标一致。
- [ ] 量化大文档瓶颈后再决定 artifact、IPC 与 page update 优化，不把所有延迟归因于 compile。
- [ ] 验证 packaged release sidecar、系统字体、package cache 与 dev release/debug profile 的性能差异。

## P2: Source、Split 与 Tinymist 工具

- [ ] 完成 Source/Document 双向 scroll sync、active range sync、errors 与跨文件跳转。
- [ ] 验证真实项目 completion、hover、signature、definition/references、rename、format、code action、colors、folding 与 semantic tokens 质量。
- [ ] 稳定 inlay hints refresh/cache，提供用户开关；新结果前不闪烁，真实空结果能清空。
- [ ] 实现 find/replace 与 workspace full-text search 的产品入口。
- [ ] 在已有 Tinymist heading Outline、`#let` Symbols、`<label>` Labels 侧栏工具面板之外，实现并明确区分 exported document outline。
- [ ] 完善 Symbol Palette 的最近使用/收藏、键盘导航、Lens 持续插入和 packaged 离线手写验收；基础搜索、分类、Draw 候选及 Document/Source mode-aware 插入已完成。
- [ ] 为已有 Tinymist Fonts View 增加直接生成可审计 Typst source edit 的入口；搜索、字体预览、复制 family name 与 `#set text` 样式设置已由真实 `/fonts` 资源提供。
- [ ] 继续评估 References、Packages 与 Document Summary 的克制工具入口。
- [ ] 用 packaged Electron 验收离线 Quiver insert-only 实验的绘制、真实 Fletcher preview、Source/Document/Prefix 目标、一次 Undo、暗色模式与键盘焦点；通过使用频率和生成源码质量验收后再决定产品化或 round-trip reopen。
- [ ] 参考 Tinymist on-enter、lint、formatter 与 resource paste/drop，避免前端复制 Typst 语义。
- [ ] 用 CJK、math、table、code、image、font、package 与多页 fixture 验收已接入的 PDF/PNG/SVG/HTML/Markdown/TeX/Text/Query 输出质量、错误提示和命名覆盖。
- [ ] 评估 Tinymist Bundle 的安全目录写入；在内存导出不受支持前不提供假实现。
- [ ] 完成外部 package/source 的只读 navigation UX，不允许 Document 或 lens 编辑 workspace 外文件。

## P2: Typst 写作结构

- [ ] 完成 heading/list/enum/term 的自然输入、续写、退化、嵌套与 placeholder UX。
- [ ] 实现 strong/emph typing attributes、selection toggle、样式边界导航和删空退化。
- [ ] 实现 inline raw 与 fenced raw/code block surface，语言 tag 与正文分离。
- [ ] 验证 Codly/Zebraw 装饰下的 raw mapping；无法定位时进入 raw lens/Split。
- [ ] 验证 Mermaid/mmdr 的 rendered diagram -> raw source editing 路径。
- [ ] 完成 URL、reference、citation、attachable label、escape、linebreak 与 comment 的 source-context 行为。
- [ ] 完成 table/figure/theorem/container 的内部文本 direct edit、外层 selection、ladder、copy/delete 与 lens。

## P2: Package 与真实项目

- [ ] 为 native、CeTZ、Fletcher、Lilaq、Theorion/showybox、Touying 建立统一 Level 0-4 验收表，不按包写前端特判。
- [ ] 每个优先 package 至少覆盖 compile、hit/target、selection、text/lens edit、commit/cancel、undo、error 与多页/跨文件。
- [ ] 用 `local/github/compiled` 选择真实 fixture，并记录必要资源/字体/package；不复制整批语料。
- [ ] 以大型论文/模板验证 imports、show/set、outline、bibliography、pagebreak、figure/table/math 与 multi-file lifecycle。

## P3: 产品化

- [ ] 收敛原生 titlebar、Zen chrome、键盘可发现性、focus-visible 与 accessibility。
- [ ] 在已有共享文案目录、持久化 locale 状态和原生菜单中文/English 切换基础上，继续迁移 Templates、Export、workspace dialogs 等次级界面的遗留固定英文。
- [ ] 完成 Template Gallery offline/error/cancel/cache 体验和 Draft/Folder 初始化真实窗口矩阵。
- [ ] 设计设置 UI，覆盖 whitespace hints、inlay hints、autosave、fonts/packages、formatter/lint 与 preview preferences。
- [ ] 完成安装、更新、数据迁移、日志、崩溃恢复和 sidecar/LSP lifecycle。
- [ ] 建立 macOS/Windows/Linux 的 IME、font、path、dialog、shortcut 与 packaging 验收。

## 验证债务

- [ ] 为每个高风险状态转换保留纯 model regression，不靠静态字符串断言。
- [ ] Mapping/target/LSP/incremental render 使用真实 Tinymist/Typst 或 sidecar 测试。
- [ ] UX 改动使用真实 Electron/Playwright/CDP，覆盖中英文和真实 fixture。
- [ ] 清理仍在保护旧 scaffold、heuristic、Source-only、Outline 占位或错误 UI 的测试。
- [ ] 定期检查 source/test 文件是否接近 1000 行，并按 domain 提前拆分。

## 暂不进入任务队列

以下不是当前承诺，除非新的用户需求和真实设计证据使其进入 roadmap:

- cloud sync、实时协作、插件市场；
- browser-only/WASM 产品线；
- AI 作为核心编辑入口；
- 为每个 Typst package 建专用基础编辑器；
- 直接复制 Hilbert 的全部 visual builders 或 Tinymist 的 VS Code views。
