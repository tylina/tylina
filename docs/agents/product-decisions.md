# Tylina 产品方向决策清单

本文档收集值得考虑、但尚未成为 Tylina 承诺的产品方向。它用于做产品决策，不是 roadmap 或 todos；标记为“待决定”的功能不会自动进入实现队列。

## 如何使用

每项可以选择以下状态:

- 采纳: 方向确定，随后拆进 roadmap 与 todos；
- 实验: 只做有验收条件的短期 spike，不承诺进入产品；
- 后置: 有价值，但不进入当前里程碑；
- 不做: 与 Tylina 定位不符，除非出现新证据不再讨论；
- 待决定: 继续保留在本文档。

决策时优先判断:

1. 是否明显改善 Typst 写作，而不只是复制 IDE 功能；
2. 是否能保持 Typst source 与 resources 为 canonical state；
3. 是否可以按需出现，不破坏 Document 的安静界面；
4. 是否能复用 Tinymist、Typst 或成熟工具，而不是自造语义；
5. 生成的 source 是否清楚、可继续编辑、可撤销；
6. 性能、离线、许可证和跨平台成本是否可接受。

可以直接用 `D1 采纳、D2 实验、D10 后置` 这样的格式回复；确认后再更新对应状态和实施范围。

## 决策总览

| ID | 方向 | 初步建议 | 状态 |
| --- | --- | --- | --- |
| D1 | Symbol Palette | 采纳 | 已采纳基础版 |
| D2 | 手写符号识别 | 实验后决定 | 已进入离线实验 |
| D3 | 字体中心 | 采纳 | 待决定 |
| D4 | 文档导航与缩略图 | 分阶段采纳 | 待决定 |
| D5 | Labels、References 与 Citation | 分阶段采纳 | 已采纳浏览与插入基础版 |
| D6 | Document Summary 与资源检查 | 采纳 | 待决定 |
| D7 | Package 与本地资源管理 | 分阶段采纳 | 待决定 |
| D8 | 拼写、语法与查找替换 | 分阶段采纳 | 待决定 |
| D9 | 阅读与无障碍工具 | 后置 | 待决定 |
| D10 | Quiver 交换图编辑器 | 实验 | 已进入离线实验 |
| D11 | Matrix、Plot、CeTZ/Fletcher builders | 后置 | 待决定 |
| D12 | Slides 编辑视图 | 实验后采纳 | 待决定 |
| D13 | Presenter Mode | 后置于 Slides 基础 | 待决定 |
| D14 | HTML/PDFPC/PPTX 导出组合 | 分阶段采纳 | 待决定 |
| D15 | Profiling 与性能解释工具 | 采纳为高级工具 | 待决定 |
| D16 | 工作区终端 | 采纳为高级工具 | 已采纳基础版 |

## 写作与文档工具

### D1: Symbol Palette

来源: Tinymist Symbol View。

目标体验:

- 按名称、别名和分类搜索 Typst symbol；
- 显示 symbol 预览、Typst 名称和可用 shorthand；
- 点击后插入当前 Document caret、lens 或 Source caret；
- 最近使用和收藏置顶；
- 通过 command palette、菜单或临时 popover 打开，不新增常驻侧栏。

价值很明确，且 Tinymist 已有 symbol 数据和插入能力。Tylina 主要需要重新设计入口和 active editing surface 的插入事务。

已采纳基础 Symbol Palette。它是贴近当前 caret/selection、优先放在下方且空间不足时移到上方的小型非模态浮框，不用居中 modal 遮住文档。符号与 glyph 来自 Tinymist `/symbols`，插入模式由 `modeAt` 决定；Markup symbol 以 inline source whitespace 结束 code expression，已有同行 whitespace 时不重复添加，换行不视为分隔符。点击候选产生一个 exact range/replacement 的原子 source transaction，不进入普通键盘输入状态机。分类使用可见的纵向滚动列表，不依赖触控板横向手势。入口位于 Tools 菜单，当前支持搜索、分类以及 Document/Source 插入。

Palette 与其它非模态工具捕获带 source snapshot/file/selection 的 EditTarget，DOM blur 不能让插入位置退回文件开头。Lens target 优先修改 session-local source，Source target 修改当前 Monaco selection，Document target 才使用 provider-backed atomic source edit。Stale target 必须刷新或拒绝，不能回退到其它 surface 或猜 offset。每次插入后更新 resulting selection，支持连续插入。

待决定:

- 是否同时支持最近使用与收藏；
- 是否增加 command palette 入口。

### D2: 手写符号识别

来源: Tinymist Symbol View 已支持绘制笔画后搜索 symbol；Hilbert 也有实验性的 draw-a-symbol。

它适合用户不知道 `integral`、`arrow.r.long` 等名字时寻找符号。建议作为 Symbol Palette 的一个 tab，而不是独立大工具。

风险:

- 识别模型、数据和前端画板会增加包体与维护成本；
- 鼠标、触控板和触屏的笔画质量不同；
- 必须验证离线可用、响应速度和常见数学符号召回率；
- 识别结果只负责搜索，不直接改写 source。

当前作为 Symbol Palette 的 Draw tab 实验，复用 Tinymist 采用的 Detypify 本地 ONNX 模型。Canvas 在 pointer move 时直接消费 coalesced samples 并绘制，一笔结束后才提交识别，不能让 React state 或模型推理阻塞笔迹。候选只过滤同一份 Tinymist symbol 资源，点击候选后仍走正常的 mode-aware 插入事务。进入稳定产品前还需验证 packaged 离线资源、触控笔画和常用符号召回率。

### D3: 字体中心

来源: Tinymist Font View、Document Summary，以及 Typesetter 的本地 custom fonts。

建议包含:

- 列出 Tinymist/Typst 当前真正识别的 font family、style、weight、文件名和路径；
- 使用用户输入的中英文 sample 实时预览；
- 搜索、复制 Typst family name；
- 明确地生成 `#set text(font: ...)` patch，或插入当前 lens/Source；
- 显示当前文档实际使用的字体、glyph occurrences、fallback 与缺失字体；
- 导入 `.ttf` / `.otf` 到 Tylina 管理目录，重新加载 workspace font world；
- 区分系统字体、workspace 字体和 Tylina-managed 字体。

UI 应是按需打开的独立工具窗口或 modal，不做常驻 font inspector。生成 set rule 必须经过可预览、可撤销的 source transaction。

初步建议: 采纳。先做“查看、搜索、诊断、复制名称”，再决定是否加入字体安装与管理。

待决定:

- 只做 Font Browser，还是同时做 Font Manager；
- 字体导入默认属于当前 workspace，还是 Tylina 全局目录；
- 是否允许一键生成全局 `#set text`。

### D4: 文档导航与缩略图

来源: Tinymist exported Outline、LSP document symbols、Content View；Typesetter outline；Hilbert File Outline。

必须区分:

- exported outline: 与最终 PDF 中的目录一致；
- syntax outline: 当前 source 的语法结构；
- page/slide thumbnails: 最终渲染页面的视觉导航。

此前已决定 Workspace 侧栏只在 Workspaces 与 Files 之间轮换，因此这里不重新加入第三个常驻 sidebar mode。更合适的入口是 titlebar menu、command palette 或临时 navigator popover；Slides 模式可以使用可收起 filmstrip。

初步建议:

- exported outline 采纳；
- syntax outline 主要服务 Split；
- page thumbnails 对长文档可选，对 Slides 优先级更高。

待决定: 是否需要一个统一 Navigator，将 outline、page thumbnails、labels 和搜索结果做成 tabs。

### D5: Labels、References 与 Citation

来源: Tinymist Label View、LSP references；Hilbert reference/label manager 与 DOI/arXiv citation flow。

可以分三层:

1. `@` completion 与 label 浏览，这是基础写作能力；
2. undefined、duplicate、unused labels/references，以及双向跳转；
3. DOI/arXiv 查询、写入 `.bib`、生成 citation key 并插入引用。

前两层可以直接依赖 Tinymist/Typst 语义。第三层涉及网络、bibliography 文件选择、重复条目合并、citation key 策略和第三方 API，应作为独立工具。

已采纳的基础版由侧栏 Labels 与 Bib 工具承担：Bib 只读取当前成功编译文档中的 bibliography entries，支持按 compiled title/key 搜索、复制 key，并在当前 caret/selection 处通过 provider source plan 原子插入引用。BibLaTeX/YAML 内容不由 renderer 解析，合法 label literal 与显式 `cite(label(...))` 的选择也由 Typst provider 决定。

完整 Citation Manager 仍后置或实验；DOI/arXiv 网络查询、创建或写入 `.bib`、重复条目合并和 citation key 策略不属于基础版。

待决定:

- 是否把 Labels/References/Bib 放进统一 Navigator；
- Citation Manager 是否进入 MVP 后第一个科学写作工具批次；
- 默认写入已有 bibliography，还是允许创建 `refs.bib`。

### D6: Document Summary 与资源检查

来源: Tinymist Document Summary、Content View 和 Typesetter statistics。

建议包含:

- page、word、character 等基础统计；
- 当前编译使用的 fonts、resources 和 compile inputs；
- 图片、bib、data、字体的缺失与未使用提示；
- 当前 main、root、Typst version 和 package 概览；
- 点击资源后在 Files 或系统文件管理器定位。

它适合做按需打开的轻量 summary，不应成为常驻 status bar。

初步建议: 采纳，优先实现能帮助诊断“为什么这台机器渲染不同”的字体与资源信息。

待决定: 统计功能与诊断功能放在同一窗口，还是拆成 Summary 与 Resources。

### D7: Package 与本地资源管理

来源: Tinymist Package View、resource paste/drop 与 script hooks；Typesetter package manager、local package/template/font directories；Hilbert package manager。

候选范围:

- 浏览 `@preview` 与 `@local` package、版本、文档和 exports；
- 创建、打开和定位 local package；
- 查看、清理 package cache；
- 图片、数据、bib 和字体拖入 workspace 时复制资源并插入可审计 source；
- 允许用户选择资源目录规则，但不把任意脚本执行默认暴露给普通用户。

初步建议: 先采纳 package 浏览/文档和安全的 resource paste/drop；创建 local package 与 script hooks 后置。

待决定: Tylina 是只消费 Typst package cache，还是也承担安装、删除与 local package 开发。

### D8: 拼写、语法与查找替换

来源: Typesetter 的 spell checking、英文 grammar suggestions 和 find/replace；Monaco/Tinymist 的 Source 搜索能力。

需要分开设计:

- Source find/replace: 精确作用于 source；
- Document find: 在 rendered/source mapping 上展示结果；
- 拼写检查: 应理解自然语言范围，避免标记 code/math/labels；
- 语法建议: 需要语言检测、隐私说明和可撤销 patch。

初步建议: Source/workspace find/replace 采纳；Document find 采纳；拼写检查后置；语法建议先评估中文与离线能力。

待决定: 是否接受只支持部分语言的拼写/语法工具，以及是否允许联网服务。

### D9: 阅读与无障碍工具

来源: Typesetter magnifier、centered scrolling 与色觉模拟。

候选功能:

- 按住快捷键或鼠标临时放大 Document 局部；
- centered scrolling，使当前编辑位置保持在舒适高度；
- protanopia、deuteranopia、tritanopia 等色觉模拟；
- 高对比度和 reduced motion 偏好。

这些功能有真实价值，但不应先于 caret、navigation、zoom 和 scroll 稳定性。

初步建议: 后置。高对比度、reduced motion 属基础无障碍；magnifier、centered scrolling 和色觉模拟作为可选工具。

待决定: 哪些属于发布前 accessibility，哪些属于发布后的专业检查工具。

## 科学与图形输入

### D10: Quiver 交换图编辑器

来源: Hilbert 内嵌离线 Quiver，通过 bridge 导出可编辑的 Fletcher/Typst code。参考实现位于 `local/hilbert-editor/public/quiver` 与 `src/components/QuiverDiagram.tsx`。

适合的第一版:

1. 从 Insert 菜单或 command palette 打开独立 Quiver modal；
2. 用户绘制对象和箭头；
3. 导出 Fletcher source；
4. 在当前 selection/caret 处显示 source diff 与真实 Typst preview；
5. 确认后作为一个 canonical transaction 写入 source；第一版把 Fletcher import 放在生成块的局部 source scope 内，避免扫描或改写已有 import。

边界:

- 第一版只承诺“创建并插入”，不承诺任意 Fletcher source 都能重新导入 Quiver；
- 不把生成图存成不可编辑截图；
- 不让 iframe 或 Quiver state 成为 canonical document；
- import 与 source patch 必须清楚可见、可撤销；
- Quiver、KaTeX 与参考 bridge 的 MIT 许可证，以及 TeX-to-Typst 标签转换器的 Apache-2.0 许可证和 attribution，随离线资源分发；Fletcher 仍作为普通 Typst package source dependency 使用。

初步建议: 做一个 insert-only、fully offline 的实验；只有生成代码质量和使用频率通过验收后才决定产品化。

当前实验仅由 Insert 菜单进入，内置 Quiver runtime 不联网；bridge 只导出 versioned Fletcher payload。离线编辑界面以 KaTeX 显示标签，Fletcher 导出边界对 Quiver 的语义标签统一做 TeX-to-Typst 转换，不能对生成 source 做符号特判或正则改写。真实 Tinymist source plan 同时用于 diff、Typst preview 与最终提交，编译失败或 snapshot 变化时禁止确认。

待决定: 是否产品化，以及是否要求第二阶段 round-trip reopen。

已确定不依赖 Tylina-only metadata comment 识别生成块。插件可以只做 insertion；若支持 reopen/edit existing source，必须由 package-aware provider/codec 识别普通、可维护的 Fletcher source。

### D11: Matrix、Plot、CeTZ/Fletcher Builders

来源: Hilbert Matrix Studio、Plot Studio、CeTZ Canvas、Feynman builder，以及 MathLive/TyX 等局部输入工具。

这类工具不能作为一个整体承诺。建议按“生成的 source 是否稳定且可理解”逐个评估:

- Matrix builder: 范围小，生成原生 math/matrix source，最适合先做；
- Table builder: 用户价值高，但必须兼容 style、span 和任意 cell content；
- Plot builder: 依赖表达式、数据、坐标轴和 CeTZ/plot package 版本；
- CeTZ/Fletcher/Feynman: 交互复杂，source round-trip 成本高；
- Whiteboard/Excalidraw: 如果只输出图片，会削弱 Typst source 可编辑性。

初步建议: Matrix 可在 Quiver 之后单独评估；其它后置，不进入 Core MVP。

已确定“生成维护良好、脱离 Tylina 仍可编译和继续编辑的 Typst source”是所有 visual builder 的硬门槛。Round-trip existing-source editing 可以按工具后置，但不能用隐藏 metadata 或 Tylina document model 换取。

## Slides 与导出

### D12: Slides 编辑视图

来源: Tinymist preview 已有 `PreviewMode::Slide`；Content View 适合 slide thumbnails；Touying 是主要真实 fixture。

Slides 不应取代 Document/Split。建议把它定义为当前 workspace 的可选 presentation view:

- 单页居中显示，方向键/PageUp/PageDown 切换页面；
- 可收起的 thumbnail filmstrip；
- 当前页、总页数和编译状态只在交互时出现；
- 编辑仍回到 Document 或 Split，并保持当前 slide/source context；
- mode 由用户明确切换并按 workspace 记忆，不通过 source regex 自动判断 Touying；
- 普通 Typst presentation 与 Touying 都能使用，Touying subslide/pause/only 另行验证。

初步建议: 先复用 Tinymist slide preview 做纵向实验，再决定是否成为稳定产品视图。

待决定:

- Slides 是 titlebar 的第三种 view，还是 Document 内临时 presentation toggle；
- filmstrip 默认隐藏还是在 Slides 中默认显示；
- 是否只允许横向页面进入 Slides，还是任何 paged document 都可手动开启。

### D13: Presenter Mode

Presenter Mode 是 Slides 的放映层，不是编辑模式。候选能力:

- audience 全屏窗口与 presenter control window；
- 当前页、下一页、speaker notes、计时器和快捷导航；
- laser pointer、黑屏/白屏；
- PDFPC/Touying speaker notes；
- 多显示器选择和窗口恢复。

初步建议: 后置到 Slides view、page navigation、notes query 和多窗口生命周期稳定之后。

待决定: Tylina 是否只负责编辑和导出，还是也要成为完整演示播放器。

### D14: Slides 导出组合

这里不是一个“导出 PPTX”开关，而是四种质量目标不同的产品:

| 输出 | 主要路线 | 优点 | 限制 | 初步建议 |
| --- | --- | --- | --- | --- |
| PDF / PDFPC | Typst/Tinymist query/export | 最接近原始排版；PDFPC 可带 notes | PowerPoint 中不可编辑 | 采纳 |
| HTML Slides | `touying-exporter` 的 SVG + impress.js | 浏览器放映、GIF、speaker notes | 依赖导出运行时，交互兼容需验证 | 实验后采纳 |
| PPTX Visual | `touying-exporter` 的 PNG slides | 视觉稳定、PowerPoint 可打开、支持 notes | 每页是图片，正文不可编辑 | 优先采纳 |
| PPTX Editable | `typ2pptx` 的 SVG -> DrawingML/text | 文本、部分 shapes、tables、links 和 notes 可编辑 | 转换有误差，复杂 math/images 可能变 curves/raster | 实验性 |

`typ2pptx` 当前明确处于活跃开发并承认仍有转换错误。它依赖 typst.ts SVG 的 `foreignObject` 文本层，并使用字体、段落和数学分类启发式。这个方法可以作为隔离、可丢弃、带质量警告的导出器，但绝不能用于 Tylina 的 Document source mapping、caret 或 canonical model。

建议产品文案明确区分:

- `Export PPTX (Visual Fidelity)`；
- `Export PPTX (Editable, Experimental)`。

两者都必须在导出前显示能力说明，导出后不能回写 canonical source。Editable 路线需要真实 Touying/CJK/math/table/code/image fixture 的视觉 diff 与 PowerPoint/LibreOffice smoke。

初步建议:

1. 先完成 PDF/PDFPC；
2. 接入 Visual PPTX 作为稳定 fallback；
3. 评估 HTML Slides；
4. 把 Editable PPTX 作为独立实验，不阻塞 Slides mode。

待决定:

- 是否同时提供两种 PPTX；
- 是否接受 Python/额外 CLI runtime，还是要求后续重写为 Tylina sidecar 能直接分发的实现；
- Editable PPTX 达到什么 fixture 通过率后才移除 Experimental 标记。

参考:

- [typ2pptx](https://github.com/touying-typ/typ2pptx)
- [touying-exporter](https://github.com/touying-typ/touying-exporter)

## 高级诊断

### D15: Profiling 与性能解释工具

来源: Tinymist current-file flame graph、coverage 与 language-server profiling；Document Summary 的 compile inputs。

面向普通用户时，它应回答“为什么这个文档变慢”，而不是直接展示开发者 trace:

- compile 总耗时与最慢 source/package；
- fonts/resources/package 下载或解析耗时；
- page/render/DOM patch 分段耗时；
- 可导出的诊断报告。

完整 flame graph、language-server profile、package test coverage 和 power-saving/syntax-only mode 放在 Advanced/Developer Tools。

初步建议: 采纳基础性能解释；完整 profiling 后置为高级工具。

待决定: 是否在首次性能异常时主动提示，还是只允许用户手动打开。

### D16: 工作区终端

工作区终端是明确按需打开的高级工具，不是 Document editing、Typst 编译或插件执行模型的一部分。基础版采用底部面板：`Control+\`` 显示或隐藏，`Control+Shift+Q` 在默认高度与编辑区全高之间切换；应用菜单同时提供可发现入口。终端支持同一窗口内的多个真实 PTY，会话由右侧列表切换，隐藏面板不结束进程。

Electron main 持有 shell、PTY、进程生命周期与工作目录，preload 只暴露结构化的 create、attach、write、resize、close 事件；renderer 不获得 Node 或任意进程 API。新会话以当前磁盘 workspace root 为 cwd，untitled 或无效 root 回退到用户 home。切换 workspace、销毁窗口或退出应用时结束相应会话，避免把旧目录和权限语义带入新 workspace。

尚未提供用户 shell profile 时，Windows 新会话依次选择 PATH 中的 PowerShell 7、系统 Windows PowerShell、`ComSpec`/CMD；macOS/Linux 使用有效的 `$SHELL` login shell，否则回退系统 shell。未来的 Git Bash、WSL 或自定义参数通过显式 profile 扩展，不在 renderer 猜测。

终端进程与 Tylina 具有相同的系统权限，不承诺 sandbox。它可以由用户显式运行 Codex、Typst CLI 或其它命令，但不会自动读取、改写或提交 canonical source，也不能被 Typst package、Document interaction 或未来插件静默触发。

## 当前默认不纳入

以下能力在参考产品中真实存在，但目前与 Tylina 主线的收益/成本不匹配。它们不是永久否决；如果要重新讨论，应先把它们提升为新的决策项。

| 方向 | 当前判断 |
| --- | --- |
| Document 编译、package 或插件默认执行任意脚本 | 安全、依赖、sandbox 和可复现性成本很高；用户显式打开的工作区终端不改变这条边界 |
| Google Drive/WebDAV/cloud sync | 当前 local-first 文件生命周期尚未完整，先不引入远端冲突模型 |
| 只导出 PNG/SVG 的 whiteboard | 不能继续编辑为清楚的 Typst source，不作为核心 visual builder |
| 为每个 Typst package 定制基础编辑器 | 会破坏通用 provider/lens 路线，只接受后置、隔离的专业工具 |
| browser-only/WASM 产品线 | 桌面主线尚未完成，不同时维护第二套 provider 与文件模型 |
| AI 作为主要写作入口 | 不能替代可预测的 Document editing；以后只能作为解释或可审计 patch 工具 |

## 建议决策顺序

为了避免同时开启太多产品线，建议按以下顺序决定:

1. Symbol Palette、字体中心、exported outline、labels/references；
2. Slides view 与 Visual PPTX/PDFPC；
3. Document Summary、resource paste/drop 与 package tools；
4. 手写符号识别与 Quiver 实验；
5. Citation Manager、Editable PPTX；
6. 其它 visual builders、Presenter Mode 和阅读辅助工具。

用户确认某项后，应把范围与验收写入 roadmap/todos，并在本文档记录最终状态和一两句理由。不要直接把整项参考产品功能复制进实现计划。
