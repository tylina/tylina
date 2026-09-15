# Tylina Document 编辑模型

本文档定义 Document surface 的行为契约。它描述用户动作、状态和 provider 责任，不记录实现进度，也不把示例函数写成产品特例。

## 目标

Document 是默认写作面。只要用户仍在 Document 中编辑，每次点击、输入、删除、方向键或 selection 操作后，都必须看到一个可解释反馈，并且该反馈能回到真实 Typst source。

Typst source 仍是唯一 canonical state。
Document 接收的是文档意图，provider 与 editor state 再把意图翻译为 source patch、lens draft 或 preview-only anchor。
点击、Shift+Click 和最终拖选的 provider 定位，与方向键和文字输入使用同一命令队列。
定位 pending 时保留原生输入处理器；先同步发布 provider 返回的源码位置，再处理随后输入。
后一次点击不能取消已经接收文字所依赖的前一次定位，也不能把文字投到后来选区。
每次 pointerup 同步固定本次手势的起点，队列执行时不得读取后来手势的 live anchor。
仅合并中间没有输入或相对导航命令的连续点击，保留最后一次绝对定位。
同样限制仍在计算的旧点击：新点击已接收且没有输入依赖时，旧查询正常结束，
但其迟到结果不得改变选区、重新打开 Lens，或把新输入转交给旧 Lens。
已有输入依赖的定位必须正常发布；后续点击不能使它失效。
鼠标点击后的原生焦点行为不得把输入焦点从 Document bridge 移回不可编辑的容器。
双击与普通点击共用文件可交互策略，精确命中也只查询允许编辑的文件。

## Canonical 与 Draft

Document 编辑维护以下边界:

- committed source: 最近被 source repository 接受的 canonical source，不等待编译确认；
- transient draft: IME preedit、lens draft 或 placeholder compile source；
- successful preview: 最近一次成功编译且带 revision/generation 的 artifact；
- history: stable Monaco model/undo service 同步记录已接受的 source/resource action。

折叠 text caret 的普通 Document 输入一旦接受就同步写 canonical source/history，
编译失败不能回滚。
非折叠 text selection 的 printable input、IME commit 与 cut，
以及 provider 规划后的 Document paste，先在 exact candidate workspace 中校验。
成功时作为一次 history edit 提交；失败时保持原 source/selection 并把 exact range 交给 Lens。
等待校验时由 selection replacement session 同步持有候选文本、selection 与 IME 状态；
新的替换只更新同一候选，过期校验不能覆盖较新的输入或改投后来 caret。
若 provider 对当前 text caret 证明“首段普通文本会被 Typst 重新解释为邻接代码的一部分”，
target 可以声明一次 text-input planning capability。
首段输入仍同步进入 canonical source；
provider 再对 exact 已输入 candidate 返回非渲染边界计划，并作为同一 typing history 收口。
计划 pending 时的后续输入按 exact tracked range 重放到 provider-created slot，
不能等待、丢失、重排或因连续相同字符取消计划。
普通 text target 不声明该能力，也不发起额外 provider 请求。
Renderer 不能按句点、函数名、括号或输入字符自行判断这类边界。
普通 text caret 的段落 Enter 不先写入可能破坏所在 AST 的 `\n\n`。
它同步写入 Typst 原生且可编译的 `~`，作为 source-backed pending paragraph break；
该字符属于 canonical source，不是 DOM 投影、placeholder 或隐藏 marker。
Provider 捕获这个 exact range，并在同一 history group 中把它收口为普通 `\n\n`、
list/enum/term continuation，或 term label split。
pending 期间的后续输入按该 range 之后的真实 source 顺序 rebase；
provider 失败或最终 candidate 无法通过 workspace validation 时保留可编译的 pending source，
不能提交未经验证的换行结构。
Shift+Enter 写入一个 `\` 与随后换行组成的 Typst `Line Break`；
持久化偏好可以把 Enter 改为 `\n`。
Source、Lens、Preamble 与 provider-owned progressive input 保留各自的 Enter 语义。
caret 位于真实 Typst AST 确认的 `Parbreak` 内部或末端时，
Backspace 把该节点起点到 caret 的 exact text range 作为一次删除；
节点在 caret 后的剩余范围继续保留。
不从 source 字符形状猜测段落结构，普通单换行仍是单字符删除。
Document 删除、非折叠 text replacement 与 provider 规划后的 paste，
先对 exact candidate workspace 做一次不更新 preview 的 draft compile；
只有成功才接受为 canonical source/history，失败则保留原 source 并进入 Lens。
异步 provider 规划并会改写现有 Document 结构的命令同样先 materialize 完整 plan，
再校验 exact candidate workspace。
这包括 style/block/link command、paragraph/list continuation、open-ended expression exit、
Document reuse、function argument removal 与 Node move/insert/duplicate/hierarchy change。
Provider 对 progressive marker 或 text-boundary 的最终收口也必须校验完整 candidate workspace；
失败时保留已经同步写入且可编译的 escaped/pending source。
校验等待期间 source revision、exact range 或 editing owner 变化时丢弃结果，不能改投新 selection。
Source、Preamble 与 Lens 的自由源码编辑不套用 Document command gate。
删除 target 的有效性绑定 compile input key、source revision 与 exact selection；
相同 source revision 的成功 preview render 可以推进 render generation，不能因此丢弃 pending 删除。
Transient draft 可以实时编译和更新 preview，但不能自动进入 history。
Lens 与 Preamble 只有成功 finish 才写 source；IME 只有最终 commit 才写一次 source；
placeholder 永远不写 source。

文件监听确认 File、Workspace 或已持久化 Draft 被外部工具改写时，
最终磁盘 snapshot 立即成为 canonical source；
Document 可以把修改前 source 和 provider 对前后 revision 返回的真实 AST nodes
投影为一次可丢弃的 external-edit transition。
结构动画先按 source 顺序从后向前移除不再匹配的 nodes，
再从前向后加入新 nodes；
每一帧都使用真实 Typst workspace 编译，并在增量 SVG DOM 确认呈现后才推进。
当前 frame 的 focus boxes 属于已呈现反馈。
下一 frame 的真实 SVG 与 range mapping 尚未完成时继续保留当前 boxes；
新 boxes 可用后一次替换，query 失败也不能先清空再补回。
映射耗时超过 500ms 不代表没有修改位置；同一帧等待真实回执，受整个 transition 的存活期限约束。
不得用短时限返回空 boxes，再把该帧标为完成；超过整体期限或用户取消后仍忽略迟到回执。
「自适应打字」只在 provider 已确认的文本节点内部按 Unicode 字素生成 transient checkpoints；
controller 同时只允许一个 frame compile，
按真实 compile、SVG DOM acknowledgement 与 focus query 的总耗时放大下一批字素。
provider 识别到的修改量把总视觉预算映射到 3–6 秒，
超过阈值后保持 6 秒；
单帧真实编译与呈现较慢时允许超过预算，不能跳过有效页面确认。
失败 checkpoint 不进入 canonical 或 history，
而是成倍跳向后续 checkpoint；
不能细化为叶级正文的代码变更、超大变更和 frame-memory budget 超限时退回整节点。
期间锁定 Document、Source、Lens 与 Preamble 的编辑交互，
但 workspace terminal 保持可用；
Document scroll reveal 只在当前变化范围完全离开视口时做最小量跟随，
范围仍有部分可见时不能移动用户视口。
嵌套内容节点的动画高亮取实际改动源码行与 provider 节点范围的交集，
不能把连续多页所属的整个顶层段落当作修改位置。
若前后 provider 节点树结构一致，且叶级正文以外的源码全部相同，
逐字动画按源码顺序独立处理发生变化的正文节点，保留外层结构及各段未改的前后缀。
先前段落完成后才处理后续段落，并把源码范围映射到当前中间快照的偏移。
各段共用帧数、字素划分与完整快照预算；内存预算计入先增长、后缩短时更大的中间快照。
自适应跳帧不得跨过当前段落的终帧和下一段的首帧；整体取消与存活期限仍然有效。
节点树或外层结构变化、预算不足时仍按完整节点播放；不能按纯文字截断 Typst 表达式。
workspace root 或 main file 改变时建立新的 preview session；
新文档没有 source-backed feedback target 时从第一页顶部开始，
不能复用上一文档的 scroll、zoom、incremental root 或迟到 reveal。
query timeout、stale revision、后续磁盘刷新或中间编译失败都不能回滚 canonical snapshot；
无法继续展示时直接结束 transition，
最终 canonical source 继续走正常编译与错误反馈。
用户关闭外部编辑动画、系统请求减少动态效果、当前处于 Source-only，
或存在其它 transient owner 时，
外部刷新直接呈现最终 canonical snapshot。
窗口失焦或最小化不能暂停 watcher refresh 的接收、canonical replacement 或 transition 推进；
用户不需要先点击 Tylina 才能看到外部修改。
外部工具以 unlink/create 或 atomic replace 重写当前主文件时，
短暂 missing 状态不能成为新的 disk baseline；
watcher、当前 canonical source 与最后成功 preview 保持有效，
重建事件到达后再接受完整 snapshot 并开始 transition。
missing 在持久化状态机中立即生效，并暂停原路径 autosave；
约 500ms 的宽限只控制提示是否出现，不能延迟状态改变或依赖 timeout 判定删除。
若文件持续缺失，Document 仍可编辑，
普通输入继续同步进入 canonical source、Monaco history 与 Version History。
`Cmd/Ctrl+S` 使用 exact current workspace 和最后接受的 baseline，
只在目标仍不存在且父目录仍存在时独占创建主文件；
目标已经重现时不能覆盖，父目录不存在时不能递归重建。
重现 snapshot 与缺失期间的本地修改同时偏离旧 baseline 时进入 conflict；
没有本地修改时按普通 external refresh 接受并可播放 transition。
缺失期间的本地修改尚未 Restore 或 Save As 时，
workspace switch 和正常 application close 必须保留当前窗口。
应用重启后可以从 Version History 的最新完整 snapshot 恢复 canonical text，
并与仍存磁盘中的其它文件、目录和 resource 合并；
恢复不能假装主文件已在磁盘存在，也不能自动写回原路径。

Preview 编译调度是 single-flight 的“一个 active request + 一个 latest pending request”，不是基于时间的 debounce。
active compile 期间到达的每次普通输入与其它 source edit 都必须立即、按顺序进入 canonical source/history；只有待编译快照可以被更新为最新 revision。
Document Backspace/Delete intent 另行按输入顺序串行校验各自的 exact candidate，
不能跳过、重排或拿较新的 selection 替代旧 intent。
每个 intent 只能 settle 一次；重复 callback 无效，同步异常也必须异步交棒给下一个 intent，
不能在当前 command stack 内重入后续状态转换。
等待 compile/remap 时必须保留同一个平台输入会话；last-known caret placement 只用于承接输入，不能用于 hit test、target classification 或 edit range。

编译失败时保留最近成功 preview。旧 preview 不能对当前失败 source 执行 source mapping。
Lens 一旦取得输入所有权，尚未落地的 Document provider 结果失效；
它们不能再改动 Lens 背后的 selection，也不能在 Lens 关闭后重新定向到新 caret。
尚未执行的原生输入意图按原 FIFO 顺序转交该 Lens session，
包括文字、删除、方向键和本地撤销，不能与已进入 handoff 的较新按键交错。
Selection activation、挂载和测量期间的输入不能被丢弃，也不能提前改动 canonical source。
输入法组合在原桥接输入框中完成后再转移焦点；Lens commit 仍是一次 canonical history edit。

## Document Feedback Invariant

当 active editing surface 是 Document 时，状态必须解析到且只解析到以下一种反馈:

1. text caret；
2. visible structure selection；
3. invisible source lens，或文件开头的 Preamble Area；
4. provider-coarse selection/lens；
5. placeholder anchor。

不能出现全部为空的“失焦”状态。真正失去 Document feedback 只允许发生在用户明确聚焦 Monaco、workspace、modal 或其它控件时。

每种反馈都先拥有当前 `SourceSelection`；rendered geometry 是带 artifact identity 的 projection。
Source edit 或 selection move 已接受但新 compile/mapping pending 时，反馈进入 `pending-mapping` 子状态并继续接收输入，
允许暂时显示 last-known caret hint 或 selection boxes；
旧 geometry 只用于连续绘制，不能用于 hit test、navigation、placeholder 分类、toolbar/Lens anchor 或新的 edit target。
每次接受新的 source-backed caret identity 时，旧位置上的视觉 caret 立即恢复实色；
新 geometry 成功返回后再原子替换或移动。
同页位移可以按持久化的平滑光标偏好做短过渡，但过渡状态不改变 source selection 或 mapping identity；
系统请求减少动态效果时直接移动并保持实色。
映射已完成但没有 geometry 时才移除旧反馈。
映射所属反馈失效后，已开始的只读查询可以完成，但不能再续发定位或空选区的后续查询。
这里只停止旧反馈链路，不取消命令队列里已接收的输入，也不重置共享引擎。
不能因为 geometry pending 清空 source selection，也不能把旧 geometry 冒充新 revision 的 exact caret/selection。
Document 的 scroll reveal 绑定 source-backed feedback 身份，不绑定 geometry 数组或异步结果对象；
用户已经主动滚离时，同一 feedback 的迟到 remap 只更新 overlay，不改变 viewport。
双击手势若从已有 source-backed selection 内开始，
pointer sequence 可以捕获该 exact range 与当前 artifact 已映射的 selection boxes。
只有紧邻的第二次点击仍落在这些 boxes 内，且 workspace、source revision 与 render generation 未变时，
才恢复该 exact selection 并通过统一 activation 打开 Lens；
两次点击之间发生的普通 caret collapse 不能擦除这次手势意图。
拖动、Shift 手势、后续 pointer sequence 或 identity 变化立即取消捕获。
没有已有 selection 的普通文本双击仍只建立单词 selection。

Target resolution 的优先级是:

```text
exact rendered text span
  > visible structure / invisible source / provider coarse
  > preview-only placeholder anchor
```

这里的 exact rendered text span 必须解析到可编辑 text leaf。
Glyph 携带的非文本变换 provenance 只说明物理渲染来源，不能先于 tagged semantic owner
把正文点击改投到生成它的 show rule、wrapper 或 template。

Pointer target resolution 必须在同一个 current compiled snapshot 中原子返回 rendered owner 与最终
semantic target。Rendered owner 只保存 physical occurrence affinity；semantic target 是点击、双击、
hover、selection 与 Lens 分类的唯一依据。Renderer 不得把 hit range 再转换成自选 source offset，
也不得用空白坐标、SVG/DOM 顺序或可见文字发起第二次 target 猜测。

如果当前 frame 来自 inline-markup 或 placeholder 的 compile-only source projection，pointer query 必须使用
该 frame 对应的 projection；结果经同一个 projection boundary 反投影回 canonical source。
Frame 与 compile input 不一致时直接视为 stale，并保持当前 feedback，
不能把旧画面坐标查询到新 projection 上。
Preamble、Lens、IME、node drag 与 external-edit draft 没有 canonical inverse projection 时，
由各自编辑面持有 pointer；完成或取消 draft 前不产生新的 Document target。

Placeholder 是最后分支，不是先插入字符再看能不能用。如果 placeholder compile 失败，说明前面的 target 分类或 anchor 方案有误，不能静默猜一个坐标。

只有 exact 当前 snapshot 的 provider/mapping 已证明 selection 无 glyph 时才能创建 placeholder。
Compile/mapping 尚 pending 不是 placeholder 证据。
Provider miss、stale result 或 interaction scope 拒绝都保持当前完整 feedback 与 target metadata；
只有显式 focus/modality transition 可以清除它们。
完全空 source 是唯一允许 renderer 直接建立 offset 0 placeholder 的特殊情况。

## Provider 责任

Document target 必须由 Typst/Tinymist-aware provider 返回。Provider 至少需要理解:

- file path 与 source range；
- Typst syntax/semantic node；
- 当前成功 frame 与 rendered geometry；
- text leaf、visible structure、invisible source 与 coarse range；
- source order、page index 与 target nesting；
- UTF-16 editor offset 与 UTF-8 byte offset。

前端不能用 regex、bracket matching、函数名、参数名、行首 marker、SVG text、DOM order 或 visible text 判断结构。示例中的 `figure`、`caption`、`rect`、
`theorem` 只用于测试通用语义，不允许出现在产品分支判断里。

## Nodes source-order projection

侧栏 Nodes 是 provider 从当前 active source 的真实 Typst syntax tree 生成的辅助编辑投影，
不是新的 document AST、canonical block model 或 rendered document order。
每个节点持有 exact file/range、source revision、opaque identity、kind、parent、move scope，
以及可丢弃的 source preview；renderer 只能展示这些字段，不能从 preview、缩进、括号、行首或 DOM 补推结构。

节点基础投影只需要 parser，不依赖成功编译。语法暂时无效时，provider 仍返回可证明的正常节点与 error node。
若同一 source revision 有成功 artifact，provider 可以用 native element span 把对应 AST 节点细化为 Figure、Table 等语义类型；
不能按函数名、别名或参数形状分类。语义 span 不能覆盖 parser range，也不能让失败 source 复用旧 artifact。

Hover 与当前选中节点的 boxes 都是瞬时 forward-mapping overlay，并先经过真实 Document target 分类。
Invisible source 不得把变量影响、style provenance 或其它输出框显示为自身块边界；visible/coarse target 才能显示 provider boxes。
Renderer 在一个 animation frame 内只提交最后一个 hover range；provider 队列只保留一个 active 和最后一个 pending。
同 artifact、source revision、render generation 和 exact range 的成功或空 boxes 可以缓存；任一 identity 变化即全部失效。
离开侧栏恢复当前节点时优先使用该缓存，迟到的旧 hover 不能覆盖当前 boxes。
点击节点仍以 exact source range 建立 selection，并经过与其它 Document target 相同的 navigation policy：
direct target 留在 Document；leading invisible 由 Preamble Area 接管；
有真实输出几何的 coarse target 进入 Lens；
其它 invisible、无可靠几何或跨文件目标进入 Split Source。
若用户显式选择 visible outer node，Document 保留 node exact selection，不能用 offset 处更深的 child target 覆盖；
这不改变 invisible/coarse target 的 Preamble、Lens 或 Split policy。

Document selection 反向同步 Nodes 时，只比较同 file/revision 的 provider ranges 与 hierarchy。
Exact range 优先；否则选择包含当前 range 的最深节点。侧栏自动展开其 ancestors，并提供可点击的层级路径，
允许返回任意外层 provider node；renderer 不能用 DOM nesting 或可见文字建立这条路径。
节点每次被显式选择时都建立新的 Document focus/reveal request；同一 exact range 的重复选择也能重新回到视野。
Reveal 使用 nearest 对齐，目标已经可见时不改变滚动位置。
Provider action 提交后的 selection range 属于新 source revision；Nodes 重新加载后必须用 range 重新匹配节点，
不能依赖 action 前的 opaque identity，并自动展开 ancestors、nearest reveal 新节点。

Nodes 的顺序严格表示同一个 syntax container 内的 source order。
同一 source range 可能在目录、引用或包布局中产生多个 rendered occurrence，
页面也可能多栏、浮动或非线性；
这些输出不能改变节点顺序，也不能成为 page-space drag 的插入依据。
同级拖动或 Alt/Option+上、下只向 provider 提交 opaque source/target identity
和 before/after intent。
Identity 与 move scope 必须绑定 exact file 和 source revision，
跨文件或过期 identity 在 provider 层即返回 no-op。
真实 Typst AST argument 可以进入 Nodes，但不形成通用参数编辑模型。
同一个 parenthesized `Args` 中连续 positional arguments 共用一个逗号分隔的 sibling scope；
同一个调用尾部连续 bracketed content arguments 共用另一个零分隔符 scope。
Named 与 spread arguments 固定；parenthesized content 与 trailing content 分属不同 delimiter group，
不能彼此移动。Provider 从 `ast::Arg` 与 delimiter token 验证这些组，
renderer 不能按逗号、括号、函数名或 source preview 重建 scope。
可移动 argument 支持同 scope 的 before/after、键盘移动与 duplicate-below；
调用节点初始保持收起，用户展开后才显示这些投影。
Provider 可以在同一个 argument node 上返回 typed kind、可选 name、exact argument range、
exact value range 与有界预览。短 named 或 positional value 可以在 Nodes 中双击原地编辑；
content、spread、截断、多行或较长 value 继续保持普通节点。
Renderer 必须同时验证 node revision、repository snapshot、argument source slice 与 value source slice，
再建立 owner 为 argument range 的 inline Source Lens draft，不能从节点标题或 preview 解析结构。
输入变化只更新真实编译的 transient preview；Enter 或失焦按 Source Lens 生命周期确认，
Escape 取消，编译失败时恢复打开前的 canonical source。
Provider 必须重新在捕获的 exact source snapshot 中验证两者是可移动 sibling，
并生成一个 source edit plan；renderer 在 canonical revision、IME、Lens 与 placeholder gate 通过后，
把该 plan 作为一次 undoable source action 应用。
未经 provider 证明的跨 container、过期、无法重新解析或 transient editing 中的 move
必须无副作用拒绝，不能降级成 renderer splice。
列表项的层级变化是独立的 provider intent，Alt/Option+右缩进，Alt/Option+左提升。
Provider 以同 revision opaque identity 重新验证当前节点、前一个同级列表项或外层列表项，
并把整个列表子树作为一次 source plan 改变层级。
首个同级列表项不能缩进，根级列表项不能提升；普通 content、figure 或参数节点
不能把这条能力当作任意跨 container 移动。
普通 movable block 可以向 provider 提交 `inside` intent，拖进真实 AST Content container 的末尾。
Provider 必须重新验证 source node、Content inner range、两者不重叠和可保留的 sibling separator，
再返回一次 move plan。ListBody 中的节点、列表项和包含 target 的 ancestor 必须拒绝；
renderer 不能把任意嵌套节点或函数参数冒充 content drop target。
若一个 bracketed content argument 同时允许 sibling reorder 与 Content `inside`，
renderer 把节点行顶部和底部映射为 before/after，中部才映射为 inside。
Sibling-only target 使用上下半区；inside-only target 使用整行。
拖动进入新的有效 sibling 候选时，renderer 只保留一个 active provider plan
与最后一个 pending 候选；
中间 drag-over intent 必须合并，不能并发轰炸 sidecar。
plan 先 materialize 为完整 candidate workspace；validation 成功后才允许进入 preview-only source snapshot。
preview 再用真实 Typst 编译更新 Document；canonical source、Monaco 和 history 在 drop 前不变。
指针进入节点树上下边缘区时，renderer 在 animation frame 中连续调整该树的 scroll position；
不能等待 hover timer，也不能因此新增 provider 请求。
指针回到中间、离开树、drop、drag end、unmount 或 source node identity 更新时停止该循环。
拖动节点的边界在 draft compile pending 时保留最近一次已证明的 boxes；新 draft artifact 成功后，
再按 draft 中 plan 返回的新 exact range 重新分类 target 并映射 boxes，
不能在拖动开始时直接清空边界。
drag cancel 重新请求 canonical compile，并保留最后一次成功渲染直到结果到达；
drop 复用同 candidate 已校验的 plan，
不能为同一意图重新规划或从 draft renderer 反推 source edit。
节点下方新增同样请求 provider `insertParagraphBelow` plan，先提交一个真实空段落；
Document 为新 caret 使用 preview-only placeholder，
等新 revision 的 rendered mapping 到达后再打开 Quick Insert。
caret 必须位于上下两个真实 Paragraph Break 之间；后续文字输入仍是独立段落。
“复制到下方”向 provider 提交同 revision 的 opaque node identity。
Provider 必须在原 syntax container 中重新确认节点与 sibling separator，
返回选中新副本的一次 source plan；insert、duplicate 与 hierarchy plan 都必须先通过完整
candidate workspace validation，renderer 不能复制 preview 或自行拼接源码。
节点右键菜单与行末“更多”入口共享同一操作模型。
键盘打开菜单时聚焦首个可用操作；Escape 关闭后恢复原节点焦点。
“复制节点源码”只读取同 file/revision 下 exact range 对应的 canonical source slice；
source preview 只用于显示，不能进入 clipboard。
移动、复制到下方和新增仍走 provider plan，
选择节点或父节点仍走统一 Document navigation policy。节点只能从显式 drag grip 开始 pointer drag。
显式「通过 Lens 打开」仍先请求同 revision 的 Document target。
Text、visible 或 coarse target 只有取得真实
rendered boxes 后才能把 node exact range 交给 Lens；invisible、无几何、跨文件或过期结果拒绝，
不能把 style provenance、旧 selection boxes 或 renderer 坐标降级成 anchor。

## Target 类型

### Text caret

Provider 能证明当前位置属于可直接编辑文本，并返回 exact rendered position。
Caret 位置与高度来自真实 glyph/text geometry。`Markup` 直属的 `Escape` syntax node
把 token 起点和内部 offset 投影到可见 glyph 起点，把 node 终点投影到 glyph 终点；
不能按 source token 长度插值，也不能让最近 span fallback 把终点放回 glyph 前方。

Styled container 内的普通文本仍是 text caret，
例如 table cell、figure caption、theorem body 或 showybox body。
容器存在不等于整块只能 selection。
拖选或 Shift-click 的端点落在有 exact rendered caret 的正文时，必须保留用户选择的字符边界，
即使 selection 从容器外跨入正文；只有没有真实 text caret 的可见结构才作为原子范围吸收。

### Visible structure

非文本但可见的原子或块对象显示 provider-backed selection，例如 display math、shape、image、figure 非文本主体、
CeTZ/Fletcher 输出或没有 exact text target 的包输出。

包、show rule 或用户函数生成的视觉内容通过当前编译产物中的真实 Frame Tag、Content trace
与 source span 建立映射。
没有 Tag 的真实 Frame image 使用 item span 与已加载的 image identity 对接同一次 Content trace；
不能读取 SVG、DOM 或可见文字补造 identity。
Markup 与 `#{...}` code mode 中 AST-confirmed FuncCall 都可以成为回映调用。
直接属于 workspace source 的 exact span 优先；
视觉 span 属于 package 或其它生成层时，provider 在全部 workspace source 中
按 Content identity 包含距离选择唯一最小调用，并回映该完整调用。
模板包装层必须让位于更近的调用；
零个候选或多个同距候选都保守 miss，
不能由 Main 身份、函数名、可见文字、SVG 或 DOM 消歧。

生成结构的 selection boxes 来自同一编译 Frame 中经过 transform 与 clip 的 text、shape 和 image geometry，
可以覆盖图形和跨页块。选择嵌套生成结构时，只包含该 source range 自身的视觉内容；不能因为外层 shape 的 span
与选区相交就把外层容器一起高亮。生成结构内部仍有 exact workspace text span 时，text caret 继续优先。
Target kind 由视觉几何所有权决定，不能由 Raw、FuncCall 等 syntax kind 固定决定。
若 show rule 把完整 fenced Raw 变换为图表或图片，且 Frame Tag/span 能证明该 Raw range 直接拥有输出，
它就是 visible structure：单击只选择，Enter 或双击才打开 Lens。

外层 code expression range 必须包含完整 mode switch 与 trailing label，例如:

```typ
#figure(..., caption: [Caption]) <fig:demo>
```

外层 structure range 包含 `#figure(...) <fig:demo>`，但 provider 仍可返回 caption 内部的 text caret。

Markup 中由 Typst AST 确认的 literal label 是前一 source owner 的附着后缀；
连续多个 label 仍属于同一个 owner。
Heading、paragraph、list、math、raw、figure/table、用户函数和生成内容
都使用同一完整 target range。
Context、Nodes、selection ladder、semantic hit、完整结构 copy、move、delete、Lens
与 style 状态不能把 label 投影成独立段落或无主 selection。
Style 包装命令只修改 owner core，附着 label 留在 wrapper 外。

代码表达式中的 label value，
例如 `#link(<destination>)[Text]` 的 `<destination>`，仍是可独立编辑的表达式，
不能当成附着定义删除。
Move、cut、delete 与 exact copy 对完整 owner 保留或一同处理附着 label；
Nodes duplicate 和当前文档复用会从克隆 source 中移除 AST 确认的全部附着 literal label，
包括嵌套 content 中的定义，但保留 label value 与 reference，避免制造重复定义。

### Invisible source

没有 rendered boxes 的 `set`、`show`、`let`、`import`、comment、metadata、pagebreak 等不是假空白。
文件开头连续 prefix 内的 invisible source 进入 Preamble Area；其它位置仍进入 source lens。

连续 invisible nodes 之间只有普通换行或空白时可以归为一段；中间有空行时分段。这个分组来自 syntax/source ranges，不来自字符串正则。

### Provider coarse

Provider 能证明一个粗 source range 与当前输出相关，但不能证明该 range 直接或通过唯一 Content identity
拥有 exact text/structure geometry。它可以显示诚实的粗 selection，并进入 Lens 或 Split；
前端不能把它细化成假 caret，也不能仅因某个 syntax kind 就把已有 owned geometry 的 target 降级为 coarse。

### Placeholder anchor

当前位置是合法编辑位，但 canonical source 没有可映射 glyph，且 provider 没有返回结构或 invisible target。这时使用 preview-only anchor 获得真实布局位置。

常见场景是空文档、空行、空标题/list slot、行尾空格和结构外边界。Placeholder 机制见下文。

## Target State

一个可导航 target 至少需要:

- kind；
- file path 与 source range；
- rendered caret 或 boxes；
- origin/entry direction；
- 外层 structure 与内部 text leaf 的关系；
- structure selection 前的 return target；
- draft、revision 与 generation identity。

保存 return target 的目的不是复用旧光标坐标，而是表达“从哪个内部语义位置进入了这个结构”。重新进入时仍要让 provider 对当前 revision 解析真实位置。

Document target 在进入状态机前还要经过 workspace 的文件导航策略。Main 只决定编译入口，不自动限制 target；
Ignore in Document 拒绝该文件的 text、structure、invisible 与 coarse target，Focus in Document 存在时则只接受该唯一文件的 target。
该 gate 统一用于 pointer、hover/context、selection 与方向键跨文件解析。普通单击的 nearest 查询只接受 gate 允许的 managed file paths：
允许文件中的 exact hit 仍优先；若 exact hit 属于 Ignore、非 Focus 或 workspace 外文件（包括覆盖整页空白的模板背景 shape/SVG），
provider 排除它并在允许文件的真实 rendered geometry 中继续求最近 target。若没有合法候选则保持现有 feedback，renderer 不能自行猜测“第二近”位置。
拖选、双击、hover/context 与键盘 target 继续使用未改投的 exact/semantic 解析，拒绝结果不能迁移到其它文件。Source/Split 左侧仍可自由打开这些 workspace 文件。
`template.typ`、`lib.typ` 的默认 Ignore 只是文件级产品偏好，不能用于推断 Typst 结构；显式 visible override 优先于默认值。

## Pointer 行为

### 单击

- exact text hit: text caret；
- link label 的普通单击仍按 text/semantic target 放置 caret 并编辑标签文字；`Cmd/Ctrl+click` 才请求当前 compiled Frame 在该 page-space point 的
  `FrameItem::Link` target。
  URL 交给系统打开，内部 `Position/Location` 使用编译产物解析出的 physical page position 滚动或切换 Slides page，不改变 canonical selection。
  链接命中必须遵守真实 group transform 与 clip，不能读取 SVG `<a>`、解析 `#link` 源码、匹配可见文字或让普通单击触发导航；
- non-text visible hit: structure selection；
- provider-confirmed invisible affordance: 普通位置打开 Lens；
  leading prefix 的普通 pointer 单击或方向键导航请求保留 source-backed selection，
  并显示不夺焦点的 Preamble 确认提示；
  用户确认提示、在已有 Preamble-owned range 上按 Enter 或直接输入、或使用显式入口时，
  才打开 Preamble Area；默认关闭的“自动进入 Preamble”偏好
  可让 provider-owned 自动定位跳过提示，
  但不能改变 target ownership 或正文边界分流；
- Document 空白: 普通单击请求同一 physical page 上最近的 provider-backed rendered target，不直接把坐标换算成任意 source offset。
  Provider 先按点击点到真实渲染边界的垂直距离选择最近 visual row，再在同一 row 内按二维距离选择 target；
  text glyph 落到最近 caret edge，带真实 span 的 shape/image 等非文本输出继续交给统一 semantic point target，因此可以选择完整 visible structure，
  但不得按 figure、函数名、SVG DOM 或示例结构分支；
- package/show 生成的可见内容使用 compiled semantic fingerprint 反向映射。
  realized fingerprint 可以在保持 source atom 顺序的前提下包含包装层插入的 atom；
  实际包含点击点的 visual region 优先于只用较大 semantic surface 包围该点的候选，
  因此相邻栏或不相交结构不能抢走当前点击；
- 同一个 source range 或 caret 因 outline、引用或其它 Typst 布局在多个位置渲染时，forward mapping
  保留并显示全部真实 positions；本次 pointer hit 建立当前 Document feedback 的 physical occurrence affinity。
  Provider 为每次 forward mapping 返回 query-local 的 compiled occurrence identity；同一 occurrence 在自动换行边界
  同时拥有 upstream 与 downstream caret edge 时，renderer 只显示当前亲和的一侧。
  不同 occurrence 即使位于同页也不能合并，因此 outline、引用和动画 subslide 仍保留各自的真实 caret。
  text hit 使用 caret target range，non-text visible hit 使用 exact hit range，不能只为 text caret 建立 affinity。
  在同 workspace/file 内的后续输入、selection、source revision 与 render generation 中，
  持续把最接近该 page-space occurrence 的真实位置排为 primary，直到 pointer 重新定位、
  离开 Document 编辑面或切换文件。方向键跨过 visible structure、invisible source 或 provider coarse target 时，
  中间的结构选区不得清除该 affinity；返回文本后仍以原页面位置附近的 occurrence 为 primary。
  每次成功 forward mapping 都用新的真实 primary position 更新 affinity，不复用旧坐标作为 caret。
  非折叠 selection 也保留全部真实 boxes，但只有 pointer 所在 occurrence 的首个 box 是 primary；
  滚动、selection toolbar、Lens anchor 与 Slides page follow 只跟随 primary，目录或引用中的其它 occurrence 仍显示次要高亮。
  单击重复渲染的 visible structure 后，scroll reveal 不能跳到另一个 occurrence。
  排序只比较真实 page index 与 rendered geometry 距离，不按 outline、heading、页码、DOM 顺序或可见文字识别；
- nearest 属于普通单击，也可以在拖动超过 click tolerance 后分别解析 drag anchor/focus；
  因此从页面空白按下并拖过正文时，两个端点仍吸附到同一 physical page 上真实 provider-backed caret/semantic range，并形成 source-backed selection。
  pointerdown 本身不提前查询或改变 caret，普通点击语义不受影响。
  超过 click tolerance 后到最终 drag selection 写入前隐藏 selection toolbar，只保留 selection highlight；松开鼠标不能短暂恢复旧 toolbar。
  双击、hover/context probe 继续使用 exact hit。

Nearest 查询只读当前 revision/generation 的 compiled Frame，并限制在请求页；变换使用真实 Frame transform，显式裁剪外无法安全证明可见的 target 保守 miss。
Provider miss 或近邻 range 没有 semantic point target 时保持现有反馈，不能跳到 canonical source 末端。
空 source 没有 rendered target，因此任意空白点击仍用 offset 0 placeholder 建立第一处可编辑反馈。
新建或打开完全空的 source 时，Document 在首次编译前直接建立 offset 0 placeholder；
用户不需要先点击空白页才能看到真实 caret 并开始输入。

Placeholder active 时，点击其它位置必须先结束旧 anchor preview，再正常命中新 target；
render generation 在 pointer down/up 之间变化不能吞掉仍在 click tolerance 内的点击。

只有 primary pointerdown 从 Typst page 开始的 pointer sequence 才能产生 Document click 或 drag resolution。
浮动按钮、Lens、popover 等 overlay 自己持有的 pointerdown 即使其 pointerup 冒泡到 page，也必须被 Document 忽略，不能重算 selection 或关闭刚打开的编辑面。

### Pointer 上下文 chrome

Document 的选区操作行、普通块类型入口与空段落快速插入按钮，
是同一套 pointer-owned transient state，
不进入 canonical selection、history 或 compile queue。
键盘方向导航建立的 visible structure selection 另保留一行被动语义摘要；
普通 Shift 文本扩选和 caret 不主动弹出。
鼠标靠近选区或摘要时，同一浮层才挂载选区操作行，
离开后收回操作行并保留仍有效的键盘 structure 摘要。
selection action 已经出现后，pointer 从选区跨越布局间隙移向浮层时不能立即卸载。
pointer 持续移动会刷新本地 idle 保留期；
pointer 或 focus 在浮层内时保持挂载，离开并停止后才收回 action row。
这条路径不能增加 selection/provider 检查频率，也不能延迟 Document input。
鼠标建立的其它 selection 只在 pointer 靠近时显示展开浮层。
普通块入口默认关闭；
关闭模式不能发起普通块 target probe，也不影响选区浮层与空段落快速插入。
设置菜单把关闭放在第一项，并可开启 caret、立即 hover 或停驻 500ms hover 模式。
caret 模式缓存当前折叠 caret 的 provider context 与 rendered boxes；
缓存只随 caret、source revision 或 render generation 变化；
pointer movement 只做本地 boxes proximity 判断，不能触发 provider。
两种 hover 模式才通过 rendered hit 选择 block，延迟模式的新 movement 取消 timer 并失效旧 async chain。
新的 hover probe 只有解析出另一个有效 source-backed target 时才替换最后一个有效 target；
无映射、无结构、空 boxes、pending 或失败的 probe 都保留旧 target。
未展开块入口仍由 KeyDown、Input、Paste、CompositionStart 或离开 Document surface 清除；
已展开块菜单锁定 captured target，pointer move/leave 不清除；
只有 outside pointerdown、Escape、window blur 或执行 action 才解除。
普通块入口与正文的水平间距按 Typst 页面坐标定义，
并在 renderer 中转换为当前页面宽度百分比；
页面缩放时等比变化，不使用固定 CSS 像素。

- 非折叠 selection 使用当前 exact source range，并显示 provider 返回的 block/style 状态；
  exact range 若对应 Typst AST 确认的函数调用，
  provider 额外返回 callee、typed argument kind、紧凑预览、
  argument range 与 value range。摘要最多直接展示两个未截断的非 content 参数，
  content argument 和其余参数只显示数量；renderer 不从 source 字符串恢复这些结构；
  短 named value 只有点击后才进入自适应宽度的 inline Source Lens input。
  draft preview 保留原 selection boxes；
  Enter 确认并 blur，Escape 取消，外部 blur 对有效 draft 确认、对无效 draft 恢复。
  新增或删除 named argument 必须由 exact function-call AST provider 计划，
  请求与返回在 UTF-16 editor offset 和 UTF-8 Rust offset 之间按 source 转换；
  provider pending 期间 selection 或 revision 改变时丢弃结果。
  新增 plan 先成为覆盖完整 function call 的 inline Source Lens draft，
  canonical source 在该 exact draft 真实编译成功前保持不变；
  编译失败时恢复原调用、原 selection 与 rendered boxes。
  完整 table selection 的列数与行数来自 table inspection；
  外层 figure 的 function arguments 不能冒充 table arguments；
- 复制先在同一个同步 clipboard event 中写入当前 canonical range：
  自定义 Typst MIME 保存 exact source，标准 `text/html` transport fallback 保存同一 versioned source，
  避免平台剪贴板丢弃 custom MIME 后把内部复制误判为外部文本；
  fallback 的可见正文仍是已转义的 plain projection，不能作为 rich HTML 重新转换。
  `text/plain` 保存 provider 已有的语义文本，否则也使用 exact source。
  若 provider 证明该片段独立解析会失败或改变
  Typst expression kind，可以异步提供 AST 确认的最小完整 source range。
  同一个 expression 能包含 selection 时优先使用它；selection 横跨 sibling expressions 时，
  保留中间已完整选中的 source，只闭合被首尾边界截断的 expressions。
  例如从 heading 正文拖到 quote 的部分正文，exact copy 保留原字符范围，
  “完整结构”候选同时补全 heading marker 与整个 quote call/content block。
  小型选择器保留“当前片段”和“完整结构”两项，
  不扩大 selection、不改 canonical source、不进入 history。
  选择任一项时一次改写全部 clipboard representations，
  随即关闭选择器并恢复 Document 输入焦点；
  session 必须绑定 exact file、source revision、range 与 source slice，任一变化立即失效。
  Cut 始终只剪切并复制 exact range，不能异步扩大删除范围。
  选择器出现时不主动夺走 Document 输入焦点；
  Tab 可以进入，左右键切换，Escape 关闭并恢复原焦点；
  “在节点中显示”展开侧栏，
  再按同 file/revision 的 exact 或最深 containing provider range 反向同步；
  列表层级操作来自 provider context。
  selection 与 provider 投影的 exact syntax node range 相等且仍有当前 rendered boxes 时，
  按 provider 对该节点逐项返回的能力显示复制到下方、整块删除或下方新增。
  外层 block context 与内层 exact node range 分开保留；
  positional argument 可以只支持复制，局部文字不获得结构操作。
  执行时仍按当前 file、revision 与 exact range 重新验证节点；
- syntax node 结构能力只在非折叠 selection 稳定后按需投影；
  caret 与 hover context 不构建 Nodes tree，pointer drag 期间也不发起该查询；
- caret 模式由当前 caret 的 exact source range 请求 Typst AST/provider block range/type，并缓存对应 rendered boxes；
  立即或延迟 hover 模式才先用当前 artifact 的 rendered hit 解析 source range。命令只对捕获的 source revision 和范围生效；
- 折叠 caret 位于 provider 通过当前 compiled `LinkElem` 与 source AST 共同确认的可直接编辑链接时，缓存链接模型、完整 source range 与 rendered boxes；
  pointer movement 只在缓存 boxes 附近做本地二维 proximity 判断并显示轻量编辑入口，不能重复请求 provider。普通单击仍只移动/编辑正文 caret，`Cmd/Ctrl+click` 仍只导航。
  编辑面板可改标题的原始 Typst 源码和同种 destination；URL destination 另提供图标按钮，用系统默认应用打开输入框中的当前地址。renderer 不自行解析或简化；
  面板展开后不随 pointer move/leave 消失，由 outside pointerdown、Escape、window blur、提交或 target/revision 变化关闭；
  提交必须用捕获的 exact source、revision 与 provider edit plan 原子应用，并保留原调用 callee/别名和其它格式。
  动态生成或无法由编译语义与 AST range 稳定对应的链接不显示入口，renderer 不解析 `link` 名称、参数、SVG 或可见文字；
- 块菜单的类型转换、列表缩进、删除与下方插入都由 provider 产生 AST-backed source plan；
  复制、剪切与 Lens 只读取同一 captured canonical range，source revision 或 render generation 变化后不重定向到新 block；
- 「编辑块源码」先把 captured range 与 rendered boxes 建立为当前 Document selection，再用同一 exact range 打开 Lens；它不依赖用户预先建立 selection；
- 下方插入先提交真实空段落，再等新 revision 的 caret mapping 后打开 Quick Insert；
  等待期间的 anchor 只属于 compile view，不能进入 canonical source、history、Monaco 或 clipboard；
- 空段落 `+` 复用 provider/placeholder 已建立的空行 caret，不能从鼠标坐标猜 source insertion offset；
- provider-confirmed table inspection 同时返回完整结构 range；
  原生 `table`、`std.table` 与 trace 唯一证明为单个 compiled table 的自定义 call 共用该边界；
  自定义 call 的 compiled logical cells 还必须与调用内连续、
  source-backed 的 positional arguments 一一对齐，
  已有 direct cell body span 必须与同槽 argument 一致；
  名称后缀和 renderer 内容不能补足缺失的语义证据；
  局部 table 文字选区保留普通格式 action，表格入口先选择该完整 range 再打开工具，完整 table selection 才只显示结构 action。
  Mermaid 等非普通文字结构可以替换格式 action，但 renderer 不能按名称或文本识别；
- 上下文 chrome 与 Whitespace Hints 互斥；chrome 隐藏后 hint 才可按原设置恢复。
- 选区工具条派生的菜单以当前可见 Document surface 与 page/slide 裁切区域的交集为边界；
  水平方向夹紧，垂直空间不足时翻转或限高，不能被 sidebar、viewport 或 slide overflow 裁切。
- 键盘打开选区“更多”菜单时聚焦首项；
  方向键、Home 与 End 在菜单内移动，Escape 关闭并回到触发按钮。
- 不可见或正在退场的上下文 chrome 必须退出 Tab 顺序与辅助技术树；
  重新显示后才恢复可访问性。
- 普通块入口与空段落 `+` 使用 120ms 纯 opacity 渐入渐出，不改变锚点位置或缩放；退场期间禁用 pointer events，并继续压住同位置的 Whitespace Hint。
  系统启用 reduced motion 时取消过渡。

### 双击、拖选与 Shift-click

- 双击 exact text target 选择 provider-confirmed 最小文本单元；
- 双击 provider-confirmed 非文本结构时，先选择其完整语义范围，
  再通过与 Enter 相同的 selection activation 等待当前 rendered geometry 并打开 Lens；
  pending 的旧单击或旧双击结果不能覆盖这次 selection 或迟到打开 Lens；
- 同一 pointer sequence 重复解析出同一干净 structure selection 时保持已有 rendered boxes，
  不能清空 activation 正在等待的 exact geometry；
- 拖选超过 click tolerance 后，以当前 artifact 的 page hit 对 anchor/focus 分别执行上述 nearest 解析，并实时显示 source-backed boxes；
- Shift-click 从现有 anchor 扩展到新 provider target；
- 跨页、跨文件或结构边界只能在 provider 明确支持时合并，不能按 DOM 顺序拼接。

## 方向键导航

方向键移动的对象是 Document target，不是裸 source offset。

### Text 内部

- Left/Right 移动到相邻可编辑字符边界；
- Up/Down 以 rendered visual position 为目标，provider 决定最近文本或结构 target；
- collapsed caret 的视觉行查询只处理 provider 能证明的 source-monotonic 直接文本路径。
  普通 `Space` 与非 content-boundary `Parbreak` 可以透明跨越；
  真实 `Strong`、`Emph`、inline `Raw` 的 AST-confirmed 定界符与 raw text，
  以及 `Markup` 直属的 `Escape`、`Shorthand`、`SmartQuote` 标量文本也可以透明跨越。
  这包括 inline marker 的 source-backed compile projection；
  任意同形定界符、block raw 或不属于 `Markup` 的 escape 不能据此放行；
  路径包含 invisible、visible structure、provider coarse、content boundary、跨文件，
  或 Frame/source occurrence 表明中间还有未经过的 rendered row 时，必须拒绝视觉快路径，
  并继续现有 Document target 导航。查询失败同样回退，不能吞掉方向键；
- provider-confirmed fenced block `Raw` 不走上述通用 transparent path，而走独立 raw-line navigation。
  Provider 从真实 `ast::Raw` 的 `Text` children 得到正文行与 exact source range，
  并用非空行的 compiled caret baseline 确认 raw 内部的行距和 text inset。
  没有 glyph 的空 raw 行仍对应 canonical source 中的零长度 Text range；
  其 caret geometry 只用于当前 mapping query，不插入缩进、placeholder 或其它 source bytes，
  也不进入 history、Monaco 或 clipboard。
  Syntax-highlighted raw 行可以被 Typst 拆成多个相邻 `TextItem` run；
  provider 必须在同一 AST `Text` 行和 compiled geometry 内归并 run-local span offset，
  让每个 source slot 在每个真实 visual occurrence 只产生一个 caret，不能显示相邻重复 caret。
  Raw 行的 preferred-x 命中复用同一归并 geometry，不能再经通用 reverse span hit 退回 token 起点。
  Up/Down 在相邻 raw 正文行间保留 preferred x；落到空行时 caret 显示在 raw text inset，
  不能进入外围 content block 的 source 缩进。
  空行列 0 的 Left 按 source adjacency 回到上一 raw 行行尾，不能先遍历外围缩进；
  无法由 AST 与 compiled baselines 共同证明的位置拒绝该路径并回退，renderer 不能扫描 fence、换行或空白推断；
- collapsed caret 的 Up/Down 若相邻 source 行位于真实 Typst AST `Parbreak` 内，
  且该 break 不属于 leading Preamble blank line 或 `ContentBlock` 的 leading/trailing 空位，
  一次移动跨过完整 paragraph break，按 UTF-16 caret 列进入另一侧真实行；
  同一 `ContentBlock` body 严格包含的内部 `Parbreak` 使用相同语义，
  但直接查询空行仍进入 placeholder，不能升级为外层结构；
  跨段落的列以两侧 AST-confirmed leading `Space` 或 `Parbreak` 后的内容起点为基准，
  缩进字符本身不能让目标退回前一个 semantic node；
  trailing paragraph 则进入 break 末端的 placeholder anchor。
  renderer 不能扫描换行或空行推断该跨越；
- Primary+Left/Right 按 word granularity 移动，中文与标点必须用 Unicode/source-local word boundary；
- 字符级 Left/Right、Shift+Left/Right 与 Backspace/Delete 按 Unicode grapheme cluster 处理，
  不能拆开组合音标、emoji modifier、ZWJ sequence 或区域旗帜；
- Primary+Up/Down 与普通 Up/Down 保持相同 Document target 语义，不跳到不可见 source；
- Shift 版本先产生方向/word probe，再由 provider 返回 exact text/structure target；
  visible structure 与 invisible source 都以完整原子 source range 并入连续 selection。
  Invisible source 没有伪造的 rendered boxes，但可以随跨行、跨结构扩选一起被 Copy、Cut、Delete 或 Lens 处理，直至选中整篇 canonical source。
- Shift+Up/Down 找不到相邻 rendered row 时，
  provider 先把 focus 限制到当前 visual row 的起点或终点；
  focus 已在该边界后，下一次同向扩选才进入普通 target boundary policy。
  若目标是 leading prefix，保留当前 selection 并显示 Preamble 确认，不能让 source-line fallback
  把 invisible prefix 直接并入 selection。

当前 source 行列只能作为明确标注的过渡实现，不能成为最终 visual navigation。

### 结构外部与内部

结构边界遵守 target priority，
但“结构内部”与“visual structure 的外边界”不是同一个 target。
Caret 到达 `$x + y$`、shape 或 content-bearing call 等自闭合 visual structure 的外边界时，
provider 对 visible structure 返回 miss，
前端使用 preview-only anchor；继续进入结构内部才选择完整 structure。
方向无关的反馈恢复查询不是一次 navigation：若 exact source start 没有 text caret，
它可以重新取得 equation 或 math call 这类不允许 text entry 的原子 visual structure。
这不改变上述方向边界顺序，
也不会把 inline content-bearing call 在其起始分隔符处自动扩成整块 selection。
选中 structure 后进入其内部时，provider 按真实 syntax 顺序枚举 text entry。
真实 `ContentBlock` body 即使只有 trivia，也作为零长度可编辑 entry；
因此空 content argument 可以由方向键进入，不按 callee、参数名或方括号文本特判。
没有显式右定界符的 identifier、field access 与 ref 都由 provider 标注为 open-ended target：
从终止它的空白、分号或换行向左越界时先选择完整 token，向右离开 selection 则恢复到终止符之后，不能产生非法邻接 caret。
紧邻的分号是 source-only 原子终止符，selection/delete range 包含它；空白与换行仍属于 target 外部。
Target 的 exact-visible、provider-coarse 或 invisible 分类仍完全来自同一套 compiled mapping 质量与可见性规则，不能按 identifier、函数名或示例文本改写分类；
`openEnded` 只描述边界能力，不改变分类。行首结构从相邻空行进入时可以直接选择完整 structure。
Invisible source 与 provider coarse 在两侧边界都保持完整 semantic target 并打开 Lens，而不是退化为 anchor。

即使 attached content 为空、暂时没有 rendered box（例如通用的 content-bearing call），
provider 仍按 syntax-backed attached content 把它归为 visible structure；不能因零几何把它误归为 invisible source，也不能按函数名特判。

以通用 content-bearing structure 为例:

```typ
#box[Text]
#foo(title: [Title], body: [Body])
#col[Col 1][Col 2]
```

从内部 text 起点向外移动时:

```text
#box[|Text]
  --Left-->  select #box[Text]
  --Right--> #box[|Text]
```

从外层 selection 继续向外移动时，以 selection 自己的边界为起点:

```text
select #box[Text]
  --Left--> |#box[Text]
```

从内部 text 终点同理:

```text
#box[Text|]
  --Right--> select #box[Text]
  --Left-->  #box[Text|]
```

结构可以嵌套，且可以有多个 content block。Provider 要返回语义 leaf sequence 与 parent range，而不是把所有 `[...]` 当字符串扫描。
下面的移动应能从一个 cell 进入下一个 cell:

```typ
#figure(
  table([项目|], [English], [数值]),
  caption: [Caption],
) <tbl:demo>
```

Right 的下一步可以是 `[|English]`；越出全部内部 text 后才进入外层 selection，再离开完整 figure+label range。

### Structure selection

- 普通方向键按进入方向、return target 与 structure 边界决定向内恢复或向外离开；
- 不能从旧 caret 位置循环重入同一 structure；
- Up/Down 也必须能跨过多行结构到达结构前后 target；
- selection 状态下 input bridge/focus 仍保持 Document 可导航；
- 只选中 `#`、marker prefix 或纯空白不是合法 structure target。

### 成对 structure

Strong、emph 与 inline raw 的 opening/closing marker 由 provider 返回完整 pair、marker 与 content range。
Document 不扫描 `*`、`_` 或 backtick。Marker 编辑态中的可见 marker 是 canonical marker 的
source-backed segment，可以拥有 caret、selection、Backspace、Delete、Copy 与 Paste；
额外的 Typst 排版控制 delimiter 不可成为 caret 或 selection stop。
Selection 不能切开一个 marker segment；恰好选中完整 content 时规范化为完整 pair。
Strong/emph 的 style toggle 只作用于 provider 确认的同一 pair。
Provider plan 只有在完整 candidate workspace 校验成功后才能提交；
失败时 source、selection 与 marker 编辑态不变。
Inline raw content 仍是可直接点击、移动和输入的 text editing slot。

Collapsed caret 输入 `*`、`_` 或 inline backtick 时先以同步 source action 写入安全转义，
并由后文的 progressive input session 跟踪用户实际输入。
只有 provider 用真实 Typst AST 确认形成完整、非空且可提升的 pair 后，
才把该 session 原子收口为 strong/emph/raw。
单个 marker、opening 后空白或无效上下文始终保留为字面输入。
非折叠 selection 的 marker 输入仍是对应 strong/emph/raw 的 provider-confirmed toggle；
第一次包裹后保持完整 pair 被选中，再输入同一 marker 则解包并选回 content，
不能重复套入同类 marker。

Marker 编辑态按 canonical source 顺序移动。Content 终点 Right 穿过 closing marker 到 pair 右边界，
Left 必须准确返回 closing marker 内侧；opening 侧对称。
Pair 右边界的 forward mapping 必须落在可见 closing marker 之后，不能用 escaped segment
内部的 source offset 代替，否则可视 caret 会回到 marker 左侧。
到达 pair 边界不会触发 structure selection 或 Lens；
下一次移动到 pair 外的 target 才清除 marker segment，并恢复普通编译显示。
Backspace 或 Delete 直接删除命中的真实 marker。
Provider 必须用一次 expanded edit 删除该 marker，并转义另一端，
使每个 canonical revision 都可编译。
若删除后的字面正文会与相邻 inline pair 黏连，provider 同时插入无视觉宽度的真实 content boundary；
该 boundary 属于 canonical Typst source，不是 placeholder 或 DOM 投影。
在残留 escaped marker 的另一端输入匹配字符时，provider 用真实 AST 确认并原子恢复 pair。
provider pending 时继续输入的文字按真实输入顺序 rebase 到 opening 内侧或 closing 外侧，
不能因响应时序而错过恢复。
若多个 escaped marker 都能组成合法 pair，
provider 必须保持安全字面 source，不能按距离猜测配对。

```text
\**|strong*\* --Backspace--> strong\*
\**strong|*\* --Right-->     \**strong*\*|
\**strong*\*| --Backspace--> \*strong|
\*strong|     --Type *-->    \**strong*\*|
\**strong*\*| --Left-->      \**strong|*\*
```

### Invisible source

方向键从第一个 visible/coarse target 向左或向上请求进入 leading prefix 时，
先保留当前 Document selection 并提示；用户确认后才打开 Preamble Area；
其它 visible target 边界遇到 invisible segment 时打开 Lens。
Lens 内方向键先编辑源码；到边界再次向外时执行 finish，并从 invisible range 外侧继续解析 Document target，不能立刻重开同一段。
Preamble Area 在末端按 Right 或末行按 Down 回到第一个 Document target 并关闭。

### 文档边界

第一行 Up、最后一行 Down 等越界动作保持当前反馈，不清空焦点、不启动无限 placeholder 编译，也不循环。

## Selection

Document selection 有两套互补机制:

`Cmd/Ctrl+A` 在 Document 中使用 provider-scoped select-all。
第一次从当前 caret/selection 进入最小外层语义编辑单元；
普通正文得到完整段落，fenced Raw 得到不含 opening/closing fence 与语言 tag 的完整内容区。
若该局部范围仍位于 provider 明确标记的 visual structure 内，下一次进入最小的完整 structure；
Raw 因而按「内容 → 含 fence 的 Raw → 文件」扩展，
table cell 按「局部文字 → 完整 table/直接包裹它的 figure → 文件」扩展。
没有外层 structure 的普通段落第二次直接选择当前 active file 的完整 canonical source；
多文件 workspace 不得因此选中其它文件。
第一次 provider request 尚未返回时的连续按键必须按次数合并；
快速两次在 table/Raw 中停在 structure，在普通段落中到达文件；
不能因 React render 或异步结果少执行或多执行一层。
同一 ladder 后续层复用当前 file/revision 的 provider 结果，selection 或 revision 改变后不得复用。
进入文件层仍保留这次 scoped expansion history；
文件层上的重复 Select All 是幂等的，不得清空该 history；
Selection ladder 的缩小动作依次回到 structure、局部范围和原 caret/selection。
provider 不可用或没有可证明的局部范围时，文件范围是唯一安全的 select-all 层。
Source、Preamble 与 Lens 由所属 Monaco model 全选；普通输入框仍保留原生全选。

### 文本扩选

- Shift+Arrow 调整 anchor/focus；
- Primary+Shift+Left/Right 按 word granularity；
- Primary+Shift+Up/Down 与 Shift+Up/Down 保持相同 target 语义；
- 从 structure 内部向外扩展时，结构作为原子范围并入 selection；
- 从结构外部扩展时，不进入内部挑一小段不可删除文本。

当 anchor 位于 structure 内部而 focus 越过其边界时，provider 返回完整 structure range，selection anchor 归一化到相反的 structure 边界；
之后继续 Shift+方向键从当前 structure 外边缘扩展，而不是重新进入内部或停在 delimiter。
若原 anchor 本来就在 structure 外部，则保留原 anchor，只把完整 structure 并入连续 selection。

Provider 确认的可见 text-editing slot 内，普通空格、缩进、换行与空行仍属于正文。
普通无 glyph 位置使用 placeholder anchor；
fenced block Raw 的空正文行若满足上述 raw-line contract，则保持 source-backed Text caret，
并使用 provider 返回的 query-only caret geometry；
Shift 扩选时作为 text source boundary 继续，不能仅因 geometry 为空就升级成外层 structure selection。
这条规则同时覆盖嵌套 content block 与直接渲染的 raw/code 文本区；若 raw 已被 provider 归为 coarse 输出，则仍按 coarse target 处理。
判定来自 syntax leaf/ancestry 与 compiled mapping，不从换行、括号、fence 或语言名猜测。

### Selection ladder

Selection ladder 使用 provider semantic ranges 扩大/缩小范围。
显式扩大按「当前 exact text/inline → 完整 inline owner → paragraph 或显式 block → 当前 content slot 正文
→ 完整 structure owner → active file」前进；不存在的层级直接跳过。
同一 source line 还是多个 source line 只由 Typst `Markup` 与 `Parbreak` ownership 决定，
不能把换行形状当作 paragraph 边界。
Root `Markup` 中由 `SyntaxKind::is_stmt()` 确认的控制语句属于语义边界；
它们与正文之间的 separator `Space` 不能被并入后续 paragraph。
没有控制语句或外层 structure 的全文单段落，不能仅因文件末尾换行多出一个 ladder 层级。

`ContentBlock` 的方括号、`Args`、delimiter token 和其它只增加不可见语法壳、
却不增加独立可编辑语义或 rendered coverage 的 parser node，不得成为 ladder 层级。
multi-content structure 可以保留当前 content slot 的无 delimiter 正文层，
但下一层必须是完整 semantic owner，不能暴露 `(...)[]` 之类无法独立理解的 source fragment。
Strong、Emphasis 等 inline owner 内部的 `Markup` 不是独立 content slot；
从内部扩大时必须直接得到含真实 delimiter 的完整 inline owner。

`Cmd/Ctrl+A` 与显式扩大共享同一 provider ladder，但只消费 scoped 层级：
先进入最小 `content`，再进入 provider-confirmed `structure`，最后进入 active file；
因此不会先停在 Strong 等 inline 层，也不会逐个经过嵌套 content slot。

当前显式扩大/缩小快捷键约定:

- macOS: `Ctrl+Cmd+Up` 扩大，`Ctrl+Cmd+Down` 缩小；
- 其它平台: `Ctrl+Alt+Shift+Right` 扩大，`Ctrl+Alt+Shift+Left` 缩小。

Selection toolbar 的扩大/缩小按钮 tooltip 同时显示当前平台快捷键。
Ladder history 保存实际经过的 provider range chain，缩小严格反向返回，不从 source 字符串重算。

Copy、Cut、Delete、Lens 和 Split 定位都作用于当前 source-backed range。
Clipboard 不读 SVG DOM selection。普通 selection 的 `text/plain` 与 Tylina Typst MIME 都来自 exact source range。
provider 为 fenced Raw 内容层返回语义复制投影时，外部 `text/plain` 使用 Typst AST 已去公共缩进的 Raw lines；
Tylina Typst MIME 仍保留 exact selected source，保证应用内 Cut/Paste 无损往返。
完整 provider-confirmed table selection 使用同样的双表示：
`text/plain` 是带标准引号转义的 TSV；
Tylina Typst MIME 是包含 table 或直接外层 figure 的 exact source。
局部 table 文字选区不注册整表投影，Copy、Cut 与 Agent context 都保持当前可见范围。

## Backspace 与 Delete

任何会实际移除 source bytes 的 Document Backspace/Delete 都先编译删除后的完整 workspace draft，
但不生成或应用 preview frame。成功后才提交同一个 exact range。
若直接删除会使 inline pair、表达式或相邻 source token 黏连，renderer 只允许 provider 对同一 exact range
返回不同的可编译安全 plan；安全 plan 也必须通过完整 workspace draft compile，才能作为一次 canonical edit 提交。
例如删除 strong/emph 后与正文之间最后一个 `Space` 时，provider 可以用真实 `#[]` content boundary
保留零宽视觉边界，不能让 renderer 从 `_`、`*`、空格或相邻文字猜测。
Provider 没有安全 plan 或 plan 仍编译失败时，canonical source/history 不变，并打开受影响 source 行的 Lens。
进入 Lens 时丢弃尚未开始的 Document 命令；
若原本已有 selection，Lens 保持并选中该 exact range；
若原本是 caret，Lens 光标停在原删除位置。
Provider/sidecar 最终不可用时同样不能删除，并显示错误。

只改变反馈状态、不移除 source 的第一步不编译。
例如 caret 紧邻普通 visible structure 时，第一次 Backspace/Delete 只选中结构；
下一次删除该 selection 时才走上述 draft compile。
若第一次进入 invisible source 或 provider coarse target，
删除解析必须复用与方向键相同的 provider anchor resolution，
优先保留上一帧已经呈现的 caret/selection geometry；
不能建立一个没有 anchor boxes、无法显示也无法打开 Lens 的 target。
Provider-confirmed inline marker 是 text target，不走该 selection-first 路径。

### Text caret

- 删除相邻可见文本；
- Primary+Backspace 按 word granularity 删除；
- 行首/行尾合并遵守 Document target，不直接跨 invisible source；
- caret 位于完整 paragraph break 后按 Backspace，或位于其前按 Delete 时，
  都删除相邻的完整 break；CRLF 也作为同一个 source range；
- Typst 把多个连续空段落归入同一个 `Parbreak` 时，provider 只返回 caret 相邻的一个段落槽；
  单独的完整 paragraph break 仍作为一次删除；
- 删除后若落到无 glyph 的合法位置，重新解析 target，最后才进入 placeholder。

### Text selection

先编译移除当前 source range 的 workspace draft。成功后把 source selection 折叠到 replacement 边界；
新的 exact rendered caret/anchor 等 compile/mapping result；
pending 期间只可保留 last-known geometry 作为视觉反馈，不能把它复用为新 revision 的 exact geometry。
失败时保持 source，并用 exact selection 打开 Lens。

### 邻接结构

Caret 紧邻普通 visible structure 时，
第一次 Backspace/Delete 先选中结构，第二次才删除完整 source-backed range。例如:

```typ
A #rect() |B
```

Backspace 先选中完整 `#rect()`，不能直接删一个 `)` 或整个对象而没有确认反馈。
Strong、emph 与 inline raw marker 不属于本节的普通 visible structure；
其 marker 直接按“成对 structure”中的安全 expanded edit 删除。

### Structure selection

删除完整 structure range 前先编译 candidate workspace；
成功后提交 canonical source edit 并折叠 source selection，随后只用 exact 新 revision 解析相邻 rendered target。
失败时不创建 history entry，并在受影响行打开 Lens；不能从旧 preview 恢复或提交未通过校验的 source。Trailing label 属于外层 structure 时一同删除。

### Empty style/marker

Strong/emph/inline raw 只剩一个内容字符时，
在内容末尾 Backspace 或内容起点 Delete 一次删除完整 pair，
不能先留下 `**`、`__` 或空 raw marker。
多个相邻 pair 从末尾连续 Backspace 时，
命中的 closing marker 直接执行安全 expanded edit，不先选择 pair；
只有删除最后一个 content 字符会按本节一次移除完整 pair。
排队的后续按键必须在最新 source revision 上继续，不能合并 marker 或跳过 pair。
空 heading/list/enum 与完全空 term 的 Backspace 退化由 provider 确认 AST node 与空 Markup slot。
删除范围包含完整 marker 与 slot，但保留 node 外的缩进；
term 的范围跨过 caret 包含冒号。
Comment 即使属于 Typst trivia 也不是空 slot，不能随 marker 一起删除。
空 slot 末尾的 Delete 仍按普通文本边界合并下一行，
例如 `= \nAfter` 变为 `= After`，不反向删除 marker。
Term 的冒号是 provider-confirmed structure separator；
caret 在冒号前按 Delete 时先选择完整 term，不能直删冒号。
description 为空且 caret 在末尾时，Backspace 同样先选择完整 `/ term:`。
下一次删除才移除所选 term。

## Enter 语义

| 当前 target | Enter | Shift+Enter | Cmd/Ctrl+Enter | Shift+Cmd/Ctrl+Enter |
| --- | --- | --- | --- | --- |
| text caret | 新行、段落或列表续写 | 插入 Typst Line Break | 按偏好在行末插入 | 在行末插入单换行 |
| text selection | 打开 selection lens | 校验后用 Line Break 替换 | 按偏好在行末插入 | 在行末插入单换行 |
| structure selection | 打开 selection lens | 不猜测结构替换 | 按偏好在结构所在行末插入 | 在结构所在行末插入单换行 |
| lens | 确认当前 draft | lens 内换行 | source line below | source line above |
| Preamble Area | 按 local source draft 规则 | source 换行 | source line below | source line above |

普通 Enter 在没有先行 Document command 时仍同步写入 canonical source/history。
若 Enter 紧跟尚未完成的 navigation、selection 或 deletion intent，
必须在同一命令队列中等前一 intent 落到 exact target 后再执行，不能在旧 caret 写入换行。
等待期间到达的普通字符、clipboard payload 与完整 IME session 必须在平台事件内同步捕获，
并作为独立 intent 保留在同一 FIFO 中；
不能清空输入桥后丢弃，也不能越过前序 intent 写到旧 caret。
前序 query 失败或没有 target 时，依赖其结果的 Enter、selection 与结构 intent 取消；
已捕获的普通输入继续在当前有效 source-backed selection 执行。
若前序 intent 建立了 trigger Lens，后续字符、paste 与 IME commit 转交该 Lens draft，
不能写到 Lens 背后的 canonical selection。
Trigger Lens 已取得 source ownership、但仍在等待 exact rendered anchor 时，
必须以 session-local text、selection 和 history 接收方向键、Unicode grapheme 删除、Enter、copy/cut/paste 与 undo/redo。
系统 clipboard 快捷键继续产生原生 clipboard event，不能在 Document keydown 中提前吞掉。
显式 rich/Markdown paste 在 Monaco 尚未挂载时由当前 trigger session 排队；
Lens、配置要求的 Source surface 或编译失败后的 Document fallback 就绪后，才对当时的 exact selection 执行转换。
Activation stale 或 Escape 必须丢弃该队列，不能把旧 payload 投到未来的 Lens。
Exact anchor 到达并挂载 Monaco 后，等待期的 value、selection 与可撤销输入边界一起转入 Lens；
期间不修改 canonical source。
Selection Lens activation 在得到 exact boxes 或 provider target 前继续独占输入；
它不允许后续输入抢先修改 canonical source。
Escape 取消尚未执行的队列 intent 或 pending Lens activation。
非折叠 source selection 即使 rendered geometry 仍在映射，也必须保留 Enter 的 selection activation；
等当前 exact boxes 或 provider target 就绪后打开 Lens，不能退化为替换选区。
结构替换验证失败而回退到 Lens 时，同样保留输入并等待真实定位框；
只接收同一源码版本、同一选区的迟到 mapping，不遗留没有位置、无法编辑的隐藏 Lens。

连续 Enter 必须产生连续可达编辑位。Typst 折叠空白时，UI 可以用 placeholder 与空白提示表达，但不能把未确认语法偷偷写进 source。

折叠 caret 的 Enter 字符始终先同步进入 canonical source/Monaco。
非折叠 text selection 的 Shift+Enter 使用 selection replacement gate；
校验成功才把整个 selection 原子替换为 Typst Line Break，失败则进入 Lens。
Source 与 Preamble 先执行 Monaco 原生换行和缩进；
Document 的默认段落 Enter 先同步提交可编译的 source-backed `~`；
provider 用真实 Typst AST 把该 exact pending range 收口为 `\n\n`，
或根据 list/enum/term 上下文生成单换行、缩进和下一项 marker。
若 exact caret 位于 provider 确认的 strong/emph/inline raw content range，
普通 Enter 在同一 edit 中先按 inner-to-outer 顺序闭合当前内容，
写入段落分隔，再按 outer-to-inner 顺序重开相同标记。
例如 strong content 的左右两段仍各自是完整 strong，而不是留下半边 marker。
renderer 只消费 provider 返回的 pair/content ranges，不能扫描 `*`、`_` 或 backtick 猜测边界。
若 exact caret 位于 provider 确认的 fenced Raw 内容区，普通 Enter 不建立 Typst 段落：
无论偏好先同步提交 `\n` 还是 `\n\n`，provider 都收口为一个换行并复制上一 source 行的完整空格/Tab 前缀。
该缩进包含 Raw 所在容器的结构缩进和代码自身相对缩进；renderer 不扫描 fence 或语言 tag。
provider pending 时以 tracked source boundary 重放最新 source 计划，
后续普通输入不得等待、丢失或被 marker 覆盖。
同步换行与随后成功的 provider 收口必须属于同一个 Enter history boundary；
Undo 不能暴露只撤掉 marker、却保留临时 `\n\n` 的中间态。
正文前、正文中与正文末尾的 Enter 都保留原文本并生成同层下一项；
只有新提交的换行 range 直接接触 provider-confirmed item boundary 时才续写；
caret 已在列表后的独立空段落时继续产生普通段落；
不能跨过已有 `Parbreak` 回连上一列表项。
显式有序 marker 同时重排当前列表块的后续编号。
列表正文以独立的 `[ ]` 或 `[x]` 文本节点开头时，下一项固定写入未勾选的 `- [ ] `；
正文中间、没有后续分隔空格或其它方括号文本仍按普通列表续写。
空 list/enum/term item 再 Enter 由同一 provider 退化：
有缩进时先退一级且 caret 保留在退级后的空项，根级时才删除 marker 并退出列表；
不能在 renderer 检查行首 marker、换行数量或反斜杠形状。

Source、Lens 与 Preamble 的 Tab/Shift+Tab 只在实际按键时固定 exact source range，
并请求 AST-confirmed list plan，不为每次输入预解析整篇 source；
provider 明确判定不是 list 时执行等价的 Monaco Tab/line indent。四个编辑 surface 都支持 `Cmd/Ctrl+[`、`Cmd/Ctrl+]` 这一通用 source-line 操作：
它缩进或反缩进当前 source 行/选中行，不要求当前位置属于 list；provider 仅在 AST 证明受影响范围属于显式有序列表时追加当前列表树的编号归一化。
Tab 的 list 层级语义与通用行缩进是两个独立命令，不能因为共享快捷键实现而把普通代码行误判成 list。结构缩进、反缩进和 Alt/Option 行重排只重排受影响的显式有序列表树，不能漏改同一列表的后续编号，也不能改动其它列表块。
Document 的 `Cmd/Ctrl+Enter` 在当前源码行末按持久化 Enter 偏好插入 `\n\n` 或 `\n`，
`Shift+Cmd/Ctrl+Enter` 固定插入 `\n`；
两者都作为一次 source/history edit 把 caret 移到插入范围末端，
不请求 provider，也不续写 list marker。
Source、Lens 与 Preamble 保留 Monaco editing surface 的原生 line-below 和 line-above 命令。
`Shift+Cmd/Ctrl+Enter` 不再插入分页符。
Page Break 从新行的 Quick Insert 明确选择，
写入 `#pagebreak()` 与后续可达新行。

## Typst Marker 策略

前端按键只产生 intent，最终 context 由 Typst/Tinymist provider 确认。

| 输入 | 默认 Document 行为 |
| --- | --- |
| `=`, `-`, `+`, `/` | heading/list/enum/term 的直接写作结构，自动维护必要空格，不开 lens |
| `*`, `_` | collapsed caret 先写安全的 `\*`/`\_`；provider 确认完整 pair 后提升为 strong/emph；选区切换 style |
| inline backtick | collapsed caret 先写安全的 `` \` ``；完整 inline raw 经 provider 提升，不开 lens |
| fenced raw/code | 连续 3+ backticks 与可选语言 tag 在 Enter 时由 provider 生成完整 raw block 和内部 caret；已有 block 进入 code surface |
| `$` | 自动 math lens，初始 `$|$` |
| `#` | 自动 code/script lens，初始 `#|` |
| `@` | 自动 reference/citation lens，使用 completion |
| attachable `<` | label lens/chip；普通文本 `<` 是字面输入 |
| `//`, `/*` | provider 确认后进入 invisible Lens；若属于 leading prefix 则进入 Preamble Area |
| `\` | 先同步写成 `\\`；下一字符到达后由 provider 收口为对应 escape 或 linebreak |

非折叠 selection 输入 `*`、`_`、backtick、`\`、`#` 或 `$` 时，
若 provider 证明 selection 是 inline raw content，则保持用户输入的 exact 字符，不添加可见转义。
backtick 或换行会把完整 provider-confirmed raw range 交给 Lens，
避免 canonical source 暂时形成非法 raw；其它字符仍经过 selection replacement gate。

Escape 抑制 marker，例如 `\#`、`\$`、`\*`、`\_`、`\@`、`\<`。Identifier 内合法的 `_`、`-` 不能误触发 emph/list。

Heading/list/strong/emph/raw 的完整 typing-attribute UX 需要 provider source context 与真实 fixture。
Document 对 collapsed `*`、`_`、backtick 只同步编码为安全字面 source，并记录 exact 输入字符/range；
provider 把未转义候选重新放回完整 source 后，只有 Typst AST 证明 exact non-empty pair 且 opening 后不是空白时才提升为 structure。
编译反馈可能在 provider plan 返回前把这段 exact source 重分类为完整 selection；
只要 file、snapshot、range 和 source bytes 全部仍由同一 progressive session 持有，该 selection 与末尾 collapsed caret 一样允许原子收口，
不能把合法 plan 当成失焦丢弃。未闭合、无效或处于 raw/code 等非-markup context 的候选保持字面输入。
三反引号语言 header 的 Enter 也必须由完整 Raw AST 证明后一次生成 opening、内部空行和 closing delimiter。
Renderer 不扫描已有 source 来寻找 delimiter，也不能因为 provider pending 而阻塞随后字符、IME commit 或 Backspace；
过期 plan 必须由 session identity 和 exact source snapshot 丢弃。

当 caret 或 selection 位于 provider 确认的 strong、emph 或 inline raw pair 内，
Document 可以使用 preview-only inline source projection 把真实 marker 放回同一条 Typst 排版流。
Provider 必须同时返回可空的 marker projection strategy；
renderer 不能只按 pair kind 或 delimiter 推断。
`escapedMarkup` 只允许用于 Typst parser 证明处于 `Markup` mode 的 pair。
Code mode 的 inline `Raw` 仍返回 pair/content ranges 以支持 caret、selection、输入与 Lens，
但不授权反斜杠 marker projection；方向键与点击继续使用 canonical compile 的真实反馈。
例如 canonical `*strong*` 的 compile-only source 可为 `\**strong*\*`：
每个 canonical marker 被 source-backed segment 替换；
其中 escaped marker range 是 canonical marker 的可见、可编辑身份，
额外 delimiter 只维持 strong 样式，不能拥有 caret、selection 或 clipboard 身份。
Canonical source、history、Monaco、clipboard 与磁盘始终保持 `*strong*`；
marker 不能由 DOM overlay、SVG text 或独立绝对定位字符伪造。
Projection marker 的 caret geometry 必须来自 escaped marker 的真实编译 text glyph，
不能回退到祖先 element 的边界或高度。
Projection 绑定 exact file、source revision 与 provider pair/content ranges；
激活与清除 projection 不进入 history；pair 内普通 edit 用 repository 的 exact source changes 重基。
Projection query 或 compile 失败时必须原子退回 canonical compile，保留原 source-backed caret/selection，
不能发布 compile error、清空反馈或把失败 workspace 写入 canonical source/history。
Caret 或 selection 离开全部 active pair、Escape 或 stale identity 时清除 projection，
并恢复 canonical source 的普通编译显示。
IME preedit 暂停 projection 但保存其 identity；
cancel 原样恢复，commit 与 canonical edit 同步重基，不能闪过一次隐藏 marker 的 canonical preview。

单个 `\` 同样先同步编码为 `\\`，因此等待 provider 时仍是合法、可撤销的字面反斜杠。
下一字符、空格或换行到达后，provider 只在 Typst AST 把候选识别为 `Escape` 或 `Linebreak` 时收口成一个前导反斜杠；raw/code 等其它 context 保留实际输入。
整个渐进输入与 provider 收口属于同一个 Monaco typing undo group。

空行 `=` 只有在 Typst AST 确认 `HeadingMarker` 时才返回 `= |`；
在空 heading slot 再输入 `=` 时，provider 用 AST-confirmed expanded edit range 把 `= =` 收口成 `== |`，后续层级同理。
以空行 `/` 为例，provider 只有在 Typst AST 确认它是未完成 `TermMarker` 时才返回 `/ :` 及中间 editable slot。按键始终先同步进入 canonical source；
重复的 planned marker 可以开始一个更新的 provider transaction，普通连续文本则 rebase 到 provider slot，再以一次 Monaco typing edit 收口。
查询不得阻塞、覆盖或丢弃输入，renderer 也不得自行检查行首、空白形状或 marker 语法。

## Placeholder Anchor

Placeholder 只为“合法但无 rendered text”的位置提供真实布局 anchor。

流程:

1. compile request 捕获 exact canonical revision 与 collapsed caret；
2. provider 从同一个 compiled mapping snapshot 返回 canonical frame 与该 caret 的 target；
3. target 存在时直接显示 canonical frame；
4. target 为空且已排除 visible structure、invisible source 与 coarse target 时，保留旧的成功 DOM；
5. 在 compile-only source 中插入可布局字符或结构，并用真实 Typst 编译 anchor geometry；
6. 稳定 anchor frame 到达后一次替换 DOM，UI 把 caret 映射回原 canonical offset；
7. 用户输入后丢弃 anchor，重新解析真实内容。

约束:

- anchor 不进入 source、workspace file、history、Monaco、clipboard 或 persistence；
- anchor source range 与 canonical range 必须有显式映射；
- anchor 不能改变 lens replacement range；
- anchor projection 与 composition/edit session 使用独立 identity；
  composition 开始时把 active anchor 暂存到 session，并清除 active anchor owner；
  cancel 恢复 exact anchor，commit 清除它；
  真实 preedit/draft text 能提供 glyph 时只显示 composition feedback；
- canonical target 与 frame 必须来自同一 snapshot；不得在 frame 返回后另发查询来决定是否显示；
- provider 已确认无 target 的 canonical frame 不能先写入 DOM，再由 anchor frame 修正布局；
- compile 失败必须暴露为 target/anchor bug。

当前真实 Typst 验证表明 NBSP 能为 heading/list/term slot 产生 span，
而字面 ZWS 在这些 marker slot 不稳定。
除非新的真实测试推翻该结论，统一 anchor 继续使用 NBSP；ZWS 不作为默认替代。
普通空行与复杂 slot 可以使用不同 compile-only 表达，但不能靠前端特判函数名。

多个空行或连续空格的 source 状态由轻量 whitespace hint 表达，不把 anchor 本身显示给用户。

## Source Lens Lifecycle

### 打开

Lens 创建时固定:

- target file；
- original source；
- exact insertion/replacement range；
- original Document feedback 与 return target；
- trigger kind；
- initial lens text/selection。

Trigger lens 的 `$`、`#`、`@`、`<label>` 不先写 committed 或 pending source。它们只进入 lens-local draft。
只有实际创建 Lens/anchor session 才消费按键；selection 等未接管状态继续执行普通 source replacement。
Anchor compile 明确失败时，exact caret/range 上的触发字符按普通原子 source edit 提交，不能吞输入。

Replacement range 在 lens 生命周期内不可由 placeholder、selection boxes、line boundary 或重新渲染结果推断。Collapsed caret 是零长度插入；
非折叠 selection 才是替换。若 lens 吞掉相邻换行，根因是 range/state 错误，禁止通过“遇到标题补换行”之类特殊字符串逻辑修复。

### Preview

Lens text 变化生成完整 workspace draft，走真实 compile queue:

- 同一时刻只有一个 foreground compile-input owner。Lens 第一次 draft edit 必须原子接管并关闭用于触发定位的 anchor/composition；
  禁止让 stale anchor 在 workspace 派生阶段覆盖 Lens draft；
- 每个有变化的 Lens draft 在 preview 前先请求 Typst-aware `SourceEditPlan`。
  Plan 以 exact canonical file/range 和完整 candidate replacement 为输入；
  provider 可以证明 open-ended identifier、field access 或 reference 会吞并或附着右侧源码；
  math identifier 遵守同一语义；
  也可以证明文件末尾缺少安全退出位。这两种情况返回 trailing separator。
  前端不能按 `#val`、函数名或 regex 推断任意用户源码的分隔方式。
  Planner 使用 single-flight + latest-pending：
  Lens 文本与 Monaco 输入同步更新，旧 plan 可以丢弃，但不能阻塞、覆盖或吞掉新输入；
  同一 session/language version 的重复 finish 不得再次排队；
  exact plan replacement 必须同时用于 draft compile 和最终 atomic commit。
  Symbol Picker 在 markup 中明确生成 `#sym.name;`，其它 mode 保持各自语法；
  在 Lens 内先用 exact draft document 向 Tinymist 查询 mode；
  再作为一次 Lens-local Monaco edit 写入当前 selection；
  随后由正常 Lens draft/plan/preview 管线处理。
  工具不得绕过 Lens 直接写 canonical source，也不得改写用户已有的空白、换行或分号风格；

- 成功: 更新匹配 unique session identity 的 transient preview，但不推进 canonical revision/history；
  相同 file/range/value 重新打开也必须是新 session，旧 compile/callback/Monaco history 不得复用；
- 失败: 保留最近成功 preview，显示轻量错误；
- pending: 可以继续编辑，但不能确认当前 draft；离开请求等待这个 exact draft 的结果。旧结果只用于显示，不能用于当前确认、mapping/navigation。

Source Monaco 仍显示 committed source，不显示 lens draft。

Lens 不覆盖 Monaco 对当前平台 native editing context 的选择；
它与 Source、Preamble 使用同一输入通道，使 selection replacement、IME 与快速连续输入保持同步。

Lens 的测量态只是布局过程，不能成为 Document 自动滚动目标。完成 viewport-aware 布局前保持当前 selection/caret 的滚动位置；
完成后才允许使用 Lens 的真实 rect 做最小 reveal，不能因初始测量坐标位于 Typst page 顶部而把视口拉回页首。

### 确认与取消

- Enter 或 check: 只有 exact current session/file/range/value/revision 的 draft 已成功编译时才可用；
  确认后同步 commit；
  commit 的 canonical WorkspaceEdit 必须记录 replacement 前后的 selection，
  使一次 Undo 恢复 Lens 打开前的 caret/selection，一次 Redo 恢复 commit 后的 caret/selection；
  pending 或失败时保持 Lens，不写 canonical source/history；
- Escape 或 x: 丢弃 session-local draft/transient preview；canonical source/history 从未改变。
  即使焦点已离开 Lens Monaco，只要 Lens 仍持有 session；
  Document 收到的 Escape 也必须取消该 session；
- 空 Lens 中 Backspace 表示从左边界 finish，与边界 Left 走同一生命周期：
  exact 空 draft 已成功则确认删除，已失败则取消，pending 则等待；
  非空时正常删除。只有 Escape/x 无条件取消；
- owned tool/popover focus 不触发 finish；
  其不可聚焦区域的 pointerdown 即使产生 `relatedTarget = null`，也仍属于 Lens interaction。
  工具持有键盘焦点时继续显示 Monaco 当前 caret/selection；
  caret 保持闪烁但不建立第二个输入 owner；
  工具关闭后把 focus 还给原 Lens Monaco 和当前 local selection。
  外部点击或边界方向键请求 finish：exact draft 已成功则 commit，已失败则 cancel；
  仍 pending 则等待同一 draft 的编译结果后 commit/cancel。
  等待期间再次点击 Lens 和 owned tool 之外的 Document 时，视为明确放弃 pending draft；
  先同步取消 Lens，再处理这次 pointer intent。
  显式 Escape/x 始终 cancel；
- cancel 后保留当前 last-successful preview 作为 stale artifact，并保持 `renderGeneration` 单调递增；
  canonical source 的恢复 compile 完成前禁止用该 artifact mapping；
  不能把状态身份倒退到旧 preview，或要求切换 Split 来重建 Document。

Monaco suggest 可见时，Enter 先接受 completion，不提交 lens。关闭 lens 前清理 suggest、hover 和 overflow widgets，避免残留遮挡 Document。

Symbol rename 只从 Source 或 Lens 的源码 caret 发起，Document/Sidebar 不提供猜测式 rename。F2 必须在可 rename 的 identifier 上显示带当前名称的输入框；
Enter 确认、Escape 取消，Tinymist 未同步、caret 不可 rename 或 WorkspaceEdit 无效时显示明确 rejection，不能静默无响应。
外置 Monaco overflow host 必须把 rename 输入框的确认/取消命令路由回所属 editor，并在 Lens 中作为 owned focus，不能被 Lens finish 生命周期抢走。
Source 直接应用 Tinymist WorkspaceEdit；
Lens rename 把 exact current draft 与 Tinymist 返回的当前文件/跨文件 text edits 合成为一次 canonical workspace transaction，成功后关闭 Lens，
单次 Undo 撤销全部定义与引用。重叠 edit、resource operation、stale session 或未包含当前 symbol edit 时拒绝执行，不能只改 Lens 内名称而静默丢掉外部引用。

Document、Source 与 Lens 的显式格式化复用 Tinymist 的 typstyle provider：
整篇使用 VS Code 的 Shift+Alt/Option+F，selection 使用 Cmd/Ctrl+K、Cmd/Ctrl+F。
Source 调用 document/range formatting；
Lens 只对 exact draft range 调用 range formatting 并拒绝范围外 edits。
格式化作为 Monaco edit 应用，让 Monaco 的 minimal edits、tracked selection、scroll state 与 history 保持 caret/selection；
不得通过格式化前后字符串搜索猜测光标。
Document 格式化当前 source-backed selection 所属文件；没有选区时使用 main，
不能误用 Split 中另一个 active file。
请求固定 canonical repository revision 与选区，经 Monaco minimal edits 映射光标、
共享换行策略保留 LF/CRLF，再由真实 provider 验证候选 workspace。
成功后作为一次 canonical transaction 提交，支持一次 Undo/Redo；
期间输入、选区迁移、切换 workspace 或进入 Lens、Preamble、IME 时拒绝迟到结果。

### 离开

普通方向键先在 lens 中移动。Caret/selection 已到边界并继续向外时:

1. 按上述 finish 规则等待或结束当前 draft；失败时取消，不能把不可编译 draft 写进 canonical source；
2. 从原 target 对应边界和方向请求相邻 Document target；
3. invisible lens 从 invisible range 外侧开始，避免重开同一 target；
4. Enter、Escape 或未显式指定方向的退出同样从 invisible/coarse range 右侧继续；
   若该边界已经是文件末尾，则通过 canonical source command 在下方插入新行，保证退出后始终存在可达编辑位；
5. 若新 source 尚无成功 mapping，保持 source-backed selection 与 last-successful preview，不使用旧 geometry 猜相邻 target。

Lens UI 规格见 `product-design.md`。

## Preamble Area

Document 只为一个连续的 leading prefix 提供内嵌源码面。Leading prefix 的 provider 定义是当前
主文件 `[0, firstVisualOrCoarseTarget.start)`；若整篇没有 visible/coarse target，则范围到文件末尾。
Leading comments、空白与 invisible semantic nodes 都属于该连续范围，不能因空行分段，
也不能在第一个 visible/coarse target 之后继续收集 invisible source。

Preamble 边界必须由 exact canonical snapshot 上的 Typst/Tinymist syntax、semantic target 与真实
compiled mapping 得出。前端不能扫描 `set/show/let/import` 名称、行首、括号、注释或空白来猜
leading prefix。普通 `DocumentTarget.kind === invisibleSource` 仍只回答单次导航 target；
Preamble 使用独立 provider query 返回完整 source range。

Preamble 会话持有隔离的 full-file Monaco model。Leading range 可见且可编辑，suffix 只作为完整
Typst/LSP 上下文存在，并被隐藏和保护。会话期间 canonical repository model、source revision 与
workspace history 始终不变；普通输入、IME、paste、source command、format、symbol 和视觉工具
只修改 local model，并使用 local undo/redo。React 只同步规范化 selection bounds；同一 bounds
不得重新调用 `setSelection`，因此向左或向上拖选仍由 Monaco 保留真实 anchor/head 方向。
Preamble 光标与选区按当前 session 的完整 draft 和可编辑 leading range 校验，
不能使用未提交原文的长度拒绝新增内容中的位置。选区移动同步 draft 反馈，但不增加编译 revision。

Preamble 会话在 DOM 挂载前就创建并持有 local Monaco model；
Document 导航切换 owner 后，已接受的排队文本与 IME commit 必须转交这个 model，
不能继续调用拒绝 Preamble 编辑的 canonical Document command。
挂载编辑面复用同一个 model 与 local undo history，关闭会话时释放 model。
进入或重新激活 Preamble 时，创建 Monaco、恢复选区与聚焦必须在同一次布局提交内完成；
不能等后续 passive effect 才交接原生输入焦点。
Monaco 的退出按键与 Document 焦点恢复必须在同一次同步界面更新中完成；
等待编译后结束会话也在布局提交中交接，不能留下焦点落到 body 的输入空窗。
Document input bridge 的挂载不依赖 caret mapping 是否已经返回；
映射缺失时仍接收 canonical target 的输入，只暂停真实 caret 位置的呈现。

每个 content change 生成带 session/draft identity 的完整 compile-only workspace；compile 可以
coalesce，但不能阻塞、吞掉或重排本地输入。中文 IME preedit 保留在 Monaco，composition end 才
发布一次 draft。当前 draft 成功编译后成为该会话的 `lastSuccessful`；失败时继续显示最近成功
preview，并允许用户修复 local source。

Right、Down、再次 toggle、点击 Document 或工具正常关闭都请求 finish。当前 draft pending 时等待
它的 exact 结果；成功时选择当前 draft，失败时选择 `lastSuccessful`。若选择结果不同于原文，
只用一次 canonical WorkspaceEdit 替换原 leading range，并形成一个 undo element；若仍是原文，
不产生 history。Escape 丢弃整个会话和 local history，不提交 `lastSuccessful`。

Preamble ownership 不能覆盖 Document target semantics。落在 leading range 内的 provider-backed
text caret 仍是普通 Document 文本编辑；visible structure 仍先显示完整 Document selection。
只有该范围内原本要进入 Lens 的 invisible/coarse target，或用户对完整 structure selection 请求
source edit 时，才改为展开 Preamble。分流同时依据 provider target kind 与完整 target range，
不能只因 candidate offset 落入 leading range 就截走 text 或 structure selection。

折叠 caret 严格位于已有 leading prefix 内部时，`#`、`$`、`@` 等 Lens trigger 由同一个
source-edit surface resolver 把初始 replacement 与相对 selection 写入 Preamble local draft。
若文件没有 Preamble 内容，或 caret 精确位于 `prefix.end` 的正文边界，resolver 必须拒绝接管，
让 Document 打开对应局部 Lens；`$` 得到 `$|$`。该规则不能检查触发字符，
也不能吞掉输入或提前写 canonical source/history。

从第一个 Document target 按 Left/Up 且 provider 解析到 Preamble-owned invisible/coarse target 时，
先保留当前 Document selection，并显示不抢焦点的确认提示；用户确认后，Preamble Area 才展开并
聚焦请求的准确 source offset。第一条 source 行按 Up 也先提示，显式命令仍可直接打开。
“自动进入 Preamble”偏好默认关闭；开启后，上述 provider-owned 自动定位直接展开 Preamble，
但不得接管 prefix 末端的正文 boundary，也不得按输入字符判断 ownership。
提示期间继续输入或开始 IME composition 会取消导航请求，并在原 Document selection 编辑；
不能把输入当成确认。
Provider 已返回的真实 leading blank range 遵循相同提示规则。若非空文件的 range 为 `[0, 0)`，
确认后只在 local draft 中加入当前 Monaco EOL 作为临时 leading line；
未输入退出时原文和 history 从未改变。
未修改的会话直接返回 canonical Document，不等待临时 leading line 的 preview 编译。

在 Preamble 末端按 Right，或在最后一行按 Down，从 canonical leading boundary 恢复正常 Document
target resolution。编辑权交回 Document 后必须保留原始方向并立即发起 target resolution；
Monaco completion 可见时，Down 先交给 suggestion widget。
跨界结果仍由 provider 决定为 caret、structure selection、Preamble/Lens 或 anchor，不能出现无
feedback 的状态。“显示 → 显示/隐藏前导源码区”与 `Cmd/Ctrl+P` 使用同一个 renderer command。
点击 Preamble 内部不能被 Document input bridge 抢焦点。

Preamble Area 使用 Source 行号 gutter、full-file Source LSP 与自适应内容高度。普通 Document 中
不显示自身滚动条，并最小滚动外层 Document 使 caret 可见；Slides Mode 中高度最多占可用高度
一半，超出后由 Preamble Monaco 垂直滚动。文件切换、canonical revision 或 provider ownership
变化时旧 session 必须取消，不能把上一文件的 range 或 draft 复用到当前文件。

纯文本工具结果可以写 local draft。图片和其它 resource 操作在 Preamble 尚未拥有可撤销的
source/resource 联合 draft 前必须要求先 finish；显式 rich paste 或 Import Content 可保留文本和
alt，但不能在 Preamble 会话中下载或提交 workspace resource。

文件中段、页间与 suffix 的 invisible source 不建立 Preamble Area，统一沿用 Lens。
未来若重新引入其它内嵌源码面，必须有独立 provider ownership 证据与产品需求，
不能从 leading prefix 推广出启发式 segments。

## Source 与 Split

Source 获焦时是自由文本编辑器:

- 普通 Monaco caret、selection、IME 与原生词段/delete undo/redo 体验；
  stable canonical model 的 undo service 就是唯一 text history，editor command router 只负责按 active owner/resource 分发；
- 可以暂时不可编译；
- 不自动 structure selection；
- 不自动打开 Document lens；
- 不插入 Document placeholder。

Document preview 可以被动镜像 Source caret/range。镜像失败不阻塞 Source。

Split 右侧 Document 获焦时，完整使用本文件规则。模式判断必须基于 active editing surface，而不是简单 `mode === 'document'`。

Slides Mode 只把现有 Document view 限定为当前真实物理页。
当前页仍使用同一 compiled mapping、target、input bridge、selection、Lens 与 pointer 状态机；
不能改用图片、替代 DOM、可见文字匹配或页面特例。
反馈首次出现或实际移动到另一页时切换页面；
控制条改变页面而 source-backed feedback identity 未变化时保持用户选择的页面。
正文键盘事件不得被控制条的 Presenter 风格快捷键接管。
Slides 主舞台的垂直 wheel gesture 经过位移阈值后切换一张 physical page；
同一手势的 momentum tail 不能继续翻页；
尾部衰减后的新 input impulse 立即开始下一次手势，不能要求用户等待 tail 完全静止；
横向滚动、缩放与可编辑控件不进入翻页状态机。
Preview zoom 是 renderer-local viewport state，不写 canonical source 或 history。
触控板 pinch 与 Ctrl/Cmd+wheel 沿 Tinymist 的 10%–1000% 离散倍率调整真实 stack layout。
细碎 delta 先累计到 Tinymist 同一阈值，每跨过一次阈值至多改变一个倍率；
每个真实变更恢复手势点下的 normalized document anchor。
Document 使用外层 viewport，Slides 使用主舞台 viewport。
因此 page overlay、caret、selection、pointer mapping 和拖拽自动滚动共享缩放后的 geometry。
Reset 只在倍率不是 100% 时存在于页面顶部 contextual chrome；
点击后用当前 viewport 中心作为恢复锚点，不能进入 Slides 底部控制条。
控制条获得焦点后，即使连续翻页抵达首尾边界也必须保持键盘控制权，
反向翻页不能要求重新点击。

Slides filmstrip 是既有 Outline 工具在 Slides Mode 中的内容变体，
与主区共享同一个 page controller；不能增加平行的 sidebar primary view。
进入时暂存当前工具并激活 Outline，退出时恢复原工具状态。
Outline 标题栏允许切换大纲与缩略图；Document/Slides 各有 nullable 偏好。
`null` 使用 Document 大纲、Slides 缩略图的模式默认值，显式偏好只由用户操作写入。
filmstrip 使用一个 sidebar-scoped observer 判断 viewport 邻域。
renderer 从当前成功 incremental render session 按 physical page 直接生成 PNG；
不能把完整 SVG 复制到每页、从 long image 裁切、挂载全部页面 DOM 或触发第二次编译。
active page 与 viewport 邻域提出 demand；分辨率量化到 48/72/96/120 PPI，缓存最多保留 24 页。
每页沿用真实 page size，因此同一文档允许混合宽高比，不能假定 deck 全部页面同尺寸。
同一文档内已经取得的较高 PPI 不因细小侧栏 resize 降级或 cache miss。
普通内容 revision 可以短暂 debounce；结构 edit 必须先同步更新卡片身份、顺序和宽高比，
再从匹配的新成功 artifact 优先生成可见页 PNG。
canonical edit 等待或编译失败时保留上一份成功缩略图；
只有 document/revision identity 一致的页面结果可以替换它。
preview-only anchor 或 inline-markup revision 不改变 canonical source identity，
不得使已就绪的 canonical deck inspection 失效或重复请求 provider。
filmstrip 是单选 listbox：active physical page 是唯一 tab stop，方向键移动页面和焦点；
Document feedback 可更新 active physical page；filmstrip 发生手动滚动后，迟到反馈只更新选中态，
不能立即把用户正在浏览的 viewport 拉回旧 active page。
Touying 一级 Heading 由 compiled element 标为 section，filmstrip 只消费这个 provider role；
不能检查源码行首或标题字符串。
`Option/Alt + ↑/↓` 只请求 provider-backed logical-slide reorder；
`⌘/Ctrl + D`、Delete/Backspace 分别请求 duplicate 与 delete，`Shift + F10` 打开当前页菜单。
每项结构操作是否可用由 provider 对同一 revision 实际生成计划的能力位决定；
缺少 source range 或计划失败只禁用该操作，不能让整个 deck inspection 失败。
pointer drag 也只请求同一个 provider move；目标中线决定 before/after，
filmstrip 边缘自动滚动只改变 viewport，不能在 dragover 中编辑 canonical source。
菜单支持按可见标题键入定位。
菜单关闭后焦点返回原缩略图或新建按钮，不能落到 Document body 或消失。
激活 physical page 时，renderer 使用 logical slide 的 provider `entryCaret` 导航源码。
该导航被动投影右侧 caret，不转移 DOM focus；filmstrip 必须能继续接收下一次方向键。
Heading owner 的入口位于页体末尾；content-call owner 位于 content body 末尾；空 body 使用
preview-only placeholder anchor 把 caret 显示在括号内，不能改写 canonical source。
所有只为导航建立的 placeholder anchor 继承当前 canonical artifact 的 physical page 数。
方向键 anchor 改变页数时，先恢复上一处可见 caret；下一次同方向移动从被拒绝的 source range
继续经过统一 target pipeline，不能困在同一空白边界或让 caret 消失。
缩略图入口的页数保护不恢复旧 caret，只保留用户刚激活的 physical page；
连续缩略图导航采用 latest-wins，请求过期后不得提交 target、selection boxes 或焦点。
列表末尾的新建按钮属于滚动内容，不占用固定底栏。
它使用最后一个 provider-owned logical slide 作为 insertion index；
右键「在此页后新建」使用所选 logical slide，不能复用当前 physical page 或 caret 的隐式位置。
所有新建与右键菜单以实际触发点的 viewport rect 定位，并在 viewport 内夹紧或翻转；
结构 insertion index 与视觉 anchor 分离，滚动不能把菜单送到默认角落。
菜单必须脱离 Outline panel 的局部 stacking context，
并把底部 sidebar tool dock 顶边作为可见区域下界；任何菜单项都不能被 dock 或 overflow 裁掉。
Slides provider 明确区分 logical slide、subslide/overlay 与 physical PDF page 三层身份。
Touying logical slide 以编译产物中的 `touying-new-slide` 边界分组；
Polylux 优先使用 PDFPC logical-slide metadata。
PDFPC `Overlay` 或 Touying subslide metadata 决定动画步骤；同一步自然溢出的后续 physical pages
继承最近的 compiled overlay identity，不能因页数增加而伪造 subslide。
renderer 为同一 overlay 内的多张 physical pages 计算独立 natural-overflow 序号，
只用于 filmstrip 提示，不参与 logical slide 或 subslide identity。
PDFPC 缺失或不完整时不得报错：provider 按现有 compiled marker 降级；
完全无 deck metadata 时仍可按 physical page 浏览，降级结果不能获得未经证明的结构动作。
标题和 source owner 来自真实 Heading 元素与 provider coverage。
Touying native source slot 由 Typst AST owner 建立：一级/二级 Heading 开始新的 native family；
compiled `#pagebreak()` 或 `---` 建立延续前一 subsection 的 divided-slide slot；
compiled call wrapper 拥有自己的 slot。renderer 不重建这些边界。
若 Touying show rule 让尾部分隔页的 source coverage 同时出现在更早页面，provider 可以在同一
compiled logical group 与 native heading family 内使用最后一次 compiled occurrence 收口 owner；
不能仅因缺少 exclusive page range 而禁用 continuation 的结构操作。

custom slide constructor discovery 分两段：
renderer 在隔离的同目录临时 LSP document 中请求函数 completion；
provider 用 Typst AST 保留 completion 中的 content body 调用；
对只提供参数调用的 function completion，AST 只提取 callee，再构造 content-body compile probe。
custom constructor 的产品发现范围只包括 callee 名称以 `slide` 结尾的函数；
后缀只缩小候选集合，不能证明该函数拥有 slide 语义。
任何 probe 都必须再由私有 Tinymist session 真实编译。
只有插入后恰好多出一个 logical slide，且原有 logical slide 的 role、title、subslide 与 notes
语义保持不变时，候选才进入菜单。
若同一 callee 的零参数与 content-body probe 都成立，content body 还必须有新增页内的真实 rendered
mapping 才能优先；ignored placeholder 不能仅凭编译成功成为插入形式。
新增 logical slide 可以包含任意数量的 subslides 与自然溢出 physical pages；
构造器证明不能要求“只新增一张物理页”，也不能比较无关的 physical page count。
候选按批次探测；编译诊断精确剔除其 source range 内的失败候选，
compiled owner 批量淘汰普通内容函数，
仅对仍无法证明的分组二分收敛。
不能把 `slide` 后缀、源码括号或 completion detail 当成结构证明。
临时 document、probe source 与 placeholder 不进入 workspace、history、Monaco、clipboard 或 user file。
同一 document revision 与 insertion point 的 discovery 必须 single-flight；
结果 cache 只活在当前 revision，revision 变化时清理，不能沿编辑历史无限累积。
Slides inspection 就绪后立即预取 deck 末尾 insertion point 的 discovery；
底部菜单复用这份在途请求或缓存，右键菜单为所选 insertion point 建立独立请求。
请求最多等待 5 秒；超时、revision 变化或菜单切换位置后，迟到结果不能覆盖当前状态。
菜单必须直接呈现 workspace 中与 insertion point 匹配的 discovery state，
不能把 loading 与 items 复制进只在打开时初始化的局部快照。

新建、复制、删除、重排、新增动画步骤和 speaker-note 修改，
必须先生成精确 `SourceCommandPlan`，再对候选 workspace 做真实编译。
验证失败时 canonical source、history 与 last-successful preview 都不改变。
重排移动完整 logical-slide owner，包括唯一归属的 speaker note，
并保留 owner 之间的原始源码间隙；
renderer 在候选 inspection 中按 logical identity 重定位操作前 active physical page，
并保留其组内物理页序号；
这个结构操作意图优先于同一 Heading 映射到 outline 页的歧义反馈。
外部 transition 的 range mapping 同时命中 outline 与正文时，
renderer 选择最大 physical page index 作为 page-focus identity；
selection boxes 仍完整显示，不能把这个展示策略伪装成新的 source target。
pointer、键盘和菜单动作把被操作 physical page 作为显式 focus identity；
若普通 rendered feedback 已漂移到相邻页，仍回到被操作 logical slide 的合法页。
一次只允许一个 slide structure action 在途，
成功后作为一次 canonical history edit，可由 Undo 恢复。
复制作用于完整 logical-slide owner，必须保留该页全部 subslides、自然溢出页语义与 notes；
不能把复制当前 physical page 当作复制幻灯片。
新增动画步骤是独立操作。provider 只在 AST 证明 implicit level-2 Heading owner，
或唯一直接 content-body owner 时开放；callback closure、section、零参数 title slide、多 content body
与歧义 owner 保持禁用。
Touying 与 Polylux adapter 分别生成其原生 reveal boundary，renderer 编译并重新 inspection 候选；
只有 logical slide 数量不变且目标 `subslideCount` 恰好增加一时才提交。
新增 physical overflow page 但 subslide 数不变不满足此后验条件。
speaker note 的显示文本来自 PDFPC metadata；
可编辑 source range 只能来自唯一的 AST/provider owner，
不能用 note 文本、`speaker-note` 名称或 bracket scan 回找。
同一 logical slide 只有一个 metadata note 和唯一 editable owner 时，provider 把它投影到该组全部
subslides 与 natural-overflow pages；任一物理页保存时仍只修改这一份 source owner。
多 note 或其它歧义结构只读，并继续通过 Lens/Split 可达。
当前页没有 note 时不挂载空白 note panel；底部控制条拥有独立的 create 与 visibility toggle。
create 只在 provider 已证明当前 logical slide owner 时可用，并作为 compile-validated source plan 提交。
未保存的单页 note draft 可以跨 physical-page navigation 保留；owner identity 改变时不能把旧 draft 套到新页。

## IME

IME 是带 unique session identity 和 target file 的独立 transient state:

1. focused input bridge 跟随 provider-backed caret；
2. composition start 保存 original range/source；
3. preedit 文本进入 rollback-only compile draft，可实时渲染并显示 composing 样式；
4. composing 期间暂停普通 keydown 命令、selection remap 和重复 input commit；
5. composition end/input fallback 只提交最终文本一次；
6. 紧接着的普通字符、数字、空格或 Enter 正常处理，不被去重逻辑吞掉。

候选窗必须出现在当前 caret 附近。Input bridge 不能固定在左上角，也不能缩成平台无法定位的无尺寸控件。
正文 IME 的每次非空 `compositionupdate` 都必须同步更新 compile draft；不能只等待浏览器按分词批次发出的 `input` 事件。
界面反馈来自真实 Typst draft preview，不增加浮动 preedit、DOM 文本替身或其它假 Document projection。

Anchor active、lens active、Split-right Document 和慢编译期间都要覆盖中文 IME。
任何修改 input bridge、focus、compile queue、placeholder、Monaco 或 lens 的工作，都必须跑 IME regression。

## History 与 Undo

- Document 普通输入对齐 Monaco 的 text/first-space/consecutive-space boundary；`abc def` 先撤销 ` def` 再撤销 `abc`，不能逐字撤销；
- 连续 Backspace 与连续 Delete 分别合并；合并结果不能取决于期间发生了几次 compile；
- caret/selection move、操作方向变化、Enter、paste、结构动作、lens commit、IME commit 与 tool edit 关闭当前输入 batch；
- Enter、结构创建/删除、lens commit、paste 与 IME commit 是明确边界；
- preview draft、placeholder、composition preedit 和 lens cancel 不产生 transaction；
- lens commit 的 undo element 必须携带 before/after selection；
  Undo/Redo 分别恢复 commit 前后的 exact caret/selection；
- Source/Lens Monaco composition 的 undo grouping、cancel/no-op 与 redo branch 语义由 pinned Monaco 真实窗口 characterization 固定；
  Tylina 不额外 push boundary、restore snapshot 或修改 private stack arrays；
- Trigger Lens 在 Monaco 挂载前接收的 session-local 输入，挂载时通过公开 Monaco edit API 建立本地 undo element；
  不能把最终 value 直接设为无历史的 model baseline；
- compile pending 或 failed 时，已接受的 canonical edit 仍必须立即可 undo 与 autosave；
- Undo/redo 后重新使用 provider 解析 target，不复用旧 rendered geometry；
- Source 与 Document 对同一 canonical file 共享 stable Monaco model/undo service，不再并行维护 core patch history。
  Source 使用 Monaco 原生词段、delete、paste、completion/snippet 分组；Document input bridge 只映射相同 boundary。
  普通 undo 面向 active resource，多文件/resource WorkspaceEdit 由同一 adapter 形成原子 workspace element。
- 菜单中的 Version History 是 app-data snapshot timeline，不参与每次按键的 Monaco undo grouping。
  它只记录 canonical text revision，短时连续 revision 可以合并；
  恢复相同 file set 必须作为单个 Monaco workspace element 应用，因此恢复后一次 Undo 撤销整次恢复，而不是逐文件或逐字符撤销。

## Clipboard

Document 右键菜单的延迟 Cut/Paste 必须仍对应打开时的 workspace、source revision、选区和编辑面；
任一身份改变后丢弃结果，不能对新目标执行旧菜单动作。
Web 菜单粘贴等待剪贴板权限时，新的键鼠输入、后续粘贴请求或宿主销毁会取消旧请求。


- Document、Source、Preamble 与 Lens 的普通 Copy/Cut 都复制 exact active source selection；
  系统 `text/plain` 保证其它应用可用，Tylina 自定义 MIME 与 versioned HTML transport fallback
  只用于无损识别自己的 Typst source。
  等待 anchor 的 Trigger Lens selection 同样优先于背后的 collapsed Document caret，
  cut 只修改 session-local draft。
  provider-backed fenced Raw 内容层和完整静态 table selection 可以提供显示投影：
  Raw 的 `text/plain` 使用 Typst AST 的 Raw lines 去掉公共结构缩进；
  table 的 `text/plain` 使用 provider inspection 返回的 TSV。
  两者的自定义 Typst MIME 都仍写 exact source selection。
  局部 table 文字 selection 不扩大，也不读取整表 projection。
  Collapsed Source caret 仍交给 Monaco 原生 copy-line 行为，Document collapsed caret 不伪造 selection。
- Document 普通 Paste 的优先级固定为 Tylina Typst MIME、Tylina HTML transport fallback、
  代码编辑器 MIME、可无损转换的语义化 HTML、`text/plain`。`vscode-editor-data` /
  `application/vnd.code.copymetadata` 明确表示源码复制并强制采用 plain source；单独的 `<br>` 或着色 `div/span` 也不构成 rich HTML。
  Source、Preamble 与 Lens 的普通 Paste 始终采用 Typst MIME 或 `text/plain`，
  只有用户显式选择 rich/Markdown paste 才转换。
  HTML fidelity 为 degraded/unsupported 时 smart paste 回退整份 plain；
  lossless conversion 的异步 provider 若失败，也只能在原 target 仍 current 时回退 captured plain。
  显式 rich paste 同样只尝试 MathML/HTML，无法无损转换时回退 captured plain。系统或应用提供的其它富文本表示不进入 clipboard payload 或 Import Content。
- 外部 Typst、Markdown 和代码只有 `text/plain` 时原样粘贴，不能从字符形状猜语言。用户可显式选择“粘贴为纯文本”“将富文本粘贴为 Typst”或“将 Markdown 粘贴为 Typst”；
  HTML/Markdown 必须先进入 semantic parser，再生成 Typst，不能用正则替换标记。
- Markdown/HTML 转换后的 strong、emphasis、raw、bullet list 与 enum 使用 Typst 原生的 `*…*`、`_…_`、inline/fenced backticks、`-` 与显式编号；
  嵌套列表由 cmarker content-block AST 递归生成缩进，任务标记保留为列表项中的 `[x]` / `[ ]` 普通文本，
  不依赖 cmarker 的 `list-helper` / `enum-helper` 运行时。多余 escape 只有在移除后仍被 Typst parser 确认为 plain `Text` 时才能删除；
  Markdown heading 默认不生成自动 label。转换结果在成为 paste candidate 前统一经过与 Tinymist 同 revision、同默认配置的 typstyle-core 格式化。
  转换只能改写 cmarker 输出中由 Typst AST 确认的完整 wrapper/call，并在原生形式无法被 Typst parser 接受时保留有效且自包含的函数式 source。
- Rich HTML 只从标准 MathML `semantics` 中 `encoding="application/x-tex"` 的 annotation 读取公式源码，
  并忽略同一公式中已有语义等价项的 `aria-hidden` 视觉副本。含非空 hidden 内容却没有标准语义等价项时必须标为 unsupported；不得从 KaTeX class 或排版字符逆推 TeX。
  Markdown 由 CommonMark/GFM parser 与正式 math extension 产生 inline/display math 节点；math extension 接受 `$...$`、`$$...$$`、
  `\(...\)` 与 `\[...\]`，只有 parser 在正文上下文中确认的成对定界符才能转换，code/raw 与未闭合定界符必须保持原文，不得用正则或 delimiter scan 绕开 Markdown AST。
  同一持久化公式转换偏好统一控制 rich paste、Markdown import 和视觉公式工具：
  MiTeX 模式经 Typst AST 生成直接的 `#mi(raw)` / `#mitex(raw)`，provider 在 exact insertion scope 检查绑定并只在整次插入开头导入一次缺失项；
  原生 Typst 模式把 math 节点交给固定版本 Tylax AST 转换器并生成 `$...$` source，不导入 MiTeX。
  renderer 不解析或改写 TeX，两个模式的版本、语法校验和失败都由 provider policy 持有。
- Rich HTML 图片先作为 MDAST image 节点参与结构转换；Electron main 通过受限网络管线逐张下载。
  失败项降级为 alt text 或跳过，不得阻止其余可保真内容粘贴。
  成功下载的 resource 与最终 source replacement 必须作为同一 workspace edit 提交；
  准备阶段只持有字节和唯一 `assets/` 路径，不写入文件系统或浏览器持久化存储。
  转换过期、取消或 source edit 失败时丢弃准备结果。Source 的显式 rich paste 可使用该事务；
  Preamble 与 Lens 在具备 resource lifecycle 前只保留文本/alt，不下载或提交 workspace resource。
- Markdown/rich conversion 是异步 provider plan。
  Source、Preamble、Lens 与 Import Content 固定 workspace source、file、range 或 transient Monaco model；
  返回后任何相关 revision、selection、session 或 model value 变化都使结果 stale。
  Document 普通 paste 固定的是原始逻辑 source boundary，不是后来 caret：
  repository 用 exact source changes 跟踪该 boundary；
  等待转换期间的后续 Document command edit 仍同步提交，
  并让 provider 在最新 snapshot 上重新规划。
  同一 selection 被后续输入替换时，paste 插到该输入之前并保留更新后的 caret。
  不可表示为单一 range 的重叠 edit、composition、Undo/Redo、workspace replacement、
  surface/Lens owner 变化或 tracking 丢失都使 paste stale；
  不能把结果改投后来 caret。
  Smart paste 的各 source-format candidate 独立经过 `prepareSourceEdit` 与真实 workspace validation；
  一个不可编译的备选只把该格式置空，不能连带丢弃安全的 plain 或其它候选。
  格式偏好必须在 validation 后重新解析；
  全部候选都无效时才保持原 source/selection 并拒绝 paste。
- Text paste、rich conversion、cut 与图片插入都是独立 history element；成功后选中完整 resulting source range，便于立即替换或 Undo。
  若异步 Document paste 完成前已有更新的同步输入或 selection，
  paste 必须保留该更新状态，不能为了显示格式切换器重新选中旧动作的 resulting range。
  Document structure selection 可被 paste/cut 原子替换；
  Source 继续写 stable Monaco model；Preamble 与 Lens 只写各自的 session-local draft。

图片插入只在 Document 与 Source 的真实 caret/selection 上生效；
普通 text paste 不被图片管线接管。
“插入 → 图像”的剪贴板/本地文件入口与直接图片 paste 共享同一事务。
操作先固定 workspace revision、file version 与 selection，再用 Tinymist `modeAt` 决定 `#image(...)`、`image(...)` 或 string path，
comment/raw 明确拒绝。Web 与 Electron 共用图片准备逻辑，生成 workspace 根目录 `assets/` 下的唯一名称，
保留 source-relative 路径与有界字节；此时不发布资源。
renderer 把相对路径 source edit 与 resource 放进同一次 canonical revision，随后由统一保存流程持久化。
任一异步阶段发现 stale target 都丢弃准备结果并拒绝，不允许改投其它 caret。
首次保存前撤销或取消不得留下孤立资源；保存失败保留 canonical 内容与 Undo，重做恢复同一图片字节和路径。
Preamble 与 Source Lens 都是未提交草稿；
在 resource lifecycle 能随 finish 原子提交前拒绝图片插入，
不能因此关闭或污染当前 draft。

## 必须长期保留的回归场景

以下场景应由状态/provider 测试覆盖，必要时再做真实窗口验证:

- Document active 后任何箭头、输入或删除不会得到全空 feedback；
- 第一行 Up、最后一行 Down 不死循环或卡住应用；
- 多个 leading blank lines 可以逐行到达，whitespace hint 计数正确；
- `#box[Text]`、多 content block、nested structure 的内外导航不循环；
- `$x + y$` 与 shape 的两侧 visual boundary 是 anchor。对 `#rect[]|` 按 Left 时，provider-confirmed
  空 attached content 在 `[` 与 `]` 之间建立 preview-only anchor；从上一空行按 Down 先选择完整
  `#rect[]`，再按 Right 或 Down 进入同一内部 anchor。canonical source/history 始终不含 anchor；
  open-ended field access/ref 从终止符向内先选择完整 token，向外恢复到终止符之后；
- strong/emph/inline raw 的 marker、content selection、边界删除与删空退化都只使用 provider-confirmed pair/content ranges，
  不出现半边 delimiter selection；strong/emph toggle 同样只消费该 provider contract；
- Invisible 与 provider coarse 的两侧 boundary 都是完整 source target/Lens，Lens commit 后从外侧继续且不重开同一段；
- `#figure(..., caption: [Caption]) <label>` 的外层 range 含 label，caption 仍可 text edit；
- 邻接 structure 的 Backspace/Delete 先 selection 后删除；
- `$`、`#`、`@` trigger lens 不修改 Source，cancel 后无残留；
- Lens insertion 是零长度插入，selection 才替换，不吞前后空行；
- open-ended Lens/tool replacement 与相邻中文、identifier、attached call 或 EOF 使用 provider plan 得到安全边界，
  preview 与 commit replacement 完全一致，闭合结构不增加可见空格；
- Invisible lens 边界方向键能离开且不重开同一段；
- Anchor 输入再 Backspace 会回到合法 anchor，不失焦；
- Anchor active 时点击其它 Document target 生效；
- 中文 IME preedit、确认、取消和确认后的首字符都正确；
- 慢编译下快速输入与连续 Backspace 最终 source 完整；
- Document caret reveal 不跳到当前 SVG 页顶部；
- pointer 放置的 caret/selection 已在可见视口内时，反馈映射不能在同一 click sequence 内自动滚动；
  double click 的两次物理点击必须命中同一 rendered target；
- Split 中未聚焦的 Source Monaco 只消费 repository 同步，不能因 Undo/Redo 的 cursor restore
  抢走 Document active surface；
- Source 获焦时完全不触发 Document target 规则。

真实 Electron 固定 seed 混合 trace 同时覆盖 Document-only 与 Split-right。
每一步都必须观察 visible feedback、非递减 canonical revision、匹配 revision 的成功 Document plan；
每个 canonical edit 必须单独 Undo 回原 source，再 Redo 回已应用 source。
失败协议保留第一处失败、到该操作为止的最短已证实 prefix、replay 参数和当前 canonical source。

如果一个 bug 只能靠真实 UI 偶然复现，应先把它降解成可测试的 state transition。真实窗口用于验证浏览器、Electron、Monaco、IME、SVG 与布局的集成差异，不替代状态模型。

工作区文本文件可以直接在 Split 中打开，保留当前 Typst 主文件及其预览。
文件切换清除纯导航的 preview-only anchor；该占位不属于未提交编辑，不能阻止打开其他文件。
输入法组合、未提交 Lens 等编辑预览仍沿用其提交与取消边界。
恢复会话中的辅助文本文件时，清除初始主文档选区，不能让空白主文档的光标覆盖已恢复文件。
