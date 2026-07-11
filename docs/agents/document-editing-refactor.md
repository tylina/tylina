# Source-based 编辑内核重构方案

本文定义 Tylina 的最终编辑边界与渐进迁移方案。目标不是建立一个抽象完备的编辑框架，而是用最少、正交的 source 原语统一 Document、Source、Lens、IME、工具和未来可视化编辑。

## 设计标准

最终结构必须同时满足:

1. 任意合法 Typst workspace 原样打开、自由 Source 编辑、无损保存，不经过 Tylina 文档格式转换。
2. Typst source 与 resources 是唯一 canonical state；所有 UI state 都可从 source/provider 结果重建或安全丢弃。
3. 所有已确认修改只由 `WorkspaceSourceRepository` 接受：Source 原生命令产生 model change，其它 surface 生成 versioned WorkspaceEdit；compile、render、mapping 和 persistence 不参与 edit commit。
4. Document 语义只来自 Typst/Tinymist provider；不使用 regex、line prefix、bracket scan、函数名、DOM 或显示文本推断结构。
5. 不支持某种可视化编辑时，诚实降级到 Lens 或 Source；不能用 heuristic 伪装支持。
6. 增加一个工具只需要“取得 source-backed target + 生成 workspace edit”，不再接入一套新的 history/compile/selection 状态机。
7. canonical text edit 与 undo 只有一个执行者；Source、Document 和工具不能各自维护可写 source 或 undo stack。

如果一个新类型不能让上述数据流更直接，或不能消除一个非法状态组合，就不应进入内核。

## 不建立 Tylina Document Model

Tylina 不引入 canonical block tree、rich-text JSON、table AST、formula AST 或插件 document schema。Typst syntax tree 属于 Typst/Tinymist；SVG/DOM 属于 render view。Monaco `ITextModel` 只作为 Typst source 的内存 text buffer 与 edit-stack implementation，不增加任何文档语义。

Table、math、diagram、citation 等可视化工具可以持有临时 form state，但它必须满足:

- 只绑定一个 provider-confirmed source target 与 base revision；
- commit 输出标准 text/workspace edits；
- cancel 不修改 canonical source；
- UI 关闭后不需要隐藏 metadata 也能继续编译和 Source 编辑；
- 无法安全解析已有 source 时不开专用 UI，改用 Lens/Source。

内部把 LSP line/character range 转成 UTF-16 offset splice 只是执行格式，不是独特中间文档结构。

## 从 Tinymist 与 Monaco 复用什么

### Tinymist/LSP

Tinymist 已经给出了自然的 semantic/edit boundary:

- `interactCodeContext` 查询 mode/style/path context；
- `experimental/onEnter` 用 Typst syntax 返回 `TextEdit[]`；
- completion、snippet、formatting、rename、code action 返回 `TextEdit` 或 `WorkspaceEdit`；
- versioned `TextDocumentEdit` 表达文档版本约束；
- `WorkspaceEdit.documentChanges` 表达多文件 edit 与 create/rename/delete resource operation。

因此 provider API 应尽量返回 LSP-compatible edits。Tylina sidecar 需要新增能力时也沿用 file/version/range/edit 形状，不再为 heading、table、symbol 或某个 package 定义互不兼容的 patch 协议。

### Monaco

Monaco 继续负责它擅长的部分:

- Source 与 Lens 的文本输入、selection、多光标、IME、clipboard、completion/snippet；
- 精确的 `IModelContentChangedEvent.changes` 与 model version；
- `pushEditOperations`、stack boundary、cursor state 与文本 undo/redo；
- diagnostics、hover、rename、format 与其它 LSP UI。

尤其不能重新实现 Monaco 已经完成的自然撤销分组。Monaco 的 typing operation 会在普通字符与空格序列之间建立边界，使 `abc def` 可以按词段撤销；连续 Backspace 与连续 Delete 分别合并；Enter、paste、completion、snippet、format 等已有自己的 undo stops。Source 直接走这些原生命令。Document input bridge 只把 `beforeinput.inputType`、selection continuity 与 Monaco 相同的 text/space/delete operation class 映射为 stack boundary，真正的 forward/inverse 压缩、cursor state 和 undo/redo 仍由 Monaco 执行。

Monaco standalone 的公开 bulk edit 会分别修改已打开 model，且不支持 resource operation，因此不足以承载 Tinymist `WorkspaceEdit`。Monaco 内部 `UndoRedoService` 与 edit-stack elements 已实现 resource/workspace stack、group、失效检查和多 model text undo，但原生 `MultiModelEditStackElement` 允许 split；它是实现材料，不直接定义 Tylina 的原子语义。Tylina 选择在一个很薄的、固定版本的 `MonacoUndoAdapter` 后复用这些机制，而不是再写一套 core patch history:

- 项目固定 Monaco 版本，只有该 adapter 可以 import private undo/edit-stack module；
- adapter 自己维护最小 local type declarations；internal module subpath 不能扩散到业务类型或 package exports；
- adapter 对外只暴露 ensure model、apply single/workspace edit、undo/redo、close boundary、attach/detach/invalidate resource；
- adapter contract test 在 Vite renderer/真实 Electron 中验证 service identity、typing/space/delete、selection restoration、多文件 edit、resource edit、diverged-resource undo conflict、无 split/flush、dispose/reopen 与升级；不能只在不加载 browser services/CSS 的 Node test 中假通过；
- Monaco rename、code action、resource paste/drop 等 controller 会直接调用 standalone `IBulkEditService`。Tylina 必须在任何 model/editor/service 初始化前，用 `MonacoWorkspaceEditBridge` 注册一个 late-bound service override；Source URI 请求进入 repository atomic apply，Lens/session URI 请求先经 mapper 还原完整 workspace edit。若 default service 已提前实例化，dev/test bootstrap 必须 fail fast，不能静默退回逐 model bulk edit；
- bootstrap 在一个模块中幂等执行；HMR 复用同一个 proxy/service binding，workspace dispose 只解绑当前 repository/session registry，不能第二次初始化另一套 Monaco services；
- Monaco 升级时先通过真实窗口与 adapter contract，再更新固定版本；private API 变化不能泄漏到 editor state 或 feature code。

这是一项有意的窄 private dependency。相较同时维护 Monaco native history 与自制 core history，它显著减少重复状态和错序机会。若未来 Monaco 提供等价 public workspace undo API，替换 adapter 内部即可。

## 最小内核原语

内核只需要 source repository、source selection、workspace edit 和 scoped edit session。IME composition 与 anchor 是可以叠加在 session 上的独立轴，不与 Lens 竞争同一个 union slot。

### 1. WorkspaceSnapshot

```ts
interface SourceTextSnapshot {
  getText(): string
}

interface WorkspaceSnapshot {
  id: string
  rootPath: string
  mainFilePath: string
  files: ReadonlyMap<string, { text: SourceTextSnapshot; version: number }>
  resources: ReadonlyMap<string, WorkspaceResource>
  revision: number
}
```

- `id` 在每次打开/创建 workspace 时生成，防止两个 revision 相同的不同项目接收彼此的 stale async result。
- Workspace `revision` 在每次 canonical apply/undo/redo 后单调推进；被修改 source file 的 `version` 同步推进并对应 LSP document version。
- Monaco `model.getVersionId()` 是 buffer event sequence，不等于 repository file/LSP version。普通 accepted edit 通常同时推进两者；Source IME preedit 可以推进多个 model versions 而 canonical file version 保持不变，end 只推进一次 file/LSP version。Binding 必须同时记录二者，不能把 Monaco version 直接发送给 Tinymist。
- 不再用 `EditorState.source` 复制 main file contents。
- `WorkspaceSourceRepository` 是唯一 live source owner。一个被编辑的 text resource 对应一个稳定 URI 与稳定 Monaco model；未触及文件可以保持惰性 raw buffer，第一次打开或 edit 时 materialize model。
- 文件一旦 materialize，repository 不再保留另一份可写 string。`SourceTextSnapshot` 是对 Monaco `createSnapshot()`/raw immutable text 的窄 wrapper，同一 snapshot 至多按需 materialize并缓存一次 full string，不是 AST、rope API 或第二个 store；React、compile、LSP 与 persistence 只订阅 snapshot/change notification。唯一短暂例外是 active IME composition：model 可显示 preedit，repository 保留 composition-start 的 committed snapshot，直到 end/cancel 决定是否发布。
- Document 模式即使没有可见 Monaco editor，也通过同一个 headless model apply；切换 Source 只是把可见 editor attach 到 model，不创建、`setValue` 或清空 history。
- model 至少存活到 workspace close 或明确的 history eviction。view unmount 只 dispose editor binding；不能 dispose canonical model。
- model URI 必须保持 Tinymist/LSP 需要的真实 document URI；不能为了 internal identity 改写真实 workspace path。Workspace close 显式从 undo service 移除所属 resources 并 dispose models，`workspaceId` 只用于 repository/request identity，因此同路径重新打开也不会继承旧 stack。外部文件替换必须经过 repository conflict/barrier 流程，不能用 `setValue` 偷偷 flush history。

### 2. SourceSelection

```ts
interface SourceSnapshotId {
  workspaceId: string
  workspaceRevision: number
  editSession?: { id: string; version: number }
}

interface SourceSelection {
  filePath: string
  fileVersion: number
  snapshot: SourceSnapshotId
  anchor: Utf16Offset
  head: Utf16Offset
}

interface SourceSelectionSet {
  selections: readonly [SourceSelection, ...SourceSelection[]]
  primaryIndex: number
}
```

Cursor 只是 `anchor === head` 的 collapsed selection，不需要独立 canonical cursor 类型。方向、geometry、进入结构的 return target 属于 interaction/view state，不写入 selection。

Document interaction 通常使用单元素 `SourceSelectionSet`；Source/Lens Monaco 可以保留 multi-cursor selections。Set 内所有 selection 必须属于同一 file/version/snapshot，ranges 不允许以无法同时 apply 的方式重叠。Provider-backed semantic target/navigation 要求单 selection；直接 insert/replace、paste 与 Monaco command 可以把每个 selection 转成同一批原子 splices。工具若不支持 multi-selection 必须明确 disabled/要求用户收敛，不能只改 primary 后静默丢弃其它 cursors。

插入与编辑也不需要两套协议:

- collapsed selection 上的 replacement 是 insert；
- expanded selection 上的 replacement 是 replace/delete；
- collapsed selection 可以 probe “此处可插入什么”；
- expanded selection 可以请求 provider 识别 syntax/semantic target，再打开 Lens 或 package visual editor；
- probe unsupported 时 selection 仍可用 Lens/Source 自由编辑。

因此所有 command/tool/plugin 都从 `SourceSelection` 开始。Caret/selection 只影响 intent 与 UI affordance，最终都生成相同的 text/workspace edit。

Provider/LSP boundary 统一转换 UTF-16 line/character 与 Typst UTF-8 byte offset。Renderer 内不混用两种 offset。

工具打开时捕获一个 `EditTarget`:

```ts
interface EditTarget {
  surface: 'document' | 'source' | 'session'
  selectionSet: SourceSelectionSet
}
```

Canonical selection 的 snapshot 只有 workspace revision；Lens/visual-tool selection 还携带 session ID/version。这样 cursor、selection、multi-cursor、tool target 与 edit 使用同一种 source coordinate，不为每个 surface 定义 range 类型。需要语义 target 时使用经过 `selectionSet.selections.length === 1` 验证的 primary selection。

EditTarget 是普通 snapshot，不需要可变 selection coordinator 或自动 rebase 系统。Popover focus 导致 DOM blur 时保留 snapshot；若 source snapshot 已变化，就重新取得 target 或明确拒绝，不能猜 offset 0。Active composition 期间外部工具不插入，等待 composition end/cancel 后取得稳定 target。

### 3. WorkspaceEdit

Provider、LSP 和插件边界接受标准 versioned `WorkspaceEdit`。Core 在单一 adapter 中把它 normalize 为最小执行形式:

```ts
interface TextSplice {
  filePath: string
  expectedFileVersion: number
  start: Utf16Offset
  end: Utf16Offset
  insert: string
}

interface NormalizedWorkspaceEdit {
  base: SourceSnapshotId
  changes: readonly (TextSplice | ResourceChange)[]
}

interface EditCommand {
  edit: NormalizedWorkspaceEdit
  origin: 'document' | 'source' | 'lens' | 'ime' | 'tool' | 'lsp' | 'plugin'
  undo: { kind: 'continue'; batchId: string } | { kind: 'standalone' }
  beforeSelection: SourceSelectionSet | null
  afterSelection: SourceSelectionSet | null
}
```

`TextSplice` 与 standard resource operations 是编辑指令，不表达 Typst 语义。所有 changes 针对同一个 base snapshot，先全部校验，再按稳定顺序 all-or-nothing apply。Canonical `EditCommand` 的 base 不含 editSession；session owner 把本地 Monaco/form change 更新为一份始终针对 canonical base 的 preview edit，不要求 core 实现通用 nested-edit rebase。`EditCommand` 只补充 origin、undo boundary 与 selection metadata；`batchId` 只能由 trusted input bridge 的同步 boundary controller 产生，provider/plugin 只能得到 standalone action，不能指定绕过或拼接 history。Draft preview 也不伪造一笔尚未提交的 command。

除 Source 原生命令外，所有 canonical intent 的唯一 apply 入口:

```ts
applyWorkspaceEdit(target, command):
  | { status: 'applied'; snapshot: WorkspaceSnapshot; selection: SourceSelectionSet | null }
  | { status: 'noop'; snapshot: WorkspaceSnapshot; selection: SourceSelectionSet | null }
  | { status: 'stale'; currentRevision: number }
  | { status: 'invalid'; reason: string }
```

它负责:

- revision、file/range 与 non-overlap 校验；
- 将 text changes 交给 stable Monaco model，将 multi-file/resource transaction 交给 `MonacoUndoAdapter`；
- 同步发布新的 workspace/file revision；
- 更新 source selection；
- 由 Monaco undo service 形成/追加/关闭 undo element 并清空相应 redo branch。

它不负责 compile、render、mapping、focus 或 popover lifecycle。

### Multi-edit apply 规则

- 同一 `TextDocumentEdit` 内的 splices 都基于同一个 initial file version，range 必须合法且不重叠；按 start offset 降序 apply。
- `WorkspaceEdit.documentChanges` 按标准顺序解释，但在修改 state 前完成 file version、resource existence 与 rename destination 等内存逻辑 preflight；任一失败整笔不 apply。
- single-file text edit 使用 `pushEditOperations`，由 Monaco text buffer 直接记录 inverse，不通过 whole-file diff 猜 inverse。
- pure multi-file text edit 使用 adapter 内的 non-splittable `AtomicWorkspaceTextElement`：它复用 Monaco single/multi-model edit-stack data 执行 text undo，但不向 `UndoRedoService` 暴露 callable `split()`。若实现保持 `MultiModelEditStackElement` 的 `instanceof` 关系，Monaco ModelService 可继续识别/rebind text elements；否则 model materialize/rename 时必须由 adapter 显式 `rebindModel`，不能假定自动 reattach。包含 create/rename/delete/binary resource 的 mixed action 使用同类 atomic workspace element；最小 forward/inverse resource data 存在该 element 内，而不是另建 `HistoryState`。Rename 以 old+new URI 登记并在 old/new model 切换时验证 rebind；任一步失败都 rollback 或整笔拒绝，不能留下半笔 stack element。
- Repository 提供同步 `withWorkspaceMutation(id, resources, fn)`：期间缓存各 model content events、selection 与 resource notifications。成功后每个受影响 file version 推进并只发布一个 workspace revision；失败时在 notification suppression 中恢复 model/resource、restore 预先取得的 undo-service snapshots，然后不发布任何中间 state。
- Atomic workspace apply 不能先 `undoService.pushElement` 再逐文件修改，因为 push 会立即清除 affected resource 的 redo future，而 snapshot restore 不能重建已丢弃 elements。正确顺序是：完整 preflight；在 buffered mutation 中用 `model.applyEdits(..., true)`/resource operation 收集 inverse并构造尚未注册的 atomic element；全部成功后才一次 push element。失败则用已收集 inverse 逆序恢复，undo service 从未变化。Adapter 复用 Monaco `TextChange`/stack element data，不做 whole-file diff。
- Canonical undo/redo 也必须由 `MonacoUndoAdapter` 包在同一个 workspace mutation 中调用。Source 的 Cmd+Z/Cmd+Shift+Z 覆盖默认 action 并路由到 adapter；内部仍使用 Monaco undo service，只是增加 transaction batching、active-resource routing 和 headless selection 发布。Lens local undo 不需要 workspace batch。
- Atomic element 为每个 text model 保存 before/after alternative-version identity。Undo 前 adapter 必须确认该 element 仍是所有 affected resource 的 top past element，且 current model identity 等于 after；redo 同理检查 top future 与 before。若 histories 已分叉、resource invalid 或 model baseline 不匹配，返回明确 `conflict` 并保持 source/stacks 不变，绝不能调用 Monaco 的自动 split/flush fallback。只有 preflight 通过才进入 `withWorkspaceMutation`。Repository/LSP file version仍保持单调，不能拿它代替 Monaco alternative version 做历史状态比较。
- Atomic element 的 undo/redo body 只能执行已经 preflight 的同步内存操作，并在内部对 partial apply 做 inverse rollback。若仍发生 programmer/OOM 等 unexpected exception，先尽力恢复 canonical source/resource，再允许 Monaco 将 affected history 作为 fatal recovery 失效并显式报错；不能吞异常后让 service pointer 与 source 方向不一致，也不能自动重试。
- 快速连续用户输入是多次同步 `applyWorkspaceEdit`，每次读取上一结果的新 revision/version，不存在同时写同一个 base 的竞态。
- Async provider/plugin result 只对它捕获的 base 有效；stale result 不自动 rebase。需要时 provider 在最新 selection 上重算。

Repository observer 只接受 model content event 的 ordered changes，推进 snapshot/LSP/persistence；它不能把 event 再 apply 回 model。`isUndoing/isRedoing` 只是 origin signal，不建立第二份 inverse stack。因此不需要通用 OT、selection auto-rebase、whole-file diff 或 event-sourced transaction log。

Surface/tool 只需要一个很薄的 target router:

```ts
applyEditToTarget(target, edit):
  primary(target.selectionSet).snapshot.editSession
    ? activeSessionAdapter.applyLocalEdit(target, edit)
    : applyWorkspaceEdit(target, toEditCommand(edit))
```

Router 只按 snapshot ownership 分发，不检查工具名称、Typst 函数或 key sequence。它让 caret insert、selection replace、Source edit、Lens edit 和工具插入共享同一条边界，同时保持 canonical apply 与 transient session update 的职责清楚。

### 4. EditSession 与 Composition

Lens 与可视化工具是绑定 source target 的 scoped edit session:

```ts
interface EditSession {
  id: string
  kind: 'lens' | 'visual-tool'
  target: SourceSelection
  version: number
  previewEdit: NormalizedWorkspaceEdit
}

type CompositionOwner =
  | { kind: 'document'; target: SourceSelection }
  | { kind: 'source-model'; modelUri: string; startModelVersion: number }
  | { kind: 'edit-session'; sessionId: string; startSessionVersion: number }

interface CompositionSession {
  id: string
  owner: CompositionOwner
  base: SourceSnapshotId
  version: number
  text: SourceTextSnapshot
  selectionSet: SourceSelectionSet
}
```

- Lens 与 table/math/diagram form preview 复用 EditSession lifecycle。
- IME composition 是独立 overlay，因为它既可以发生在 Document/Source，也可以发生在 Lens 内部。
- Preview input 按 `workspace -> optional editSession.previewEdit -> optional composition.text` 派生。Composition text 是 current owner 对应的完整 source snapshot：Document 可用 base+preedit splice 的 lazy snapshot；Source 可直接包装 full-file model snapshot；Lens 把 local model snapshot 经固定 session replacement range/prefix/suffix 投影成 full-file lazy snapshot，但 composition end 前不推进 outer session。它不是另一份可写 workspace，也不要求把连续 preedit events rebase 成一笔 WorkspaceEdit。
- `update` 只推进 session version；`cancel` 直接丢弃；`finish` 在一个 reducer transition 中 apply 当前 version、关闭 session 并产生 exit continuation。
- 普通 Document typing、Backspace、Delete、Enter、paste 和 Symbol insert 不进入 EditSession，接受后立即 canonical。
- Lens 内的 Monaco history 是 session-local；finish 后 canonical model/undo service 只看到一个 action element。

Composition end 根据 owner 提交到不同层：Document owner 用最终 preedit 对 original target 产生一笔 EditCommand；Source model owner 不重复 apply，直接把 model 已有最终内容发布为一次 canonical repository transaction并关闭原生 undo element；edit-session owner 只用 local model final text 更新 outer session 一次，最终仍由 Lens/visual-tool finish 提交一笔 workspace edit。Finish 与普通 keyboard command 在 active composition 结束前不执行。

Finish 不等待 compile success，也不需要持久 `finishing/pendingFinish` 状态。Enter/Right/check/outside click 是用户对当前 source draft 的确认；compile success/failure 只提供后续 feedback。Escape 是明确 cancel。同一 session 的第二个 finish 因 session 已关闭自然 no-op。

### 5. ViewProjection

Anchor、caret geometry、selection boxes、preview 和 diagnostics 都是带 identity 的 projection，不是 edit state:

```ts
interface ProjectionIdentity {
  requestId: string
  workspaceId: string
  workspaceRevision: number
  editSession?: { id: string; version: number }
  composition?: { id: string; version: number }
  anchor?: { id: string; version: number }
}
```

Placeholder anchor 是 compile-only overlay。它可以与 EditSession 和 CompositionSession 正交组合，但永远不进入 source、history、Monaco canonical model、clipboard 或 persistence。

Anchor lifecycle 保持简单: 只有当前 composite source 在 selection 处仍没有可映射 glyph 时才启用。Composition/EditSession 一旦产生可渲染内容就暂停/清除 anchor overlay；cancel 或删空后再按新 identity 请求。不会同时把 placeholder 和真实 draft text 插入同一个 source range。

Compile success/failure 只更新匹配 identity 的 preview/status。它不能 commit、rollback 或 merge source edits。Mapping 只查询 exact successful artifact，旧 preview 不能映射当前 source。

Preview state 不再由 Lens 保存 `originalPreview` 再手工恢复:

```ts
interface PreviewState {
  lastCanonicalSuccess: RenderArtifact | null
  transient: { identity: ProjectionIdentity; artifact: RenderArtifact } | null
}
```

- EditSession/composition/anchor success 只更新 transient preview；
- cancel 丢弃对应 transient preview；
- canonical compile success 更新 lastCanonicalSuccess；
- finish 后可以先显示旧 canonical artifact并重新编译；只有能证明 compile input 与新 canonical workspace 完全相同时，才允许把 transient artifact promotion 作为独立优化；
- 任何旧 artifact 都不能为新 selection 提供 mapping/navigation。

SourceSelection 始终同步可用，因此 compile pending 时继续输入、删除和 undo 不依赖 geometry。View 可以暂时显示 last-known caret hint，但它不是 source mapping，不能用于 hit test、navigation 或新的 edit target。

## EditorState 的正交轴

```ts
interface NavigationRequest {
  id: string
  from: SourceSelection
  intent:
    | { kind: 'arrow'; direction: 'left' | 'right' | 'up' | 'down' }
    | { kind: 'pointer'; pointerRequestId: string }
}

interface EditorState {
  core: {
    workspace: WorkspaceSnapshot
  }
  interaction: {
    activeEditor:
      | { kind: 'document' }
      | { kind: 'source'; filePath: string }
      | { kind: 'edit-session'; sessionId: string }
    selection: SourceSelectionSet | null
    editSession: EditSession | null
    composition: CompositionSession | null
    navigationRequest: NavigationRequest | null
  }
  view: {
    documentFeedback: DocumentFeedback | null
    anchor: AnchorProjection | null
    compile: CompileState
    preview: PreviewState
  }
}
```

`activeEditor` 是编辑语义 owner，不等于 DOM focus。焦点进入该 editor 拥有的 completion、Symbol palette 或 package popover 时 owner 不变；焦点进入普通 modal/form 时 undo router 使用 DOM owner，但不会伪造一个新的 source target。存在 EditSession 时 activeEditor 必须引用同一个 session；CompositionSession 的 base 必须属于 activeEditor 当前 snapshot。

`navigationRequest` 只保存 finish/move 之后尚待 provider 解析的 continuation `{id, sourceSelection, direction/pointerIntent}`。它绑定 finish 后的新 workspace revision，不保存旧 geometry。新 input/navigation 会取代旧 request；result 只在 ID/selection identity 仍匹配时应用。

合法关系:

| 状态 | Canonical workspace | History | 可编译 | 可持久化 |
| --- | --- | --- | --- | --- |
| 普通 Document/Source edit | 立即更新 | 立即记录 | 新 revision | 是 |
| Lens/visual-tool session | 不变 | 不变 | workspace + edit session | 否 |
| IME preedit | 不变 | Source 由 Monaco native composition stack 暂存；无 Tylina completed action | workspace/session + composition | 否 |
| Placeholder anchor | 不变 | 不变 | workspace/session/composition + anchor | 否 |
| Compile result | 不变 | 不变 | artifact | 否 |
| Undo/redo | 立即更新 | Monaco undo service 移动 element | 新 revision | 是 |

这几个轴不能再塞回一个 `pendingSourcePatch` union。Edit session、composition 与 anchor 可以正交组合；普通 edit 不等待 compile；selection 不携带旧 geometry。

### State invariants

Dev/test build 对每次 repository publish 与 interaction/projection reducer transition 检查:

1. selection set 非空、primaryIndex 合法，全部 ranges 的 workspace ID、file/version 与当前 workspace 或 active session snapshot 一致；
2. 存在 EditSession 时 `activeEditor` 引用同一 session；session target 与 previewEdit base 都属于当前 canonical workspace；
3. CompositionSession owner 与 activeEditor、base、model/session generation 一致；其 text/selectionSet 只属于该 owner，不能跨 owner；
4. AnchorProjection 基于当前 composite snapshot，且只包含 view overlay；
5. Preview/mapping/diagnostic result identity 属于当前请求或明确的 last-successful artifact；
6. Tylina 不为 preedit另建 history action。Active Source composition 可以修改 Monaco native open element，但 command router 不允许 undo 穿透；end/cancel 后 stack 行为必须等于 pinned Monaco characterization。Session/anchor 不得进入 canonical stack；
7. Monaco model event 的 surface ID、URI、model version 与 binding generation 一致；
8. workspace/source/model switch 后，旧 identity 的 command/result 必须是 no-op/rejected。
9. navigationRequest.from 属于当前 source snapshot；任何新 selection-changing input 都先使旧 request 失效。
10. 非 composition 时，每个 materialized model text 对应 latest repository file snapshot；Source composition 时只有 owner model 可领先，且其 value/version 必须对应 CompositionSession text/version，其他 models 仍一致。

这些 invariant 由 selector/constructor 集中维护，不在组件里重复布尔判断。React ref 只能帮助 callback 读取最新 state，不能成为 session、finish 或 source 的独立 owner。

### Lifecycle matrix

| 事件 | 必须执行 | 禁止行为 |
| --- | --- | --- |
| Tool/popover focus | 保留 activeEditor 与 captured EditTarget | 因 DOM blur 清空 selection 或 finish owned Lens |
| Workspace switch | 显式 finish/cancel session；active composition 先保留 owner/model并把 switch 作为 continuation；pending durability 先 flush 或写入 app recovery state；随后换 workspace ID、清 stack、dispose models/LSP | blur/unmount 强制丢弃/重复 commit composition，或在 save/resource IPC pending 时直接丢 model |
| Source file/mode switch | 关闭当前 undo element；active composition 结束后再切；显式处理 active session；把 view attach 到稳定 model 并恢复 source selection | recreate/`setValue` model、复用旧 geometry/model event |
| Provider/LSP result | 校验 workspace/file/session version 后 apply | 把旧 range 套到新 source |
| Compile/mapping result | 只更新 exact ProjectionIdentity | commit source、history 或当前 selection |
| External disk change | 关闭 boundary；无本地冲突才替换，冲突进入明确 resolution；建立 baseline并级联清理耦合 atomic history branches | `setValue` 静默覆盖 source 或保留半残/不可应用 undo element |
| Undo/redo | session-local 或 canonical model router 二选一；推进新 revision | 同时触发 Monaco native 与另一份 core history |
| Composition start/end | 建立/提交所属 owner 的 CompositionSession | 普通 key command、finish 或 tool insert 穿透 composition |
| Component unmount/HMR | dispose view binding，旧 generation event 无效 | 改 source、commit session 或移动 history |

所有 async effect result 都携带创建时 identity。Projection/interaction store 只比较 identity 并决定 accept/reject；source repository 不接受 async callback 直接写 model。两者都不需要 event sourcing、锁或全局 pending boolean。

## 输入顺序与性能

### Source edit critical path

用户输入的 critical path 必须同步、短小、无 await。它由 repository/model 执行，React 只是 subscriber，不能成为 source mutation owner:

```text
Source: native Monaco command -> stable canonical model edit
Document/tool: intent + SourceSelection -> validate -> model/workspace edit
Lens: native/local command -> session-local model edit

canonical model content event
  -> repository synchronously consumes ordered changes exactly once
  -> source surface/kernel completes the same model-version selection envelope
  -> publish new file/workspace revision + SourceSelection
  -> schedule async projections
```

- Repository 是同步 external store；React 用 subscription 读取 snapshot。禁止在 render closure 中预读 source/version 后计算 next source，也禁止 effect 根据 prop 差异调用 `model.setValue`。React batching、Strict Mode、组件重挂载都不能重复或丢失 model edit。
- Source edit queue 不使用 latest-only、debounce 或 compile status gating。输入 `t e s t` 必须依次得到四个 accepted changes，任何慢 compile/provider/render 都不能把中间 `e t` 覆盖掉。
- 一个 Monaco content event 内的多 cursor changes 是一笔原子 edit；多个 event 保持原顺序。
- Monaco event 携带 repository/model identity、before/after model version 与原始 change ranges；repository 在同一调用栈推进 file version。不能让四个 callback 都捕获同一个旧 expectedFileVersion。observer 若发现 gap，从当前 canonical model 发布一次 full snapshot 并重开 LSP sync，绝不能把旧 React string 写回 model。
- Canonical delta 在 content event 时立即进入 repository ordered stream，不能等 React；对 UI 暴露的 combined snapshot 则在同一 Monaco command 的 cursor-selection event 到达后一次发布。Programmatic/headless edit 由 kernel 直接提供 after selection。真实窗口必须证明每个 content model version 都能完成或明确 fallback 一个 envelope，不能长期留下“新 source + 旧-version selection”。
- Tool popover 和 async provider result 与普通 input 不同: 它们有意携带打开/请求时的固定 EditTarget/base，过期就 reject，不自动套用到当前 selection。
- 普通 text insert/delete/replace 不等待 Tinymist。需要 semantic provider 的 command 优先消费同 revision 已解析 target/capability；没有可用 capability 时执行无损的基本 source 行为或明确不执行高级行为，不能阻塞后续 input，也不能用 renderer heuristic 猜结构。
- Async provider enhancement 只在 base identity 仍匹配时 apply；stale 就 reject/重新解析，绝不回滚或重放后续用户输入。

### 哪些队列可以合并

| Pipeline | 顺序策略 | 允许 coalesce | 失配处理 |
| --- | --- | --- | --- |
| Canonical/session source edits | 同步逐条 apply | 否 | stale/invalid 明确 reject |
| Canonical model -> repository | 按 model event/version 顺序 | 同一 event 内 batch | gap 时从 model 发布 full snapshot，不反写 model |
| Repository -> Tinymist memory files | 按 file version 顺序 | 仅可合成一个完整 latest file sync | version gap 时 full file resync |
| Repository -> Tinymist resource changes | 同一 workspace revision 的 create/rename/delete 作为一组有序 sync | 否 | 任一步失败后按 latest repository snapshot 重开 project/full resync |
| LSP didChange | 保持 protocol document version | 可用 full-content latest change 替代尚未发送的增量 | server/client version 不一致时 reopen/resync |
| Compile/render | active + latest pending | 是，只编译最新 snapshot | 旧 result 丢弃 |
| Mapping/diagnostics | latest matching identity | 是 | 旧 result 丢弃 |
| Autosave | debounce latest canonical revision；尊重 resource-operation barrier | 同一 path/resource epoch 内是 | save ack 只确认自身 revision |
| Disk resource create/rename/delete | workspace revision 顺序串行 | 否；除非 main 执行显式 desired-state reconcile | undo/redo 产生后续 operation；旧 ack 不覆盖新 resource state |

Compilation 可以落后很多 revisions，但 canonical model、repository snapshot、selection、undo service 和 persistence input 不能落后或乱序。

### 避免大开销

- Monaco edit stack 压缩 text changes，只保存所需的 old/new text 与 cursor state；Tylina 不再额外保存每次按键的 whole-file `before/after` 或 inverse stack。
- Binary resource create/delete 的 atomic element 保存 reference-counted blob/resource handle，不为每个 history action复制大 byte arrays；rename 只保存 URI mapping。Handle 生命周期至少覆盖 element，history/baseline eviction 后释放。
- Workspace 更新使用结构共享，只替换受影响 file/resource；不为单字符输入 deep-clone 全 workspace。
- Compile/dedupe key 使用 workspace/session/overlay identity，不 `JSON.stringify` 整个 source/workspace。
- Renderer 到长期 Tinymist sidecar 优先发送 ordered changed-file updates；compile command 引用已同步 revision。只有失步恢复、workspace open 或 sidecar restart 才发送 full snapshot。
- Monaco model、LSP document 与 preview artifact 按 workspace/file/session identity 复用和 dispose；不为每个 keypress 重建 model/provider。
- Core state 与 heavy SVG/page view 分离订阅，source revision 更新不应导致全部页面 DOM 重建。
- Monaco text buffer 已处理 canonical text editing；Tylina 不再另写 string splice buffer。Workspace snapshot 的 full string 生成频率需要 benchmark，compile/LSP/persistence 优先消费 snapshot 或增量，避免每个订阅者每键各复制一次全文。

性能验证至少覆盖小文档、论文、大单文件、Touying/Lilaq/Fletcher fixture 的快速 typing、连续 delete、paste、IME 与 Lens。测试注入慢 compile/renderer/LSP，断言最终 source、file version、selection 与 undo/redo 结果精确等于全部输入序列，而不只检查最后 SVG。

### Failure 与 liveness

- Tinymist/LSP/renderer 不可用时 Source、Lens local edit、canonical Monaco undo 和 persistence 仍可工作；只暂停相应 semantic/preview capability。
- 每个 async subsystem 记录 request identity 和最后 settled identity，不用一个共享 `isPending` boolean。
- Compile/render/mapping queue 有界为 active + latest pending；旧任务可以完成但 result 被 identity guard 丢弃，不无限积压。
- Ordered file/LSP sync queue 若失败，进入一次 full resync；连续失败暴露 error/provider unavailable，不自旋重试卡住 renderer。
- Anchor 每个 version 最多请求一次；失败是 target regression/error，不由 effect dependency 自动重建同一请求。
- EditSession finish 同步，不等待可能永不返回的 compile/LSP promise。
- Workspace/model/session dispose 取消或失效全部子请求；late callback 只能得到 rejected/no-op。
- Error handling 使用 `try/finally` 释放 Monaco external-sync guard 和 queue ownership，异常不能让输入永久处于 ignored/locked 状态。

Autosave 保存 canonical latest revision，Lens/composition/anchor 不进入用户文件。Save request/ack 携带 workspace ID/revision；旧 ack 不能把新 revision 标成已保存。外部文件变化以最后已知 disk version 做三方判断，有本地修改时不静默覆盖。

Clean file 接受 external disk replacement 时先关闭 boundary并建立 history baseline barrier。Adapter 必须级联清除该 resource 的 history，以及所有通过 non-splittable atomic workspace elements 与它耦合的相关 resource branches；不能只删一侧而留下半残 workspace element。随后在 repository recovery transaction 中替换 buffer并发布新 baseline；它不是用户 redo branch。Dirty file 必须进入明确的 keep-local/reload/compare resolution，reload 同样建立新 baseline并清楚提示 undo history 失效范围。External change 不能悄悄追加到 typing group，也不能保留会把磁盘新内容套回旧 range 的 inverse。

Workspace edit 的 all-or-nothing 指内存 repository + Monaco undo element。磁盘是异步 durability projection: write 失败保留内存 source/undo 与 dirty/error，不回滚用户已接受的 edit。File create/rename/delete 等非输入关键动作可以先由 main 做权限/冲突确认；普通 text input 永远不等待文件系统。Binary resource import 通过受控 host capability 形成 `ResourceChange`，不假装普通 LSP TextEdit。

Resource durability queue 按 workspace revision 串行执行，并成为 text autosave 的 path barrier；text save 只能在同一 resource epoch/path 内 coalesce，不能跨 rename/delete 重排。例如 rename 尚未落盘时立即 undo，必须等 rename ack/failure 后再执行 inverse，或由 main 以同一 revisioned desired-state transaction 调和，不能让两个 IPC promise 竞速。任何 ack 都只确认自身 operation/revision；failure 保留 latest in-memory desired state、dirty/error，并由用户 retry/reconcile，不把旧 disk state写回 repository。

## History 与 Undo

Canonical text 不再有“Source Monaco history + core history”两套栈。稳定 canonical model 与 `MonacoUndoAdapter` 背后的同一个 undo service 是唯一 history owner；repository 只记录单调 revision、dirty/persistence 状态和当前 selection，不保存 forward/inverse transaction 副本。

### 自然的撤销粒度

- Source 输入完全使用 Monaco cursor/edit commands。普通字符形成一段；字符后第一个空格建立边界，而该空格与后续单词合并，所以 `abc def` 的 Cmd+Z 先撤销 ` def`，再撤销 `abc`，不是逐字母撤销。
- 连续 Backspace 与连续 Delete 各自形成一段；方向改变、跨行、selection replacement 或其它 command 会建立边界。
- Monaco 已为 Enter、paste、completion/snippet、format、rename、multi-cursor 等操作建立合理 boundary，Tylina 不覆盖。
- Document input bridge 没有 Monaco cursor controller，因此只维护一个很小的 `DocumentUndoBatch {file, kind, expectedSelection}`。它复用相同的 text/first-space/consecutive-space/backspace/delete 分类来决定何时 `pushStackElement`；inverse、change compression、before/after cursor state 和 undo/redo 仍全部由 Monaco model 负责。
- caret/selection move、surface/file switch、IME commit、Lens/tool commit、structure edit 与任意 WorkspaceEdit 都关闭当前 Document batch。Compile/render 次数和延迟永远不参与 boundary。

这里仍有少量 Document boundary policy，因为 Document input 并不经过 Monaco 可见 cursor；但它不是第二套 history，也不从 Typst source 猜“单词”或语义。它只消费浏览器 input type、字面空格、selection continuity 和编辑方向，并用 characterization test 与当前固定 Monaco 行为对齐。

### 一条 undo 路由

- active Lens/visual session: session-local Monaco model undo；
- IME composition: 先交给平台 composition，不能穿透到 canonical model；
- Document/Source canonical surface: 对当前 `SourceSelection.filePath` 对应的 canonical model/resource 调用同一 undo service；
- 普通表单/search input: DOM native undo。

键盘、应用 Edit 菜单和 UI button 走同一个 renderer command router；Electron generic `role: undo/redo` 不能绕过 active owner。Canonical owner 没有有效 SourceSelection/resource 时命令禁用，不默认 main 或 offset 0。Model undo/redo 产生的 content event 与普通 edit 一样同步推进 repository revision，但 observer 不把它登记为新 edit。

Monaco undo 是 resource-oriented，而不是 Tylina 自造的全局时间线：在当前 file 上撤销最近 action；若顶部是触及多个 files/resources 的 atomic workspace element，只有它同时位于所有 affected resources 顶部时才原子撤销整笔，否则报告 conflict。Adapter 不采用 Monaco 的“仅撤销当前文件”split fallback，也不清空 stacks。这个行为避免“在 B 文件 Cmd+Z 却撤销刚才 A 文件的普通输入”。若 undo create/rename/delete 后原 active URI 暂时不存在，command router 暂存本次 undo 的 route URI 供紧接着的 redo 使用，并由 selection metadata 选择安全的 active fallback；不能把 redo 丢失或猜到 main offset 0。任意新 edit/undo route 会替换该一次性 redo route。

### Selection 恢复

Source editor attach 时，Monaco 原生 edit stack 保存并恢复 before/after cursor selections。Document command 调用 `pushEditOperations` 时同样传入由 `SourceSelectionSet` 转换的 before/after cursor states。由于 headless model 的 public content event 不暴露 undo 的 resulting selections，`MonacoUndoAdapter` 为实际 undo element identity 维护一个 `WeakMap<Element, ReadonlyMap<ResourceUri, SelectionPair>>` sidecar：origin resource 登记 exact before/after set；其它 affected text resources 使用 edit 明确提供的 selection 或 deterministic changed-range boundary。Document/tool apply 时直接登记，Source native edit 由 content+cursor event envelope 登记，连续 append 只更新 after selections。这不是 inverse/history stack，element 被 service 丢弃后 metadata 自动释放。

Undo/redo 前 adapter 取得当前 resource 的 top element 与该 resource metadata，执行 Monaco service 后发布相应 `SourceSelectionSet`；可见 Source editor 还会由 Monaco 原生 cursor state 得到同一结果。Resource create/delete 后 selection fallback 与 redo route 必须显式提供。若 Monaco 升级使 element correlation 或 event order失效，contract/真实窗口 test 必须失败，不能退化成 offset 0 或旧 rendered geometry。

## 各 editing surface 如何接入

### Document

Document 只发送 intent 和当前 `SourceSelection`。能够直接确定的 plain text replacement 立即构造 EditCommand；structure navigation、Enter、degrade、table target 等请求 Tinymist provider 返回 target/edit。

DocumentFeedback 是 source target 加 view geometry 的 discriminated union。Caret、text selection、visible structure、invisible source 和 anchor 不能由一组 nullable sibling fields 拼装。Accepted edit 等待新 mapping 时保留 source selection 并进入 `pending-mapping` variant；last-known caret 只作 visual hint，不参与命中、导航或 edit target。

### Source Monaco

- Monaco 继续自由编辑，包括暂时不可编译的 source。
- Source view attach repository 已有的 stable model；view unmount 只 dispose editor，不 dispose model/undo stack。
- Native typing、composition、paste、completion/snippet、multi-cursor 与 undo 直接修改该 model，不先转成另一笔 EditCommand。
- Repository 使用 `IModelContentChangedEvent.changes` 同步发布 revision/LSP/persistence change；不再只发送整个 `model.getValue()`，也不把 change apply 回 model。
- Document/tool/LSP 对同文件的 canonical edit 也直接落到该 model，因此不存在 core string 再“external sync”回 Source 的日常路径。

Adapter 不从 replacement 文本猜 change origin。Programmatic `pushEditOperations` 使用同步、`try/finally` 清理的 metadata scope，把 `{origin, workspaceEditId}` 附到同调用栈触发的 content event；普通 Source typing 的 detailed reason 由 Monaco 自己提供。只有 workspace load、明确外部文件 resolution 或 recovery full-resync 可以替换 buffer，并必须同时处理 undo barrier；不能把它和 tool edit 混为一类。

Monaco content event 与 cursor-selection event 的实际顺序必须用真实窗口测试固定。Repository 发布 source revision，surface adapter 发布 selection；一个 `SelectionCoordinator` 按 model version 接受最新 source selection，不能让 React callbacks 用旧 render state覆盖它。Multi-file rename/code action 的原始 WorkspaceEdit 直接进入 `MonacoUndoAdapter`，不能交给 standalone bulk edit 分文件产生多个独立 undo elements。

Source 与 Lens 复用一个 `MonacoTextSurfaceAdapter`。Adapter 统一处理 editor lifecycle、selection、composition、tool insertion 与 LSP widgets，只把 model owner/change sink 参数化:

- Source sink: attach canonical repository model，content change 已由 repository 观察；
- Lens sink: 更新当前 EditSession edit/version。

这不是新的 document model，只是两个 Monaco surface 的共享 adapter。每个 event 都携带 surface/session identity 和 model version；unmount、file switch 或 stale session 后的 event 直接忽略。

现有 Source/Lens Monaco UI、language provider 与 controller 已有大量重复。重构按职责收敛为:

```text
monaco-text-surface/
  model-binding        canonical attach/detach + session model lifecycle/recovery sync
  change-bridge        content changes/selection/composition/tool edits
  language-bridge      一套 Monaco provider registrations

source-editor/
  canonical sink + full editor layout

source-lens/
  EditSession sink + range localization + floating layout/exit intent
```

Source 与 Lens 的 LSP 差异只由 request/range mapper 表达: Source mapper 是 identity，Lens mapper 把 virtual model range 映射到完整 workspace document。Completion、hover、rename、format、diagnostics 等 provider registration 不复制两份。

### Lens

Lens 是绑定 exact source selection 的 EditSession，不是特殊 source patch 类型。Right、Enter、check 和 outside pointer 都发送带 `{sessionId, version}` 的 finish command；重复 finish 幂等。

Finish 同步 apply 一笔 EditCommand 后再执行 exit/navigation intent。Compile 不参与 commit。若新 canonical source 暂时编译失败，保留 last-successful preview、source selection、错误和 undo；绝不使用旧 geometry 继续导航。

普通 DOM blur 本身不等于 finish。Lens 与它打开的 Symbol/package tool 属于同一个 focus scope，焦点进入 owned popover 时 session 保持打开。只有明确 outside pointer、boundary arrow 或 confirm command 才 finish，避免工具还未插入 Lens 就先被 blur 关闭。

### IME

IME preedit 是带明确 owner 的 CompositionSession。Document end 产生一次 EditCommand；Source end 发布 model 已有 transaction而不重复 apply；Lens end 只更新 EditSession。Composition 期间暂停普通 keyboard command、finish 和外部 selection remap，但 Monaco/platform 自己的 composing selection 正常更新，compile queue 可以消费最新 composition version。候选窗位置来自当前 view caret，不写 canonical source。

Source Monaco composition 完全复用 pinned Monaco 的 native model/edit-stack lifecycle；Tylina 不额外 `pushStackElement`、不调用 `restoreSnapshot`，也不改写 private past/future arrays。Composition start 只捕获 committed `SourceTextSnapshot`、selection 与 start model version；期间 repository 把 model content events 路由到 CompositionSession，不推进 canonical file/workspace version，不发送 persistence 或普通 LSP didChange，command router 也禁止 undo 穿透。Live preview 直接使用 composition text snapshot。

Composition end 后，若 final model text 与 committed snapshot 不同，repository 只发布一次 canonical file/workspace revision；若 cancel/final text 相同则不发布 canonical revision。Undo element 是否与此前 typing 合并、cancel 是否留下 native no-op boundary、已有 redo 何时失效，都以 pinned Monaco 真实行为为准并写 characterization，不由 Tylina 二次修正。Document input bridge 的 preedit 不写 canonical model，end 时才形成一次 standalone action。Lens Monaco 也保留 local native composition history；end 只用 local model final text 更新 outer session 一次，cancel 保持 outer session 不变。

Source composition end 对 Tinymist/LSP 只发送一个新的 repository file version。若 adapter 没有可证明基于 composition-start source 的单一 net splice，就发送一次 full-content change；不能把若干 preedit model versions伪装成 canonical incremental versions，也不能为了避免 full sync 做 whole-file diff。

Monaco composition start/end、最后一个 input event 与 selection event 的平台顺序必须用 macOS 中文 IME 真实窗口测试固定；adapter 以 composition ID + model version 去重，不能靠 timeout 或“相同文本”猜事件。Active composition 期间普通 LSP providers 返回 deferred/empty，不把 preedit model version 发给 canonical LSP document；若 future feature 需要 preedit LSP，使用独立 virtual document/version。任何 external sync、tool insert、finish、undo 或 model dispose 都不能穿透 active composition。

### 插入与直接工具

Symbols、Fonts、Citations、Resources 以及未来的 Fletcher/CeTZ insert command 都面向当前 `EditTarget`，不以 Document input handler 为默认入口。Target 按最后一个真实 editing owner 解析:

1. Lens/edit session 正在编辑时，修改 session-local source selection；
2. Source active 时，捕获当前 Monaco file/selection set；直接插入可对全部 non-overlapping selections 提交一笔 canonical EditCommand；
3. Document active 时，使用 provider-backed Document SourceSelection 提交 canonical EditCommand。

- Tool popover 获取焦点不改变最后 editing owner；
- Source/Lens target 无效时不能回退到 Document 或 offset 0；
- 连续插入后 target 更新到新的 resulting selection，工具可以重复插入；
- multi-selection direct insert 对每个 selection 分别查询 mode/style capability并在同一 initial version 上生成 non-overlapping splices；不能把 primary 的 `modeAt` 结果套给其它 cursors。任一 capability stale/unsupported 时整笔拒绝或明确要求单 selection；
- mode/style query 使用 target 对应的完整 workspace/session snapshot，不能只看隔离的 Lens 字符串；
- Symbol mode 使用 Tinymist `modeAt`；
- target stale 时刷新/拒绝，不猜测；
- 工具不伪装 keyboard input，不进入 anchor/composition state。

需要 preview/cancel 的 Fletcher/CeTZ builder 可以从 Source、Lens 或 Document target 打开 EditSession；简单插入则直接生成 EditCommand。Document 在这里仍只是受约束 source edit adapter，不拥有独立插入语义。

### 可视化结构工具

Table、matrix、formula、diagram、plot 等使用统一模式:

1. provider 对 source selection 执行 `probe`；collapsed selection 可以返回 insertion capability，expanded selection 可以返回 existing semantic target；
2. supported target 打开 visual-tool EditSession；
3. UI state 可以是工具私有、可丢弃的 form model；
4. preview 由该 session 生成的 Typst edit 真实编译；
5. commit 返回一笔 versioned WorkspaceEdit；cancel 无 source side effect；
6. unsupported 进入 Lens/Source。

工具不能把整个文档转换成自己的 AST，也不能为了重新打开 UI 注入隐藏标记。Insertion-only builder 是合法的；声称能编辑已有结构时必须有 provider-backed round-trip 测试。

### Package visual editor plugins

未来插件重点是为某个 Typst package 提供可视化编辑适配，例如 Tablem、Fletcher、CeTZ、Lilaq 或 Touying。它不是新的 document model，而是三个可组合职责: provider-backed package/target probe、package-specific source codec、可复用 visual surface。这里先规定边界，不提前固定插件 TypeScript runtime API。

- Tinymist/provider 解析真实 import、binding、package identity、source range 与 version；插件不能用函数名 regex 猜 package。
- Plugin `decode` 可以把它明确支持的 source shape 转成可丢弃 UI model；共享 table/diagram editor 可以由多个 package codec 复用。
- Plugin `encode` 返回 versioned WorkspaceEdit，并通过真实 package compile 与 round-trip fixture 验证 escaping、merging、alignment 等规则。
- 同一 package 的合法 source 若超出 codec 支持范围，`probe/decode` 返回 unsupported，回到 Lens/Source，不 normalization 或近似重写。
- 插入型插件可以从 collapsed Source/Lens/Document selection 创建初始 session；编辑型插件从 provider-confirmed expanded target 创建 session。两者使用相同 lifecycle 和 WorkspaceEdit commit。

插件 runtime 若加入，只暴露 read-only workspace snapshot/selection/provider query、受控 UI registration 和 WorkspaceEdit return。插件不能直接 mutate EditorState、Monaco model、SVG DOM、history 或 persistence。插件私有 state 不进入文件，除非它明确生成普通 workspace resource，且项目在没有插件时仍是合法 Typst workspace。

## Provider ownership

以下语义必须由 Tinymist/Typst-aware provider 返回 target 或 edit:

- mode/style/source context；
- heading/list/enum/term marker 与 on-enter；
- empty structure slot、degrade 与邻接 structure；
- selection range/parent chain；
- label/reference attach、rename、format、code action；
- table/math/figure 等 visual-tool target；
- visible/invisible/coarse target 与 navigation。

Renderer 只允许 lexical/UI 判断，例如空字符串、collapsed selection、Unicode text boundary 或是否存在 whitespace；它不能据此断言 Typst structure。

## 禁止重新引入的旧结构

已经迁移的路径与后续迁移都应删除旧结构，而不是包一层兼容:

- `EditorState.source` 与 workspace main source 的双份 canonical state；
- 普通 Document `pendingSourcePatch` 和 render-success commit；
- Lens/IME/anchor 共用一个 pending union；
- `commitPendingSourcePatch` 与各入口重复 patch 逻辑；
- Source `onChange(fullString)` shared-history 路径；
- `selectedSourceRange + boxes + positions + target flags` 的非法组合；
- renderer/sidecar 的 heading/list/empty-slot regex semantic fallback；
- Symbol/Lens/table 等工具各自维护的插入历史与光标 fallback；
- Electron generic undo role 绕过 editor command router。

目标不是在旧代码旁增加一个 framework，而是让统一入口落地一条路径，就删除对应旧路径。

## 可行性结论与明确不做

这套方案可以在现有技术边界内渐进落地:

- 当前 pure package 保留 WorkspaceEdit normalization、version/range validation 与 provider types；canonical buffer/undo 移到 renderer 的 `WorkspaceSourceRepository` + `MonacoUndoAdapter`，因为 Monaco 是 browser-side stateful service；
- 当前 `applyAtomicSourceEdit` 已证明 exact range 工具 edit 可以立即 canonical；
- Source/Lens 已有真实 Monaco model 与 Tinymist LSP；当前 Source 已会复用 URI model，但 unmount 时 dispose、自外部 `source` 用 `setValue`、`onChange(fullString)` 回写，需要把 model ownership 从 React component 上移到 repository；
- 固定的 Monaco 0.55.1 已包含 text edit compression、space-aware typing boundary、delete grouping、cursor state、`UndoRedoService` 与 `MultiModelEditStackElement`，无需从零实现；
- Tinymist 已有 incremental `Source::edit`、memory file update、onEnter、WorkspaceEdit 与 semantic queries；
- typst.ts/Tinymist preview 已有 long-lived/incremental 基础，compile queue 只需改 identity 与 sync boundary。

真正需要谨慎实现但范围明确的部分只有 stable model ownership、private undo adapter contract、composition overlay、headless Document selection restoration、resource operation 与 external disk conflict。它们都围绕 source/version/edit，不要求 Tylina AST。

明确不做:

- 不把 Monaco model 当 Typst AST 或 Document model；它只实现 canonical Typst source text buffer；
- 不让 feature code 直接 import Monaco private service；只有固定版本、可替换、带 contract/upgrade test 的 adapter 可以；
- 不再维护一套与 Monaco 并行的 `HistoryState`/forward/inverse stack；
- 不实现通用 OT/CRDT/自动 stale-selection rebase；
- 不建立 transaction event log、插件 document schema 或全局 nested editor framework；
- 不让 compile success gate source commit；
- 不为某个 package/key sequence/whitespace shape 增加 renderer semantic special case。

## 渐进迁移

### 0. Characterization

先固化当前失败状态转移:

- Symbol -> Math Lens -> Right 后发生 owned blur 仍只 commit 一次；
- compile pending 时 undo；
- Source 输入 `abc def` 分两次自然撤销，连续 Backspace/Delete 各一次撤销，并且结果不受 compile 时序影响；
- Source/Document 来回切换、可见 editor unmount/remount 后 undo stack 与 selection 保留；
- Source native undo 只产生一个 repository revision，不产生新 history entry；
- multi-file WorkspaceEdit 任一相关文件 undo 都原子恢复全部文件；
- macOS 中文 IME preedit/cancel/commit 在 Source、Document、Lens 的 source/revision/undo 次数正确；
- anchor + IME、anchor + Lens 的 identity 不互相覆盖。

### 1. Repository contract（尚不接 production writer）

- 先实现并测试 repository、snapshot、version、single-file apply 与 subscription contract，但 production 仍由旧 state 完整持有；不能把旧 source change 双向 mirror 到一个半启用 repository；
- contract 覆盖同 task 连续 changes、lazy text snapshot、workspace dispose、stale command 与 subscriber reentrancy；
- 这一阶段的新 repository 不连接 compile、persistence 或 UI，因此没有 canonical ownership 模糊。

### 2. Monaco undo adapter contract（尚不替换旧 history）

- 在隔离 fixture models 上封装 private undo service、single/atomic-workspace elements、resource preflight、selection result 与 invalidation；锁定 Monaco 版本并加入 Vite/Electron contract tests；
- 验证 Source native grouping、Document boundary、composition snapshot、diverged-resource conflict 和无 split/flush；
- 此阶段不能同时让旧 `HistoryState` 与 adapter 记录真实用户 action；
- 在隔离 bootstrap 中验证 `MonacoWorkspaceEditBridge` 确实是 rename/code-action controller 取得的同一 bulk service，跨文件 edit 只产生一个 atomic element；production cutover 前只绑定 test repository proxy。

### 3. Canonical cutover barrier

- 在同一 integration 阶段把 Source native changes、Document canonical commit、Lens/IME commit、atomic tools、workspace/file actions 与 undo/redo 全部切到 repository/adapter；
- workspace open/materialize 开始由 repository 持有 stable models，Source view 改为 attach/detach editor 而不 dispose model；
- compile、Tinymist/LSP sync、autosave/export 改订阅 repository snapshot/revision；React `EditorState.source/workspace.files` 若暂时保留，只能是 repository 的只读 projection，不能被 reducer 独立写；
- 同时删除 production `applySourcePatchTransaction`/custom `HistoryState` writer 与 prop-driven `setValue`/`onChange(fullString)` 回写。旧 pending draft 可以暂时保留为 transient interaction state，但 commit 只能走 repository；
- cutover 可在一个开发分支内分小代码步骤完成，但不能把双 writer/双 history 的中间状态作为可合并 commit。通过全量 source/history characterization 后才结束该 barrier。

### 4. Lens session identity

- 抽出最小 EditSession reducer；删除未绑定 session 的 pending-finish boolean。
- Right/Enter/check/outside pointer 统一原子 finish command；owned blur 不 finish。
- 用 controller regression 和真实 Electron focus/blur 验证。

### 5. 普通 Document edit 立即 canonical

- typing/delete/paste/Enter 直接走 kernel；
- compile reducer 不再 commit source/undo；
- persistence 立即观察 workspace revision；
- 删除普通 Document pending draft。

### 6. Source/Lens Monaco surface adapter

- 共用 editor binding、content/selection/composition envelope 与 LSP registrations；
- Source attach canonical model，Lens attach session-local model；
- 覆盖 paste、completion/snippet、tool edit、IME 与 recovery sync；Source/Lens 的 bulk edits 都通过启动时注册的 `MonacoWorkspaceEditBridge`，canonical undo service 只有一份。

### 7. 拆分 edit session、composition、anchor 与 feedback

- `EditSession` 只容纳 Lens/visual-tool；CompositionSession 可叠加在 workspace 或 EditSession；
- anchor 独立为 ViewProjection；
- feedback 改为 discriminated union；
- 删除 `pendingSourcePatch`。

### 8. Provider edit 能力

- 先复用 Tinymist onEnter、selection/rename/format/code action；
- 再按真实 fixture 增加缺失的 Document target/edit commands；
- 每迁一项删除 renderer/sidecar heuristic。

### 9. Compile/mapping identity

- 使用 workspace revision + edit-session/composition/anchor ID/version；
- queue key 只 dedupe，不承担 correctness identity；
- sidecar frame、renderer job 与 mapping query 拒绝 stale result。

### 10. Visual tools 与插件边界

- 先用一个 table/matrix fixture 验证 `probe -> edit session -> WorkspaceEdit -> fallback`；
- 只有真实第二个工具证明需要时才抽公共 tool API；
- 插件 API 后置，不为假想扩展预建 runtime。

## 必须通过的验收

- 任意已有 Typst project 不转换源码即可打开、Source 编辑、保存和编译。
- Unsupported package structure 仍可 Lens/Source 编辑，不损坏源码。
- Document、tool 与 Lens/IME commit 对同一 file/revision 使用同一个 repository/WorkspaceEdit kernel；Source 原生命令直接修改该 repository 持有的同一 model，不经过第二份 patch state。
- 同一 browser task/React batch 内输入 `t e s t`，Document、Source 与 Lens 最终都包含完整 `test`，file/session version 连续推进四次。
- Source 输入 `abc def` 的 Cmd+Z 先撤销 ` def` 再撤销 `abc`；Document 对齐同一分组语义；连续 Backspace/Delete 各按连续段撤销，且与 compile 次数无关。
- 输入 `test` 后连续 Backspace 三次只剩 `t`，一次 Cmd+Z 恢复完整 `test`；下一次 Cmd+Z 才撤销输入段。Source、Document 都覆盖。
- Source multi-cursor typing/tool insert 是一笔原子 edit，undo 恢复全部文本与 selections；不支持 multi-selection 的 semantic tool 明确禁用。
- Lens 内 undo 只改 session-local source；finish 后 canonical model 只有一个 undo element。
- Boundary finish 与 owned blur 不重复提交，旧 session/result 无法修改新 session。
- IME preedit 不形成 Tylina completed action；Source/Lens 的 native undo grouping、cancel/no-op 与 redo 语义由 pinned Monaco characterization 固定。Repository/session 只在 final text 改变时各推进一次，Document composition end 只形成一次 standalone action。
- Anchor 不进 source、history、Monaco canonical model、clipboard 或 persistence。
- Tool target stale 时 reject/refresh，不猜 offset。
- Multi-file LSP edit all-or-nothing；任一 version/range stale 则整笔拒绝。
- Compile failed 后 accepted source 仍 autosave、undoable，last-successful preview 不映射新 source。
- Table/diagram visual editor 删除 UI 后，生成的 Typst source 仍可独立维护。
- Electron 真实窗口验证 caret、selection、focus、Lens、IME、menu undo 与 Monaco sync。

## 迁移纪律

- 不进行一次性 EditorState 大重写。
- 每阶段先写最小失败 regression，再迁一条 production path，再删除旧 path。
- 不同时维护两份可写 canonical source 或两套 canonical history。
- 不因一个 sample function、package、whitespace shape 或 key sequence 添加特例。
- 新抽象必须被至少两个真实调用方需要；不能为了假想插件预建 runtime 或 schema。
- Private Monaco/Tinymist implementation 只能作为研究证据；生产依赖使用稳定 public/LSP boundary，除非有独立 adapter、固定版本与真实升级测试证明必要。
