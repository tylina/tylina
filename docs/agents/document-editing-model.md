# Tylina Document 编辑模型

本文档定义 Document surface 的行为契约。它描述用户动作、状态和 provider 责任，不记录实现进度，也不把示例函数写成产品特例。

## 目标

Document 是默认写作面。只要用户仍在 Document 中编辑，每次点击、输入、删除、方向键或 selection 操作后，都必须看到一个可解释反馈，并且该反馈能回到真实 Typst source。

Typst source 仍是唯一 canonical state。Document 接收的是文档意图，provider 与 editor state 再把意图翻译为 source patch、lens draft 或 preview-only anchor。

## Canonical 与 Draft

Document 编辑维护以下边界:

- committed source: 最近被 source repository 接受的 canonical source，不等待编译确认；
- transient draft: IME preedit、lens draft 或 placeholder compile source；
- successful preview: 最近一次成功编译且带 revision/generation 的 artifact；
- history: stable Monaco model/undo service 同步记录已接受的 source/resource action。

普通 Document 输入、删除、paste 与 Enter 一旦接受就同步写 canonical source/history，编译失败不能回滚。Transient draft 可以实时编译和更新 preview，但不能自动进入 history。Lens 只有确认才写 source；IME 只有最终 commit 才写一次 source；placeholder 永远不写 source。

编译调度是 single-flight 的“一个 active request + 一个 latest pending request”，不是基于时间的 debounce。active compile 期间到达的每次输入、Backspace/Delete 与其它 source edit 都必须立即、按顺序进入 canonical source/history；只有待编译快照可以被更新为最新 revision。active request 结束后立即编译最新 pending revision，中间 revision 可以不编译，但任何 source edit 都不能被合并、替换或丢弃。等待 compile/remap 时必须保留同一个平台输入会话；last-known caret placement 只用于承接输入，不能用于 hit test、target classification 或 edit range。

编译失败时保留最近成功 preview。旧 preview 不能对当前失败 source 执行 source mapping。

## Document Feedback Invariant

当 active editing surface 是 Document 时，状态必须解析到且只解析到以下一种反馈:

1. text caret；
2. visible structure selection；
3. invisible source lens 或 code area；
4. provider-coarse selection/lens；
5. placeholder anchor。

不能出现全部为空的“失焦”状态。真正失去 Document feedback 只允许发生在用户明确聚焦 Monaco、workspace、modal 或其它控件时。

每种反馈都先拥有当前 `SourceSelection`；rendered geometry 是带 artifact identity 的 projection。Source edit 已接受但新 compile/mapping pending 时，反馈进入 `pending-mapping` 子状态并继续接收输入，允许暂时显示 last-known caret hint；该 hint 不能用于 hit test、navigation、placeholder 分类或新的 edit target。不能因为 geometry pending 清空 source selection，也不能把旧 geometry 冒充新 revision 的 exact caret。

Target resolution 的优先级是:

```text
exact rendered text span
  > visible structure / invisible source / provider coarse
  > preview-only placeholder anchor
```

Placeholder 是最后分支，不是先插入字符再看能不能用。如果 placeholder compile 失败，说明前面的 target 分类或 anchor 方案有误，不能静默猜一个坐标。

只有 exact 当前 snapshot 的 provider/mapping 已证明 selection 无 glyph 时才能创建 placeholder。Compile/mapping 尚 pending 不是 placeholder 证据。

## Provider 责任

Document target 必须由 Typst/Tinymist-aware provider 返回。Provider 至少需要理解:

- file path 与 source range；
- Typst syntax/semantic node；
- 当前成功 frame 与 rendered geometry；
- text leaf、visible structure、invisible source 与 coarse range；
- source order、page index 与 target nesting；
- UTF-16 editor offset 与 UTF-8 byte offset。

前端不能用 regex、bracket matching、函数名、参数名、行首 marker、SVG text、DOM order 或 visible text 判断结构。示例中的 `figure`、`caption`、`rect`、`theorem` 只用于测试通用语义，不允许出现在产品分支判断里。

## Target 类型

### Text caret

Provider 能证明当前位置属于可直接编辑文本，并返回 exact rendered position。Caret 位置与高度来自真实 glyph/text geometry。

Styled container 内的普通文本仍是 text caret，例如 table cell、figure caption、theorem body 或 showybox body。容器存在不等于整块只能 selection。

### Visible structure

非文本但可见的原子或块对象显示 provider-backed selection，例如 display math、shape、image、figure 非文本主体、CeTZ/Fletcher 输出或没有 exact text target 的包输出。

外层 code expression range 必须包含完整 mode switch 与 trailing label，例如:

```typ
#figure(..., caption: [Caption]) <fig:demo>
```

外层 structure range 包含 `#figure(...) <fig:demo>`，但 provider 仍可返回 caption 内部的 text caret。

### Invisible source

没有 rendered boxes 的 `set`、`show`、`let`、`import`、comment、metadata、pagebreak 等不是假空白。方向键或点击命中时，直接进入 source lens 或 code area。

连续 invisible nodes 之间只有普通换行或空白时可以归为一段；中间有空行时分段。这个分组来自 syntax/source ranges，不来自字符串正则。

### Provider coarse

Provider 能证明一个粗 source range 与当前输出相关，但不能给出 exact text/structure geometry。它可以显示诚实的粗 selection，并进入 lens 或 Split；前端不能把它细化成假 caret。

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

## Pointer 行为

### 单击

- exact text hit: text caret；
- non-text visible hit: structure selection；
- provider-confirmed invisible affordance: lens/code area；
- Document 空白: 请求最近合法 target，不直接把坐标换算成任意 source offset。

空 source 只有一个合法 insertion point，可以进入 placeholder。非空文档中的 provider miss 应保持现有反馈或请求 nearest-target provider，不得清空状态。

Placeholder active 时，点击其它位置必须先结束旧 anchor preview，再正常命中新 target；render generation 在 pointer down/up 之间变化不能吞掉仍在 click tolerance 内的点击。

### 双击、拖选与 Shift-click

- 双击选择 provider-confirmed 最小文本单元或最小可编辑语义范围；
- 拖选以 page hit 解析 anchor/focus，并实时显示 source-backed boxes；
- Shift-click 从现有 anchor 扩展到新 provider target；
- 跨页、跨文件或结构边界只能在 provider 明确支持时合并，不能按 DOM 顺序拼接。

## 方向键导航

方向键移动的对象是 Document target，不是裸 source offset。

### Text 内部

- Left/Right 移动到相邻可编辑字符边界；
- Up/Down 以 rendered visual position 为目标，provider 决定最近文本或结构 target；
- Primary+Left/Right 按 word granularity 移动，中文与标点必须用 Unicode/source-local word boundary；
- Primary+Up/Down 与普通 Up/Down 保持相同 Document target 语义，不跳到不可见 source；
- Shift 版本先产生方向/word probe，再由 provider 返回 exact text/structure target；visible structure 与 invisible source 都以完整原子 source range 并入连续 selection。Invisible source 没有伪造的 rendered boxes，但可以随跨行、跨结构扩选一起被 Copy、Cut、Delete 或 Lens 处理，直至选中整篇 canonical source。

当前 source 行列只能作为明确标注的过渡实现，不能成为最终 visual navigation。

### 结构外部与内部

结构边界遵守 target priority，但“结构内部”与“visual structure 的外边界”不是同一个 target。Caret 到达 `$x + y$`、shape 或 content-bearing call 等自闭合 visual structure 的外边界时，provider 对 visible structure 返回 miss，前端使用 preview-only anchor；继续进入结构内部才选择完整 structure。没有显式右定界符的 identifier、field access 与 ref 都由 provider 标注为 open-ended target：从终止它的空白、分号或换行向左越界时先选择完整 token，向右离开 selection 则恢复到终止符之后，不能产生非法邻接 caret。Target 的 exact-visible、provider-coarse 或 invisible 分类仍完全来自同一套 compiled mapping 质量与可见性规则，不能按 identifier、函数名或示例文本改写分类；`openEnded` 只描述边界能力，不改变分类。行首结构从相邻空行进入时可以直接选择完整 structure。Invisible source 与 provider coarse 在两侧边界都保持完整 semantic target 并打开 Lens，而不是退化为 anchor。

即使 attached content 为空、暂时没有 rendered box（例如通用的 content-bearing call），provider 仍按 syntax-backed attached content 把它归为 visible structure；不能因零几何把它误归为 invisible source，也不能按函数名特判。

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

结构可以嵌套，且可以有多个 content block。Provider 要返回语义 leaf sequence 与 parent range，而不是把所有 `[...]` 当字符串扫描。下面的移动应能从一个 cell 进入下一个 cell:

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

Strong、emph 与 inline raw 的 opening/closing marker 由 provider 返回完整 pair range 与 content range。Document 不扫描 `*`、`_` 或 backtick，也不允许 marker 的半边 selection：扩选一旦越过任一 marker，完整 pair 作为原子 range 并入 selection；恰好选中 strong/emph content 或完整 pair 时，style toggle 都作用于 provider 确认的同一 pair。Inline raw content 仍是可直接点击、移动和输入的 text editing slot。

输入 `*`、`_` 或 inline backtick 时以一次 source action 插入成对 marker，collapsed caret 通过 preview-only placeholder anchor 落在 pair 内，placeholder 不进入 canonical source/history；包裹非折叠 selection 后保持完整 pair 被选中。Pair content 仍可 direct edit，caret 从 pair 右边界进入时回到 closing marker 内侧。

Pair content caret 到达 content 起点后继续 Left，或到达 content 终点后继续 Right，先选择完整 pair；从 selection 沿同方向继续则离开到 pair 外侧 anchor，沿反方向则回到进入前的 content caret。Backspace 位于非空 content 起点、Delete 位于非空 content 终点时同样先退出到 pair 外侧，不能删除单个 opening/closing marker；只有 provider 确认 content range 为空时才一次删除整对。

### Invisible source

方向键从 visible target 边界遇到 invisible segment 时打开对应 lens/code area。Lens 内方向键先编辑源码；到边界再次向外时执行 finish，并从 invisible range 外侧继续解析 Document target，不能立刻重开同一段。

### 文档边界

第一行 Up、最后一行 Down 等越界动作保持当前反馈，不清空焦点、不启动无限 placeholder 编译，也不循环。

## Selection

Document selection 有两套互补机制:

### 文本扩选

- Shift+Arrow 调整 anchor/focus；
- Primary+Shift+Left/Right 按 word granularity；
- Primary+Shift+Up/Down 与 Shift+Up/Down 保持相同 target 语义；
- 从 structure 内部向外扩展时，结构作为原子范围并入 selection；
- 从结构外部扩展时，不进入内部挑一小段不可删除文本。

当 anchor 位于 structure 内部而 focus 越过其边界时，provider 返回完整 structure range，selection anchor 归一化到相反的 structure 边界；之后继续 Shift+方向键从当前 structure 外边缘扩展，而不是重新进入内部或停在 delimiter。若原 anchor 本来就在 structure 外部，则保留原 anchor，只把完整 structure 并入连续 selection。

Provider 确认的可见 text-editing slot 内，普通空格、缩进、换行与空行仍属于正文。它们没有 glyph caret 时使用 placeholder anchor；Shift 扩选时作为 text source boundary 继续，不能仅因 geometry 为空就升级成外层 structure selection。这条规则同时覆盖嵌套 content block 与直接渲染的 raw/code 文本区；若 raw 已被 provider 归为 coarse 输出，则仍按 coarse target 处理。判定来自 syntax leaf/ancestry 与 compiled mapping，不从换行、括号、fence 或语言名猜测。

### Selection ladder

Selection ladder 使用 provider parent ranges 扩大/缩小语义范围。当前快捷键约定:

- macOS: `Ctrl+Cmd+Shift+Right` 扩大，`Ctrl+Cmd+Shift+Left` 缩小；
- 其它平台: `Ctrl+Alt+Shift+Right` 扩大，`Ctrl+Alt+Shift+Left` 缩小。

它还需要鼠标或菜单中的可发现入口。Ladder history 保存 provider range chain，不从 source 字符串重算。

Copy、Cut、Delete、Lens 和 Split 定位都作用于当前 source-backed range。Clipboard 默认只读 source range 的 `text/plain`，不读 SVG DOM selection。

## Backspace 与 Delete

### Text caret

- 删除相邻可见文本；
- Primary+Backspace 按 word granularity 删除；
- 行首/行尾合并遵守 Document target，不直接跨 invisible source；
- 删除后若落到无 glyph 的合法位置，重新解析 target，最后才进入 placeholder。

### Text selection

删除当前 source range后立即把 source selection 折叠到 replacement 边界；新的 rendered caret/anchor 等 exact compile/mapping result，不复用旧 geometry。

### 邻接结构

Caret 紧邻 visible structure 时，第一次 Backspace/Delete 先选中结构，第二次才删除完整 source-backed range。例如:

```typ
A #rect() |B
```

Backspace 先选中完整 `#rect()`，不能直接删一个 `)` 或整个对象而没有确认反馈。

### Structure selection

删除完整 structure range 后立即提交 canonical source edit 并折叠 source selection；随后只用 exact 新 revision 解析相邻 rendered target。Compile 失败保留 source、selection、错误和 undo，不从旧 preview 恢复。Trailing label 属于外层 structure 时一同删除。

### Empty style/marker

Strong/emph/raw 文本删空后，成对 marker 一起退化，不能留下 `**`、`__` 或未闭合 raw。空 heading/list/term marker 的 Backspace 执行结构退化，不删除 placeholder 字符。

## Enter 语义

| 当前 target | Enter | Shift+Enter | Cmd+Enter |
| --- | --- | --- | --- |
| text caret | 新行、段落或列表续写 | 输入换行 | 在下方插入新行并跳转 |
| text selection | 打开 selection lens | 用换行替换选区 | 在下方插入新行并跳转 |
| structure selection | 打开 selection lens | 不猜测结构替换 | 结构后插入新行并跳转 |
| lens | 确认当前 draft | lens 内换行 | lens 内插入新行并跳转 |
| invisible code area | 按该 editing surface 的 source 规则 | source 换行 | source 新行 |

连续 Enter 必须产生连续可达编辑位。Typst 折叠空白时，UI 可以用 placeholder 与空白提示表达，但不能把未确认语法偷偷写进 source。

## Typst Marker 策略

前端按键只产生 intent，最终 context 由 Typst/Tinymist provider 确认。

| 输入 | 默认 Document 行为 |
| --- | --- |
| `=`, `-`, `+`, `/` | heading/list/enum/term 的直接写作结构，自动维护必要空格，不开 lens |
| `*`, `_` | strong/emph typing attribute 或 selection style，不开 lens |
| inline backtick | inline raw typing attribute，不开 lens |
| fenced raw/code | Document code block surface；语言 tag 独立轻量控件 |
| `$` | 自动 math lens，初始 `$|$` |
| `#` | 自动 code/script lens，初始 `#|` |
| `@` | 自动 reference/citation lens，使用 completion |
| attachable `<` | label lens/chip；普通文本 `<` 是字面输入 |
| `//`, `/*` | provider 确认后进入 invisible lens/code area |
| `\` | escape 或 linebreak intent |

Escape 抑制 marker，例如 `\#`、`\$`、`\*`、`\_`、`\@`、`\<`。Identifier 内合法的 `_`、`-` 不能误触发 emph/list。

Heading/list/strong/emph/raw 的完整 typing-attribute UX 需要 provider source context 与真实 fixture。文档不预先规定成对 marker 的字符串算法。以空行 `/` 为例，按键先同步进入 canonical source；provider 只有在 Typst AST 确认它是未完成 `TermMarker` 时才返回 `/ :` 及中间 editable slot。若查询期间已有连续输入，编辑器按同一输入 transaction 把新文本 rebase 到 provider slot，再以一次 Monaco typing edit 收口；查询不得阻塞、覆盖或丢弃输入，renderer 也不得自行检查行首或空白形状。

## Placeholder Anchor

Placeholder 只为“合法但无 rendered text”的位置提供真实布局 anchor。

流程:

1. provider 对 canonical source 无 exact target；
2. 已排除 visible structure、invisible source 与 coarse target；
3. 在 compile-only source 中插入可布局字符或结构；
4. 用真实 Typst 编译并查询 anchor geometry；
5. UI 把 caret 映射回原 canonical offset；
6. 用户输入后丢弃 anchor，重新解析真实内容。

约束:

- anchor 不进入 source、workspace file、history、Monaco、clipboard 或 persistence；
- anchor source range 与 canonical range 必须有显式映射；
- anchor 不能改变 lens replacement range；
- anchor projection 与 composition/edit session 使用独立 identity；真实 preedit/draft text 能提供 glyph 时暂停 anchor overlay；
- compile 失败必须暴露为 target/anchor bug。

当前真实 Typst 验证表明 NBSP 能为 heading/list/term slot 产生 span，而字面 ZWS 在这些 marker slot 不稳定。除非新的真实测试推翻该结论，统一 anchor 继续使用 NBSP；ZWS 不作为默认替代。普通空行与复杂 slot 可以使用不同 compile-only 表达，但不能靠前端特判函数名。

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

Trigger lens 的 `$`、`#`、`@`、`<label>` 不先写 committed 或 pending source。它们只进入 lens-local draft。只有实际创建 Lens/anchor session 才消费按键；selection 等未接管状态继续执行普通 source replacement。Anchor compile 明确失败时，exact caret/range 上的触发字符按普通原子 source edit 提交，不能吞输入。

Replacement range 在 lens 生命周期内不可由 placeholder、selection boxes、line boundary 或重新渲染结果推断。Collapsed caret 是零长度插入；非折叠 selection 才是替换。若 lens 吞掉相邻换行，根因是 range/state 错误，禁止通过“遇到标题补换行”之类特殊字符串逻辑修复。

### Preview

Lens text 变化生成完整 workspace draft，走真实 compile queue:

- 同一时刻只有一个 foreground compile-input owner。Lens 第一次 draft edit 必须原子接管并关闭用于触发定位的 anchor/composition；禁止让 stale anchor 在 workspace 派生阶段覆盖 Lens draft；
- 每个有变化的 Lens draft 在 preview 前先请求 Typst-aware `SourceEditPlan`。Plan 以 exact canonical file/range 和完整 candidate replacement 为输入；若 provider 证明 open-ended identifier、field access、reference 或 math identifier 会吞并/附着右侧源码，或停在文件末尾缺少安全退出位，则返回 trailing separator。前端不能按 `#val`、`sym`、函数名或 regex 自行补空格。Planner 使用 single-flight + latest-pending：Lens 文本与 Monaco 输入同步更新，旧 plan 可以丢弃，但不能阻塞、覆盖或吞掉新输入；同一个 exact plan replacement 必须同时用于 draft compile 和最终 atomic commit。Symbol Picker 等 source tool 复用同一 plan 边界；闭合表达式与 provider 已确认的合法分隔符保持原样；

- 成功: 更新匹配 unique session identity 的 transient preview，但不推进 canonical revision/history；相同 file/range/value 重新打开也必须是新 session，旧 compile/callback/Monaco history 不得复用；
- 失败: 保留最近成功 preview，显示轻量错误；
- pending: 可以继续编辑，但不能确认当前 draft；离开请求等待这个 exact draft 的结果。旧结果只用于显示，不能用于当前确认、mapping/navigation。

Source Monaco 仍显示 committed source，不显示 lens draft。

### 确认与取消

- Enter 或 check: 只有 exact current session/file/range/value/revision 的 draft 已成功编译时才可用，并同步 commit；pending 或失败时保持 Lens，不写 canonical source/history；
- Escape 或 x: 丢弃 session-local draft/transient preview；canonical source/history 从未改变；
- 空 lens 中 Backspace: 取消 lens；非空时正常删除；
- owned tool/popover focus 不触发 finish；外部点击或边界方向键请求 finish：exact draft 已成功则 commit，已失败则 cancel，仍 pending 则等待同一 draft 的编译结果后 commit/cancel。显式 Escape/x 始终 cancel。

Monaco suggest 可见时，Enter 先接受 completion，不提交 lens。关闭 lens 前清理 suggest、hover 和 overflow widgets，避免残留遮挡 Document。

Symbol rename 只从 Source 或 Lens 的源码 caret 发起，Document/Sidebar 不提供猜测式 rename。F2 必须在可 rename 的 identifier 上显示带当前名称的输入框；Enter 确认、Escape 取消，Tinymist 未同步、caret 不可 rename 或 WorkspaceEdit 无效时显示明确 rejection，不能静默无响应。外置 Monaco overflow host 必须把 rename 输入框的确认/取消命令路由回所属 editor，并在 Lens 中作为 owned focus，不能被 Lens finish 生命周期抢走。Source 直接应用 Tinymist WorkspaceEdit；Lens rename 把 exact current draft 与 Tinymist 返回的当前文件/跨文件 text edits 合成为一次 canonical workspace transaction，成功后关闭 Lens，单次 Undo 撤销全部定义与引用。重叠 edit、resource operation、stale session 或未包含当前 symbol edit 时拒绝执行，不能只改 Lens 内名称而静默丢掉外部引用。

Source 与 Lens 的显式格式化复用 Tinymist 的 typstyle provider：整篇使用 VS Code 的 Shift+Alt/Option+F，selection 使用 Cmd/Ctrl+K、Cmd/Ctrl+F。Source 调用 document/range formatting；Lens 只对 exact draft range 调用 range formatting 并拒绝范围外 edits。格式化作为 Monaco edit 应用，让 Monaco 的 minimal edits、tracked selection、scroll state 与 history 保持 caret/selection；不得通过格式化前后字符串搜索猜测光标。Document surface 不直接触发 source formatter。

### 离开

普通方向键先在 lens 中移动。Caret/selection 已到边界并继续向外时:

1. 按上述 finish 规则等待或结束当前 draft；失败时取消，不能把不可编译 draft 写进 canonical source；
2. 从原 target 对应边界和方向请求相邻 Document target；
3. invisible lens 从 invisible range 外侧开始，避免重开同一 target；
4. Enter、Escape 或未显式指定方向的退出同样从 invisible/coarse range 右侧继续；若该边界已经是文件末尾，则通过 canonical source command 在下方插入新行，保证退出后始终存在可达编辑位；
5. 若新 source 尚无成功 mapping，保持 source-backed selection 与 last-successful preview，不使用旧 geometry 猜相邻 target。

Lens UI 规格见 `product-design.md`。

## Invisible Parts

Document 默认只在 visible targets 间导航。Option/Alt 或可点击入口可以临时显示所有 invisible source，但显示形态按归属区分:

- document/page prefix: 第一段 visible content 前的 source strip；即使为空，也可提供创建全局规则的空 strip；
- page-between: 两页之间的 source gap，尤其 `pagebreak`；
- suffix/global: 最后 visible range 后的 source；
- page-local: 靠近相关 visible block 的半透明 affordance，点击后打开 lens。

归属必须基于 source order、visible ranges、page mapping 与 syntax target。不能把所有 invisible source 搬到第一页，也不能把页内 `set` 误放到页间。

Strip 是轻量 Source editor，复用 Monaco/Tinymist、diagnostics、history 和 finish lifecycle。它可以显示 source line number；不连续范围用轻间隔分组。

Option/Alt reveal 依赖 provider 对 exact canonical snapshot 返回的完整 segment list。每个 segment 至少包含 stable identity、file/range、`prefix | page-between | page-local | suffix` ownership，以及相邻/归属 page index；ownership 由 syntax-backed invisible ranges、source order 和真实 rendered page mapping 推导，前端不能从 `set/show/pagebreak` 名称或 range 是否位于文件边界猜测。

Prefix、suffix 与 page-between code area 直接 attach 对应 file 的 canonical Monaco model，并把 provider range 投影成受限 strip；它不是 local draft 或第二份 source。普通输入立即形成 canonical edit/history，多个 strip 与 Source 共享同一 undo service。Option/Alt 松开只 detach view，不回滚已经接受的编辑。Range 随 Monaco decorations/edit tracking 更新；provider snapshot 失效后先关闭旧 strip，再查询新 segments。Page-local 与 ownership 不确定的 segment 继续使用 Lens。

## Source 与 Split

Source 获焦时是自由文本编辑器:

- 普通 Monaco caret、selection、IME 与原生词段/delete undo/redo 体验；stable canonical model 的 undo service 就是唯一 text history，editor command router 只负责按 active owner/resource 分发；
- 可以暂时不可编译；
- 不自动 structure selection；
- 不自动打开 Document lens；
- 不插入 Document placeholder。

Document preview 可以被动镜像 Source caret/range。镜像失败不阻塞 Source。

Split 右侧 Document 获焦时，完整使用本文件规则。模式判断必须基于 active editing surface，而不是简单 `mode === 'document'`。

## IME

IME 是带 unique session identity 和 target file 的独立 transient state:

1. focused input bridge 跟随 provider-backed caret；
2. composition start 保存 original range/source；
3. preedit 文本进入 rollback-only compile draft，可实时渲染并显示 composing 样式；
4. composing 期间暂停普通 keydown 命令、selection remap 和重复 input commit；
5. composition end/input fallback 只提交最终文本一次；
6. 紧接着的普通字符、数字、空格或 Enter 正常处理，不被去重逻辑吞掉。

候选窗必须出现在当前 caret 附近。Input bridge 不能固定在左上角，也不能缩成平台无法定位的无尺寸控件。
正文 IME 的每次非空 `compositionupdate` 都必须同步更新 compile draft；不能只等待浏览器按分词批次发出的 `input` 事件。界面反馈来自真实 Typst draft preview，不增加浮动 preedit、DOM 文本替身或其它假 Document projection。

Anchor active、lens active、Split-right Document 和慢编译期间都要覆盖中文 IME。任何修改 input bridge、focus、compile queue、placeholder、Monaco 或 lens 的工作，都必须跑 IME regression。

## History 与 Undo

- Document 普通输入对齐 Monaco 的 text/first-space/consecutive-space boundary；`abc def` 先撤销 ` def` 再撤销 `abc`，不能逐字撤销；
- 连续 Backspace 与连续 Delete 分别合并；合并结果不能取决于期间发生了几次 compile；
- caret/selection move、操作方向变化、Enter、paste、结构动作、lens commit、IME commit 与 tool edit 关闭当前输入 batch；
- Enter、结构创建/删除、lens commit、paste 与 IME commit 是明确边界；
- preview draft、placeholder、composition preedit 和 lens cancel 不产生 transaction；
- Source/Lens Monaco composition 的 undo grouping、cancel/no-op 与 redo branch 语义由 pinned Monaco 真实窗口 characterization 固定；Tylina 不额外 push boundary、restore snapshot 或修改 private stack arrays；
- compile pending 或 failed 时，已接受的 canonical edit 仍必须立即可 undo 与 autosave；
- Undo/redo 后重新使用 provider 解析 target，不复用旧 rendered geometry；
- Source 与 Document 对同一 canonical file 共享 stable Monaco model/undo service，不再并行维护 core patch history。Source 使用 Monaco 原生词段、delete、paste、completion/snippet 分组；Document input bridge 只映射相同 boundary。普通 undo 面向 active resource，多文件/resource WorkspaceEdit 由同一 adapter 形成原子 workspace element。

## 必须长期保留的回归场景

以下场景应由状态/provider 测试覆盖，必要时再做真实窗口验证:

- Document active 后任何箭头、输入或删除不会得到全空 feedback；
- 第一行 Up、最后一行 Down 不死循环或卡住应用；
- 多个 leading blank lines 可以逐行到达，whitespace hint 计数正确；
- `#box[Text]`、多 content block、nested structure 的内外导航不循环；
- `$x + y$`、shape 与空 attached content 的两侧 visual boundary 是 anchor，内部是 selection，行首结构从空行进入是 selection；open-ended field access/ref 从终止符向内先选择完整 token，向外恢复到终止符之后；
- strong/emph/inline raw 的 marker、content selection、边界删除与删空退化都只使用 provider-confirmed pair/content ranges，不出现半边 delimiter selection；strong/emph toggle 同样只消费该 provider contract；
- Invisible 与 provider coarse 的两侧 boundary 都是完整 source target/Lens，Lens commit 后从外侧继续且不重开同一段；
- `#figure(..., caption: [Caption]) <label>` 的外层 range 含 label，caption 仍可 text edit；
- 邻接 structure 的 Backspace/Delete 先 selection 后删除；
- `$`、`#`、`@` trigger lens 不修改 Source，cancel 后无残留；
- Lens insertion 是零长度插入，selection 才替换，不吞前后空行；
- open-ended Lens/tool replacement 与相邻中文、identifier、attached call 或 EOF 使用 provider plan 得到安全边界，preview 与 commit replacement 完全一致，闭合结构不增加可见空格；
- Invisible lens 边界方向键能离开且不重开同一段；
- Anchor 输入再 Backspace 会回到合法 anchor，不失焦；
- Anchor active 时点击其它 Document target 生效；
- 中文 IME preedit、确认、取消和确认后的首字符都正确；
- 慢编译下快速输入与连续 Backspace 最终 source 完整；
- Document caret reveal 不跳到当前 SVG 页顶部；
- Source 获焦时完全不触发 Document target 规则。

如果一个 bug 只能靠真实 UI 偶然复现，应先把它降解成可测试的 state transition。真实窗口用于验证浏览器、Electron、Monaco、IME、SVG 与布局的集成差异，不替代状态模型。
