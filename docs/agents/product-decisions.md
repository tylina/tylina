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
| D3 | 字体中心 | 分阶段采纳 | 已采纳浏览基础版，管理待决定 |
| D4 | 文档导航与缩略图 | 分阶段采纳 | 已采纳 syntax Outline 与 source-linear Nodes，exported outline 待决定 |
| D5 | Labels、References 与 Citation | 分阶段采纳 | 已采纳 Citation Manager 基础版 |
| D6 | Document Summary 与资源检查 | 分阶段采纳 | 已采纳统计基础版，资源诊断待决定 |
| D7 | Package 与本地资源管理 | 分阶段采纳 | 待决定 |
| D8 | 拼写、语法与查找替换 | 分阶段采纳 | 已采纳 workspace 搜索基础版 |
| D9 | 阅读与无障碍工具 | 后置 | 待决定 |
| D10 | Quiver 交换图编辑器 | 实验 | 已进入离线实验 |
| D11 | 公式、表格与其它 visual builders | 分项决定 | 已采纳公式、表格与文档设置，其他待决定 |
| D12 | Slides 编辑视图 | Document 内编辑视图 | 已采纳基础版 |
| D13 | Presenter Mode | 独立于 Slides 编辑视图采纳 | 已采纳基础版 |
| D14 | HTML/PDFPC/PPTX 导出组合 | 分阶段采纳 | 待决定 |
| D15 | Profiling 与性能解释工具 | 分阶段采纳 | 已采纳 Tinymist trace，解释层待决定 |
| D16 | Web/WASM 与宿主集成 | 共用编辑器、按宿主提供能力 | 已采纳并上线，完整验收继续推进 |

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

已采纳基础 Symbol Palette。它是贴近当前 caret/selection、优先放在下方且空间不足时移到上方的小型非模态浮框，不用居中 modal 遮住文档。
符号与 glyph 来自 Tinymist `/symbols`，插入模式由 `modeAt` 决定；
Markup symbol 以 inline source whitespace 结束 code expression，已有同行 whitespace 时不重复添加，换行不视为分隔符。
点击候选产生一个 exact range/replacement 的原子 source transaction，不进入普通键盘输入状态机。分类使用可见的纵向滚动列表，不依赖触控板横向手势。
入口位于 Insert 菜单，当前支持搜索、分类以及 Document/Source 插入。

Palette 与其它非模态工具捕获带 source snapshot/file/selection 的 EditTarget，DOM blur 不能让插入位置退回文件开头。
Lens target 优先修改 session-local source，Source target 修改当前 Monaco selection，
Document target 才使用 provider-backed atomic source edit。Stale target 必须刷新或拒绝，不能回退到其它 surface 或猜 offset。
每次插入后更新 resulting selection，支持连续插入。

Runtime 子决策已经确定：接受可选 Python helpers，但只通过一个通用 runtime discovery surface。
它优先复用全局 `uv`；缺失时由 Tylina 后台限时安装私有副本，
不修改 shell profile 或 PATH，也不阻塞普通 Agent 与编辑能力。
SeaSlides helper 必须使用当前 Tylina workspace，不能新建第二个 project root。

仍待决定:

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

当前作为 Symbol Palette 的 Draw tab 实验，复用 Tinymist 采用的 Detypify 本地 ONNX 模型。
Canvas 在 pointer move 时直接消费 coalesced samples 并绘制，一笔结束后才提交识别，不能让 React state 或模型推理阻塞笔迹。
候选只过滤同一份 Tinymist symbol 资源，点击候选后仍走正常的 mode-aware 插入事务。进入稳定产品前还需验证 packaged 离线资源、触控笔画和常用符号召回率。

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

已采纳 Font Browser：从 Tinymist `/fonts` 读取真实字体，支持搜索、复制 family name 与样式文本。
用户输入的 sample 通过真实 Typst 编译预览；临时 sample 不进入 canonical source 或 history。
“插入前导源码区”通过 provider 确认的边界写入 `#set text`，可一次撤销。
Web 支持把 `.ttf`、`.otf`、`.ttc` 导入当前 workspace 的 `fonts/`；
写入前由真实编译器验证字体 bytes，文件随项目持久化与 ZIP 导出，可从 Files 定位或删除。
系统安装、全局字体库与 fallback/缺字诊断仍属于后续范围。

待决定:

- 是否增加跨 workspace 的全局字体库；
- 如何呈现真实编译产物的 fallback 与缺字诊断。

### D4: 文档导航与缩略图

来源: Tinymist exported Outline、LSP document symbols、Content View；Typesetter outline；Hilbert File Outline。

必须区分:

- exported outline: 与最终 PDF 中的目录一致；
- syntax outline: 当前 source 的语法结构；
- source-linear Nodes: 当前文件可导航、可重排的 syntax block projection；
- page/slide thumbnails: 最终渲染页面的视觉导航。

此前已决定 Workspace 侧栏只在 Workspaces 与 Files 之间轮换，因此这里不重新加入第三个常驻 sidebar mode。
Outline、Labels、Bib 与 Nodes 使用侧栏底部的按需覆盖层，不改变这个决定；
Slides 模式仍可以使用可收起 filmstrip。

已采纳 source-linear Nodes：provider 从当前文件的真实 Typst AST 返回 exact ranges、nesting 与 move scope，
并把 identity 绑定 file/revision；parser error 不阻止浏览。同 revision artifact 可按 native element span 细化语义类型。
Hover 和当前块边界只显示 provider 证明有真实几何的 target；Document selection 会反向同步 node 与 ancestors。
点击按 Document target 路由到 Document、Prefix、Lens 或 Split，不能按 node kind 猜 editing surface。
同一 syntax container 内的 sibling 可以拖拽或键盘重排，
并作为一次 provider-planned source undo action 提交。
真实 AST argument 采用窄投影：
同一 parenthesized `Args` 中连续 positional arguments 可以按逗号组内移动和复制，
同一调用尾部连续 bracketed content arguments 可以按零分隔符组内移动和复制。
Named、spread 与跨 delimiter group 的移动操作固定拒绝，调用的 argument children 初始收起。
Provider 返回 exact value range 的短 named 或 positional value 可以在节点行双击编辑，
并复用 Source Lens 的真实编译草稿、成功确认与失败回退；其它 argument 不显示编辑入口。
列表项可以通过独立的 provider hierarchy plan 缩进到前一个同级项下，或提升到外层列表；
层级变化包含完整子树，不能扩展成普通 content 或参数节点的任意换父级。
普通 movable block 可以通过 provider 的 `inside` move plan 追加到真实 AST Content container；
content argument 同时有 sibling 与 inside 能力时，行上下区域表示 sibling，中央表示 inside。
列表、祖先包含关系和其它参数结构仍拒绝，页面坐标也不参与 provider 判断。
节点可以通过 provider 按同 revision opaque identity 复制到下方，并选中新副本；
复制源码是独立 clipboard 操作。
节点行可以通过 provider plan 在下方新增真实空段落，再进入 Document Quick Insert。
它不等于 exported outline、page thumbnails 或页面空间的线性文档模型。

初步建议:

- exported outline 采纳；
- syntax outline 主要服务 Split；
- Nodes 继续作为 source order 的结构编辑面，并与 Document exact mapping 联动；
- page thumbnails 对长文档可选，对 Slides 优先级更高。

待决定:

- 是否需要一个统一 Navigator，将 outline、page thumbnails、labels 和搜索结果做成 tabs；
- provider 能否为多栏、浮动、重复渲染等非线性布局定义无歧义的 page-space block move；
  在此之前不直接拖动 Document 页面中的块。

### D5: Labels、References 与 Citation

来源: Tinymist Label View、LSP references；Hilbert reference/label manager 与 DOI/arXiv citation flow。

可以分三层:

1. `@` completion 与 label 浏览，这是基础写作能力；
2. undefined、duplicate、unused labels/references，以及双向跳转；
3. DOI/arXiv 查询、写入 `.bib`、生成 citation key 并插入引用。

前两层直接依赖 Tinymist/Typst 语义。第三层涉及网络、bibliography 文件选择、重复条目、
citation key 策略和第三方 API，因此作为独立 Citation Manager，而不是混入普通引用列表。

已采纳的基础版由侧栏 Bib（文献）工具承担；右上角在文献与 Labels（标签）之间切换，
记住所选视图，底部只保留文献这一入口。Web dock 保留 Outline、文献、Nodes 与 Git 四项文字按钮。
Bib 读取当前成功编译文档中的 bibliography entries，支持按 compiled title/key 搜索、复制 key，
并在当前 caret/selection 处通过 provider source plan 原子插入引用。合法 label literal 与显式
`cite(label(...))` 的选择由 Typst provider 决定。

已采纳的 Citation Manager 基础版支持 DOI、doi.org、arXiv ID 与 arxiv.org 地址。
DOI 元数据优先来自固定 Crossref REST origin，只在明确 404 时回退到固定 DataCite origin；
arXiv 通过其规范 DOI 从 DataCite 查询；
请求不携带 cookie、不跟随 redirect、限制解码后的响应 bytes，
记录链接只指向规范 DOI 或 arXiv 页面。

默认目标是按路径排序后的第一份已知 `.bib`，没有时使用 `references.bib`；用户可以改为其它
canonical workspace-relative `.bib` 路径。导入前通过真实 BibLaTeX sidecar 解析所有已知文献文件，
按规范 DOI、arXiv ID 和 citation key 去重；候选追加结果再次解析。
等待解析或真实 Typst 编译期间，
任一已检查文献正文、文献文件集合、workspace identity 或可编辑状态变化都会使事务失效。
最终只通过 canonical History owner 提交一次带 expected hash 的文件改动。

只有真实 Typst 编译确认目标文献已进入当前文档时，Manager 才提供立即插入。
编译成功但找不到目标 key 时，给出相对 main 的 `#bibliography(...)` 声明；
编译失败时只说明无法确认激活状态，不猜测或改写 main。
缺失引用检查运行完整 `validateWorkspace` 并保留 provider 的精确诊断与范围，
不按诊断文字筛选“看起来像引用”的错误。Renderer 不自行解析 BibLaTeX/YAML。
Manager 保持打开时若 workspace identity 改变，清空旧查询、回执与诊断；
旧 workspace 的异步结果不能在新 workspace 中显示或提供插入。

### D6: Document Summary 与资源检查

来源: Tinymist Document Summary、Content View 和 Typesetter statistics。

建议包含:

- page、word、character 等基础统计；
- 当前编译使用的 fonts、resources 和 compile inputs；
- 图片、bib、data、字体的缺失与未使用提示；
- 当前 main、root、Typst version 和 package 概览；
- 点击资源后在 Files 或系统文件管理器定位。

它适合做按需打开的轻量 summary，不应成为常驻 status bar。

当前 Document Statistics 已提供成功编译文档的页数、词数、字符/CJK 统计、源码行数和本次打开时长。Fonts、resources、compile inputs、缺失与未使用诊断仍未进入 summary。

待决定: 统计功能与诊断功能放在同一窗口，还是拆成 Summary 与 Resources。

### D7: Package 与本地资源管理

来源: Tinymist Package View、resource paste/drop 与 script hooks；
Typesetter package manager、local package/template/font directories；Hilbert package manager。

候选范围:

- 浏览 `@preview` 与 `@local` package、版本、文档和 exports；
- 创建、打开和定位 local package；
- 查看、清理 package cache；
- 图片、数据、bib 和字体拖入 workspace 时复制资源并插入可审计 source；
- 允许用户选择资源目录规则，但不把任意脚本执行默认暴露给普通用户。

初步建议: 先采纳 package 浏览/文档和安全的 resource paste/drop；创建 local package 与 script hooks 后置。

已采纳独立于 package manager 的 Package Preamble / 包前置配置工具：
它维护 Cheq、Codly、Zebraw、Theorion、CeTZ、Fletcher、Merman 与 Lovelace 的窄 catalog，
在 active `.typ` 文件的 semantic prefix 生成可预览、可编译和一次撤销的 import/setup source。
Theorion 环境工具维护上游 0.6.0 的 frame、proof/result 与 callout catalog，
并对用户当前选择的环境 binding 做真实 compile probe。
缺失时让用户选择 simple、fancy、rainbow 或 clouds，并把 bootstrap 与所选环境原子插入。
这一便利入口不浏览、安装、更新或删除 package，也不能变成按包解析用户文档的前端特判。

待决定: Tylina 是只消费 Typst package cache，还是也承担安装、删除与 local package 开发。

### D8: 拼写、语法与查找替换

来源: Typesetter 的 spell checking、英文 grammar suggestions 和 find/replace；Monaco/Tinymist 的 Source 搜索能力。

需要分开设计:

- Source find/replace: 精确作用于 source；
- Document find: 在 rendered/source mapping 上展示结果；
- 拼写检查: 应理解自然语言范围，避免标记 code/math/labels；
- 语法建议: 需要语言检测、隐私说明和可撤销 patch。

当前 Files 已区分文件名/路径与 canonical text 内容搜索。Source/workspace replace、Document find、拼写检查与语法建议仍需分别设计；语法建议先评估中文、隐私和离线能力。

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

来源: Hilbert 内嵌离线 Quiver，通过 bridge 导出可编辑的 Fletcher/Typst code。参考实现位于 `local/hilbert-editor/public/quiver` 与
`src/components/QuiverDiagram.tsx`。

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
- Quiver、KaTeX 与参考 bridge 的 MIT 许可证，以及 TeX-to-Typst 标签转换器的 Apache-2.0 许可证和 attribution，随离线资源分发；
  Fletcher 仍作为普通 Typst package source dependency 使用。

初步建议: 做一个 insert-only、fully offline 的实验；只有生成代码质量和使用频率通过验收后才决定产品化。

当前实验仅由 Insert 菜单进入，内置 Quiver runtime 不联网；bridge 只导出 versioned Fletcher payload。
离线编辑界面以 KaTeX 显示标签，Fletcher 导出边界对 Quiver 的语义标签统一做 TeX-to-Typst 转换，不能对生成 source 做符号特判或正则改写。
真实 Tinymist source plan 同时用于 diff、Typst preview 与最终提交，编译失败或 snapshot 变化时禁止确认。

待决定: 是否产品化，以及是否要求第二阶段 round-trip reopen。

已确定不依赖 Tylina-only metadata comment 识别生成块。插件可以只做 insertion；
若支持 reopen/edit existing source，必须由 package-aware provider/codec 识别普通、可维护的 Fletcher source。

### D11: 公式、表格与其它 Visual Builders

来源: MathLive/TyX、Typst table、Hilbert Matrix Studio、Plot Studio、CeTZ Canvas 与 Feynman builder。

这类工具不能作为一个整体承诺，按“生成的 source 是否稳定且可理解”逐个评估。

已采纳:

- Document 中输入 `$` 打开当前 caret 的 inline Source Lens，并自动配对为 `$|$`；
  用户直接输入 `alpha`、`frac(...)` 和 `#...` 等 Typst math source，
  Monaco 原生处理 Left/Right、selection、Backspace、IME、completion 与 local undo。
  预览来自真实 Typst compile，只有当前 Lens 显示编辑框，不为每个 atom 或 slot 叠加边框；
- MathLive 视觉公式工具只持有临时 LaTeX input，通过统一 MiTeX/Tylax provider policy、真实 Typst preview 与 canonical source transaction 插入；
  第一版是 insert-only，不把 MathLive state 写入文档；
- Table builder 同时覆盖新建和 provider 能稳定识别的已有原生 table，
  以及 compiled `FigureElem` 直接包裹同一个 `TableElem` 的 captioned table figure；
  `std.table` 沿用相同 native element 语义。
  自定义 wrapper 只有在 exact AST call 的真实 trace 只产生一个 compiled `TableElem`，
  且其 cells 唯一归属该调用的 source-backed arguments 时才进入 Table builder；
  外层 call 作为保留 wrapper 的编辑范围，直接包含它的 source-backed figure 仍可编辑 caption。
  callee 名称或 `-table` 后缀不提供语义证明，一次生成多个 table 的调用不进入该工具；
  输出普通可维护 Typst source，并提供常用表格与三线表等预设、
  所选 cell 相对行列操作和矩形 spreadsheet paste。
  既有 figure 更新只替换 provider 证明的 table/caption 子范围，
  并保留 placement、label 与其它 surrounding source；
  provider 能为每个 cell 与 caption 提供稳定 source range 时，
  任意自定义 table options 使用“当前源样式”模式，
  内容修改只替换 cell/caption body。
  compiled cells 若还能唯一映射到连续 AST cell arguments，
  行列、合并与拆分直接修改原结构，只在列数变化时更新 provider 确认的 `columns` expression；
  tuple `columns` 的原轨道身份只在当前 draft 中传递，
  多列增删或矩形 paste 后仍逐字保留既有轨道，新列使用 `auto`；
  该身份不进入 canonical source、系统 clipboard 或提交后的 source history。
  其余 table/figure source 逐字保留，不要求先转换预设。
  表头或 figure 包装等不能无损映射的能力单独禁用，标准预设转换仍是显式可选动作。
  动态或重复 cell、不稳定 caption 无法无损 round-trip 时保留 Lens/Split，
  不用隐藏 metadata 猜测。
- Mermaid builder 使用局部 `mmdr` import 生成普通 Typst source；
  OpenFlowKit adapter 为八种图族提供 parser、typed graph、serializer 与 ELK worker layout。
  交互 surface 采用 OpenFlowKit 的画布 shell：选择/平移、浮动工具栏、缩放、右键菜单、
  多选几何操作与族别属性面板；不引入其全局 store、AI、导出或应用级状态。
  画布几何是 session-only view state，只有 Mermaid 语义进入 canonical source。
  existing source 在第一次语义修改前逐字保持；partial import 必须明确转换，
  unsupported source 保持源码编辑，不能静默规范化。
  existing edit 只对 AST 确认的 `mermaid` block raw 开放，并只替换该 raw node。
  它不从 renderer、Typst 函数名或可见内容猜测目标，
  预览和落地复用统一 visual source transaction 与真实编译。
- Document Setup 以绝对页面方向、纸张、边距、分栏、页码、文字与段落参数为临时表单状态，由 provider 转成普通 `#set page/text/par` 源码并插入真实语义 prefix 末尾；
  预览、确认与撤销复用统一 source-tool transaction，不维护隐藏配置。重复配置通过 prefix 中较后的普通规则覆盖较早规则，已有手写规则仍可在 Prefix/Lens/Split 中继续编辑。

仍逐项评估:

- Matrix builder: 范围小，生成原生 math/matrix source，最适合先做；
- Plot builder: 依赖表达式、数据、坐标轴和 CeTZ/plot package 版本；
- CeTZ/Fletcher/Feynman: 交互复杂，source round-trip 成本高；
- Whiteboard/Excalidraw: 如果只输出图片，会削弱 Typst source 可编辑性。

当前不采纳依赖 vendored/patched Typst engine、私有公式 IR 或 Python desktop runtime 的结构槽位编辑器。
参考项目只能提供交互证据；不能复制 GPL 实现，也不能让 Tylina 为公式维护第二份 canonical state。
结构化原位编辑若重启评估，必须先有 Native 与 Web/WASM 共用的 upstream source-backed semantic contract。

初步建议: 公式与表格按已确认纵向切片推进；Matrix 可在这些工具之后单独评估，其它后置。

已确定“生成维护良好、脱离 Tylina 仍可编译和继续编辑的 Typst source”是所有 visual builder 的硬门槛。
Round-trip existing-source editing 可以按工具后置，但不能用隐藏 metadata 或 Tylina document model 换取。

## Slides 与导出

### D12: Slides 编辑视图

来源: Tinymist preview 的真实 physical pages、Touying/PDFPC metadata、Polylux PDFPC metadata，
以及 PowerPoint 的 filmstrip 与 speaker notes 工作区。

Slides 是 Document 内的显式 presentation toggle，不取代 Document/Split，也不建立第二份文档模型。
基础版已采纳:

- 主区单页居中显示，仍使用同一个 incremental SVG root、Document overlay、mapping、caret、selection
  与 Lens；
- 进入时既有 Outline 工具面切换为缩略图大纲，退出后恢复先前工具；
  Workspaces/Files 不增加第三种 Slides view；
  Outline 标题栏允许切换大纲/缩略图，Document 与 Slides 分别保存 nullable 显式偏好；
  缩略图从当前成功 render session 按 physical page 生成独立 PNG，按 viewport 邻域惰性请求；
  不复制完整 SVG、不裁切 long image，也不启动第二次编译；
- thumbnail、控制条、内部链接和 source-backed feedback 共享一份有界页导航状态；
- Touying subslide 与 Polylux overlay 以 physical page 呈现，但 logical slide、subslide 与 physical page
  是三层不同身份；Touying 以 `touying-new-slide` metadata 确定逻辑页边界，
  Polylux 按 PDFPC logical-slide metadata 分组；
- PDFPC `Overlay` 或 Touying subslide metadata 决定动画步骤；自然溢出页继承当前 overlay，
  PDFPC 缺失时安全降级而不阻断普通 physical-page 浏览；
- provider 只用编译 metadata、真实 Heading 元素与 source coverage
  判定 deck、页组、标题和 source owner；
  不扫描函数名、源码行、SVG 文本或 DOM；
- 新建、复制、删除与重排由 provider 生成 source plan，
  并在进入 canonical history 前用真实 Typst 编译候选；
  菜单与拖动只消费 provider 通过同一 planner 返回的 capability；
  缩略图源码跳转只消费 provider `entryCaret`，空 body anchor 仅存在于 preview；
- filmstrip 的新建按钮位于滚动内容末尾；
  所有新建与右键菜单跟随实际触发点并在 viewport 内夹紧；
- deck inspection 就绪后立即预取 custom constructors；新建菜单立即提供 adapter 固定入口；
  当前文档的候选来自隔离的 LSP function completion，
  先只保留 callee 名称以 `slide` 结尾的函数，再由 Typst AST 与私有 compile session
  证明其唯一新增一个 logical slide 后才加入菜单；
  新增页可以拥有多个 subslides 或自然溢出页，不能要求只增加一个 physical page；
- 缩略图支持 drag reorder 和右键上移、下移；移动完整逻辑页 owner 与其唯一 speaker note，
  provider 无法证明连续 owner 时禁用操作，一次成功移动对应一次可撤销 history edit；
- 复制幻灯片复制完整 logical owner 与全部 subslides；「新增动画步骤」是独立菜单项，
  仅在 AST 证明安全页体且候选编译后的目标 `subslideCount` 恰好增加一时提交；
- Touying 一级 compiled Heading 在 filmstrip 中形成节分隔；有 speaker note 的 physical page 显示 notes 标记；
- 缩略图使用 roving listbox focus，并支持方向键、`Option/Alt + ↑/↓`、`⌘/Ctrl + D`、Delete/Backspace、
  `Shift + F10` 与可恢复焦点、可键入定位的菜单；
- Touying 无 note 的当前页默认不显示空面板；
  底部控制条分别提供新建与常态显示/隐藏按钮；
  已有 note 可收起、调高、编辑或新增；
  只有 source owner 唯一时提供内联编辑，
  歧义结构保持只读并交给 Lens/Split；未保存 draft 在普通切页时保留；
- 普通 paged document 仍可浏览 physical pages；
  provider 未确认 deck adapter 时不显示源码结构动作。

后续继续完成复杂多 note/subslide 的精确 source owner，以及真实 macOS/Windows/Linux 窗口验收。
`xxx-slide` 后缀只定义菜单的产品发现范围；
不能用它或复制当前调用冒充 constructor 语义证明。

### D13: Presenter Mode

Presenter Mode 是当前 canonical workspace 的放映层，不是编辑模式，也不依赖是否采纳 Slides 编辑视图。基础版已采纳:

- audience 全屏窗口与 presenter control window；
- 当前页、下一页、speaker notes、计时器和快捷导航；
- PDFPC/Touying `<pdfpc-file>` speaker notes；
- 优先选择另一块显示器，单显示器时安全回退；
- 以启动时的 canonical source snapshot 生成不可变 physical-page deck。

基础版由“显示 → 演示者模式”或 `F5` 显式启动；audience 默认全屏，editor window 原地成为 speaker view。方向键、PageUp/PageDown、Space、Enter、Home/End、`G`、
`F` 和 `Esc` 共享一套有界导航模型。任何窗口关闭都结束同一个 session，不把放映状态写回 source 或 workspace history。

任何产生至少一个真实 physical page 的 paged document 都可进入 Presenter；
入口不检查横竖比，audience 与 speaker preview 按真实页面宽高比完整适配。

后续待决定: laser pointer、黑屏/白屏、显示器手动选择、窗口位置恢复，以及是否需要独立于 editor 的第三个 control window。

### D14: Slides 导出组合

这里不是一个“导出 PPTX”开关，而是四种质量目标不同的产品:

| 输出 | 主要路线 | 优点 | 限制 | 当前决定 |
| --- | --- | --- | --- | --- |
| PDF / PDFPC | Typst/Tinymist query/export | 最接近原始排版；PDFPC 可带 notes | PowerPoint 中不可编辑 | 采纳 |
| HTML Slides | `touying-exporter` 的 SVG + impress.js | 浏览器放映、GIF、speaker notes | 依赖导出运行时，交互兼容需验证 | 实验后采纳 |
| PPTX Visual | Tinymist PNG pages | 视觉稳定、支持 notes | 每页是图片，正文不可编辑 | 已采纳 |
| PPTX Editable | compiled frame model + typ2pptx portable core | 文本、simple math、图片、部分 shape 与 links 可编辑，保留 notes | residual layer 与字体替换仍可能产生误差 | Experimental |

`typ2pptx` 当前明确处于活跃开发并承认仍有转换错误。
它依赖 typst.ts SVG 的 `foreignObject` 文本层，并使用字体、段落和数学分类启发式。
这个方法只能作为研究参考，绝不能用于 Tylina 的 Document source mapping、caret 或 canonical model。

Tylina 同时提供 Visual 与 Editable。Editable 不采用 SVG 文本启发式；
它只把真实 compiled frame 中满足保守约束的普通 text run、AST/span 证明为 simple 的 inline math、
安全独立图片、source-backed 实色矩形、URL 和可解析到物理页的 internal link
转成 PowerPoint 对象。Complex math 由 compiler bounds 组成 grouped glyph curves；
portable core 只把可证明支持的 SVG geometry 与 paint 转成 DrawingML。
普通 text runs 只有在真实 `ParElem` Tag、同层 compiler line frame、连续 non-bidi flow 和 line measure
同时证明 ownership、line boundary 与 alignment 时才合并。
同页、同样式的普通自动换行段落，在没有 indent、显式 linebreak 或显式 inline layout，
且 line measure、顺序和 alignment 一致时合成一个 native PowerPoint reflow text box。
它使用原生 wrap、justify 和 compiler baseline 得出的稳定 line spacing；
justify 直接来自真实 `ParElem`，不能因 final frame 只保留末行就降为 left；
Editable 接受 PowerPoint 字体度量造成的重新断行，不承诺像素等价。
显式分行不参与 reflow；同段连续 line 只有在 compiler-owned line index、横向范围、alignment
和 baseline spacing 一致时，才合成一个禁止 wrap、用 native soft break 保留分行的固定文本框。
跨页、mixed style、RTL/bidi、复杂 inline content 与不兼容的 line 保留独立 compiler line
或 isolated object；
不生成逐词 fragment，也不按 SVG、baseline、间距或 table geometry 猜测段落。
相关文本回退时，真实 Frame 中未裁剪的 external/internal link overlay 仍保留。
其余内容按 compiled frame 顺序分成 residual SVG layer，每段内保留原 SVG paint order；
它们与可编辑对象交错排列，并为旧版 Office 生成独立 PNG fallback。
矩形必须未裁剪、无描边、轴对齐、完全不透明且位于页面内；
其它 shape 只能在 isolated export 中按 SVG geometry 转成 DrawingML，不能借此恢复文档语义。
导出前必须分别显示 text、shape、link 的 editable/fallback 数量和逐类警告；
输出不回写 canonical source。

格式侧栏只显示一个 `PPTX` 入口；首次选择默认 `Editable (Experimental)`，
参数面板仍可切换 `Visual Fidelity`，并保留当前模式的能力说明。
Web 在最近一次成功编译存在页面且每页都为横向时，额外显示直接 Editable PPTX 的快捷操作；
入口只能由 compiler page metadata 控制，不能扫描 source、SVG 或 DOM。

两者都必须在导出前显示能力说明，导出后不能回写 canonical source。
Editable 的普通 text、simple math、图片、实色矩形、外部／页内 link、ordered residual layer
和 compiler-owned paragraph line/alignment 已通过真实 Typst frame 与浏览器 Worker/OOXML structure 回归。
Editable run 保留 compiler-selected font family、bold 与 italic，并为 CJK 显式写入 East Asian typeface；
当前不嵌入字体。导出面板不提供绕过重新编译的字体替换，避免用不同度量破坏 compiler-owned geometry。
Focused Arial/CJK fixture 的 native paragraph、center/right、table、explicit spacing 与 fixed lines
已通过真实 PowerPoint PDF 对照；
native paragraph reflow、justify、自动断词和显式 linebreak 已通过真实 compiler model 与 OOXML 回归，
但真实 Touying、复杂 CJK/math/code/image 的广覆盖视觉 diff 及 LibreOffice smoke 尚未完成；
native paragraph 的人工改写验收、indent/RTL 与 arrow/effect parity 也仍是发布门槛。
这些跨客户端 fixture 达到稳定阈值前不得移除 Experimental 标记。

HTML Slides 继续独立评估，不阻塞 Slides mode 或两种 PPTX。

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

完整 flame graph、language-server profile、
package test coverage 和 power-saving/syntax-only mode 放在 Advanced/Developer Tools。

当前高级工具已直接运行 `tinymist.getDocumentTrace` 并在 Perfetto 中展示原始 trace。面向普通用户的性能解释、诊断报告和主动提示仍待决定；
不能用前端自造指标冒充 Tinymist profiling。

待决定: 是否在首次性能异常时主动提示，还是只允许用户手动打开。

## Web 与宿主集成

### D16: Web/WASM 产品线

已按用户要求采纳独立 Web 应用、可嵌入编辑器和 deepseek-harness 的 WASM/native 两种 bundle。
官网根目录作为介绍与下载入口，`/app/` 承载静态部署的编辑器。
Web 与 Electron 共用 canonical source、Document 编辑状态、工具和界面，
进程、文件系统、浏览器持久化与远程连接由明确的 host capability 提供。

默认 Web 编译和文档工具在浏览器中运行，Agent 通过用户配置的模型 API 请求推理，
不要求 Tylina 提供应用服务器或用户安装本地服务。
嵌入 dsh 时复用宿主会话、工作区与 Agent；native bundle 的编译进程归 Node 宿主管理。
共享工具面不能把宿主尚未实现的功能显示为可用操作。

当前行为见 [架构契约](architecture.md)，剩余验收见 [当前任务](todos.md)。
发布能力需核对对应版本的 release 与产物；
[旧 Web 计划](../notes/archived/2026-09-08-web-plan-snapshot.md) 只用于回顾历史。
GitLab 认证同步、完整交互与恢复矩阵、性能验收仍须逐项完成，不能因页面上线就宣称全部完成。

## 当前默认不纳入

以下能力在参考产品中真实存在，但目前与 Tylina 主线的收益/成本不匹配。它们不是永久否决；如果要重新讨论，应先把它们提升为新的决策项。

| 方向 | 当前判断 |
| --- | --- |
| Document 编译、package 或插件默认执行任意脚本 | 安全、依赖、sandbox 和可复现性成本很高；用户显式打开的工作区终端不改变这条边界 |
| Google Drive/WebDAV/cloud sync | 当前 local-first 文件生命周期尚未完整，先不引入远端冲突模型 |
| 只导出 PNG/SVG 的 whiteboard | 不能继续编辑为清楚的 Typst source，不作为核心 visual builder |
| 为每个 Typst package 定制基础编辑器 | 会破坏通用 provider/lens 路线，只接受后置、隔离的专业工具 |
| AI 作为主要写作入口 | 不能替代可预测的 Document editing；按需 ACP Agent 只作为可审计外部工具，不改变默认写作入口 |

## 建议决策顺序

为了避免同时开启太多产品线，建议按以下顺序决定:

1. Font Manager、exported outline、resource-aware Document Summary 与 Document find；
2. Slides view 与 Visual PPTX/PDFPC；
3. resource paste/drop 与 package tools；
4. Citation Manager、Quiver 产品化与 Editable PPTX；
5. 其它 visual builders、Presenter Mode 和阅读辅助工具。

用户确认某项后，应把范围与验收写入 roadmap/todos，并在本文档记录最终状态和一两句理由。不要直接把整项参考产品功能复制进实现计划。
