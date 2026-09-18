# Tylina MCP 工具契约

## 统一命令入口

Tylina 对外只有一个 `tylina` 工具，输入为 `{command, args}`，补充宿主缺少的文档能力。
Native Agent 使用自身 read/edit/write 和进程工具；浏览器 harness 补充普通文件工具，
不把这些工具再次包装为 Tylina 子命令。Skills 通过资源路径交给宿主读取。
`help` 返回当前宿主的简短能力索引；`help` 加 `args.command` 返回一个命令的完整参数 schema。
共享 SDK 的 `createTylinaCommandClient` 用同一协议组合调用，保留图像、错误与取消信号。
命令映射由 `packages/agent-tools/src/commands.ts` 维护；下文的 `tylina_*` 名称是内部操作标识，
不再逐个注册到模型上下文。新增能力增加子命令，不增加对外 MCP 工具。
聚合入口不能声明为只读；单个操作的只读、写入及外部资源属性在 help 中独立说明。

SDK CLI 的 `tylina mcp` 使用官方 MCP transport 连接显式授权的 HTTP 或 stdio 编辑器端点。
`--connection` 只读取用户明确指定的 JSON 文件中的 `mcpServers.tylina`，不自动发现项目配置，
不启动其它服务器；stdio 执行明确配置的 executable 与参数，不拼接 shell 命令。
配置文件、独立工作区和 HTTP 环境变量三种入口互斥，拒绝禁用或歧义配置。
相对 `cwd` 基于配置文件目录，环境值保持字面量；`env_vars` 只转发明确列出的现有进程变量。
只转发该端点的单一 `tylina` 定义、session instructions、图像与结构化结果，不生成第二份能力目录。
请求取消传递到编辑器；stdin EOF 或进程停止关闭连接，不能重试修改或自动绑定别的工作区。
关闭时先终止该客户端的 legacy HTTP session，释放服务端未结束操作和会话名额，再关闭 transport；
端点失联时使用有界关闭期限，不能无限等待清理回执。
Electron 的 Agent 侧栏提供「连接外部 Agent」图标，可直接导出当前工作区的标准 MCP JSON，
不要求创建内置 AI 会话。导出前由 renderer 确认当前工作区；不可用路径不能退回用户主目录。
配置使用当前应用的 stdio 入口，凭据只写入用户选择的新文件，权限为 0600；不覆盖现有文件。
同一入口可以撤销该工作区的外部连接；重新导出成功后才替换旧授权，失败保留旧连接。
撤销取消该授权的在途控制请求并拒绝后续调用，排队操作执行前检查取消；
已接受的文档修改保留，仍可通过正常 Undo 恢复。窗口关闭撤销其外部连接，不影响其它授权。
stdout 只输出协议；连接错误使用不反射凭据的诊断。最多允许 16 个并发调用和 512 KiB 参数。
CLI 也可用 `--workspace` 和可选的 `--main` 创建独立磁盘命令连接，不启动编辑器窗口或模型。
它与 `TYLINA_MCP_URL` 互斥；`--main` 是工作区相对路径，不扫描仓库猜测入口。
`tylina-sdk/local` 的 `openTylinaWorkspace` 与 HTTP 连接共用 `TylinaCommandConnection`，
stdio 只承载该连接的单一命令入口。独立模式不能读取编辑器未保存的输入、选区或 History。
当前提供主文件选择、二进制文档导入、真实 Typst expression evaluation、inspection、渲染
和 PDF/PNG/SVG/PPTX 导出，
安装受信的打包资源后才提供 Skills；不广告尚未接入的视图命令。
独立模板命令共用 Node registry 与精确包解析：Universe 由 Tinymist 获取，内置主题来自受信资源包。
创建模板走共享文件事务，不覆盖冲突文件，也不自动切换 main；相同文件在发布时再次检查。
只在请求模板命令时加载目录，部分失败返回不可用来源；可用 metadata 缓存五分钟，降级结果十秒后重试。
目录响应最多 16 MiB，目录请求最多十秒；物化限制 2048 个文件、4096 个条目、32 层和 64 MiB 模板内容。
SDK 可禁用模板能力；取消传至请求独有的下载或 LSP owner，不能在取消后开始发布。
主文件选择只在当前进程中保留；无 main 的工作区可创建文件，再验证和选择 main。
脚本、进程及运行时准备属于宿主能力，不在统一 Tylina 命令目录中。
独立命令默认 120 秒期限，SDK 可设置；超时和取消传至实际引擎或文件事务，关闭等待已拥有的工作收口。
文件命令使用共享 Node 路径边界和按文件原子发布；宿主内部完成不透明版本检查、
最终冲突检查与受保护的失败恢复。
同一进程中的 Node workspace store 和独立连接共享 root 发布队列，
避免两个旧版本的写入交错。
外部写入仍逐文件检查；多文件发布不是文件系统级原子事务，恢复冲突时必须检查当前文件，不自动重试。
只读取请求文件及其父目录 metadata；文件系统模式的 native 编译器按需读取依赖。
这些能力已在本地 native SDK、独立 tarball CLI/stdio 中验证；native SDK 的两种 PPTX
路径分别复用真实 PNG 页面和 compiled frame model，并保留合法的 PDFPC 演讲者备注。
外部 Codex 已通过独立 stdio 完成报告局部编辑、真实页面图像检查和 PDF/PNG/SVG 导出；
验收独立重编译输出，确认单页及原始数据保留，不以 Agent 的完成说明代替产物检查。
这不覆盖 live editor 选区、其它 Agent 客户端或跨平台；匹配版本的发布仍待完成。

`view.state`（内部 `tylina_view_state`）读取当前已提交的界面状态，不触发编译或文件读取。
`view.set`（内部 `tylina_set_view`）使用 `{target, value}` 显式设置视图：
`mode` 接受 `document` 或 `split`，`slides`、`workspace`、`agent`、`terminal`、`templates` 接受布尔值。
`workspaceView` 接受 `workspaces` / `files`，表示侧栏基础视图；工具面可以覆盖它。
`sidebarTool` 接受 `none` / `outline` / `thumbnails` / `bibliography` / `labels` / `nodes` / `git`；
先打开 `workspace` 再选择工具，收起侧栏后未挂载的工具状态为 `null`。
`history` 接受 `closed` / `edits` / `git`；`zoom` 接受 0.1 到 10 的倍率，1 复用原有缩放重置。
返回 `null` 的界面能力在当前宿主不可用。具体子视图也须由宿主提供，
例如 Electron 尚无 Git adapter，Git 面板和 Git 历史会明确拒绝，不能以空界面冒充成功。
Agent/Terminal 值表示面板是否打开，
不表示焦点或被其他界面遮盖时的可见性。
操作复用已有 controller 和焦点恢复逻辑，等待 React 提交所需状态后才返回；
工作区变更、相反设置、取消和确认超时会结束等待，不回放旧请求或自动撤销已应用的状态。
临时编辑器、IME 或结构拖动期间拒绝模式切换及会移焦的 Agent、Terminal、模板、Git 和历史打开操作。
命令不进入编译或文件导出队列；观察到面板打开不表示其异步历史、索引或缩略图已经加载完毕。
这组视图命令尚不包含设置或宿主窗口操作；放映由独立的 `presenter` 子命令管理。

`presenter`（内部 `tylina_presenter`）复用共享放映控制器，支持 `state` / `start` / `jump` / `stop`。
`start` 可带一基物理页 `page`，立即返回准备状态；不能把 `preparing` 当作已显示观众窗口。
浏览器返回 `user-action-required`，只显示现有演示界面中的开始按钮；
用户点击后才创建弹窗并编译，不借用模型请求残留的浏览器激活状态。
无需轮询等待用户点击；Electron 可以直接准备，后续 `state` 返回实际进度、页码和全屏状态。
DSH 的界面仍在浏览器中，即使用 Native 编译，也需要同一个用户手势入口。
每次演示有独立 `operationId`，准备中重复启动复用同一次请求；`jump` 和 `stop` 必须提供该标识。
切换 main、工作区或重新启动后，旧标识不能修改新的放映。跳页用一基物理页，超出 deck 时由原导航器夹紧。
`stop` 等待宿主停止调用结束；`error` 保留真实失败原因。取消 RPC 不撤销已接受的操作，先读取状态再决定停止。
准备取消释放窗口，并取消所属 SVG 编译、LSP 初始化、资源同步、main 绑定与备注查询。
共享初始化仍有其它调用需要时继续执行；取消的准备不再发送后续查询，迟到 deck 不能打开窗口。
立即重试建立新的请求所有者，不能复用尚在结束的已取消初始化。
备注缺失是正常空查询结果；无效或重复的 PDFPC 记录及真实查询失败进入 `error`，不能伪报 `active`。
准备中的引擎任务被用户取消时返回 `idle`，不会把取消当成缺失备注继续启动放映。
独立磁盘 SDK 没有窗口，不在 help 中提供该命令。

Electron 的控制请求在连接断开、超时或服务关闭时取消对应 renderer 等待。
IPC 只传递 request id，renderer 自己创建 AbortSignal，不能把 signal 对象穿过 contextBridge。
`document.setMain` 和 `document.export` 从命令入口传递取消信号；
尚未执行的操作、迟到的文件读取和导出编译结果不能在取消后切换 main 或开始写出文件。
导出编译的取消传递至语言服务；已执行的 UI 操作或文件写入不自动回滚，也不自动重试。
已开始的文件写入由原有持久化边界完成；视图查询与设置继续独立于文件操作队列。
只读文档命令把取消信号传至 main 查询、源码快照、依赖读取和直接编译 transport。
取消不是 invalid-document 诊断，迟到的成功编译不能作为验证回执返回。
Native MCP 的 sidecar 与 Web WASM 的 Worker 由各自引擎所有者终止，当前实例中的 pending 请求一并结束；
下一次显式请求重新启动引擎，不回放旧检查。已经完成的请求移除取消监听，不能误停后续工作。
SDK 嵌入与 DSH native socket 同样传递 compiler/commands 请求的取消，并等待接收端结束。
宿主按需文件读取保留共享调用的需求，最后一个调用取消时中止 I/O；迟到结果不能进入工作区。

`editor.state` 对应内部 `tylina_editor_context`，通过当前编辑器读取 mode、surface、active/main file、
revision 和 selection/caret。正文选区返回零基 UTF-16 半开范围与最多 32768 字符；
内部文件版本不出现在 Agent 选区回执中，不要求模型手工计算。
超长选区明确截断。Source 使用当前 Monaco model，Document 使用真实 source-backed range。
切换聊天焦点不清除选择；过期 model、不同文件或不能映射时返回 unavailable，不猜测选中文字。
Lens 草稿以 draft 标记，没有 canonical 文件版本，范围只属于该临时编辑器。

浏览器 `edit` 使用 DSH 通用的 file_path、old_string、new_string 和可选 replace_all；
默认要求原文精确且唯一匹配。
文件 owner 不注册第二套 `tylina_read_file`／`tylina_edit_file` 等 Agent 工具；
Web Agent 只看到普通 `read`／`edit`／`write`／`remove`／`list`；
Native Agent 使用宿主自带文件工具。
宿主 adapter 在内部保留不透明版本并执行范围替换；
范围全部相对于同一原始 source，拒绝重叠、越界、拆分 UTF-16 surrogate pair 和过期内容；
验证后经既有 workspace write transaction 一次提交，保留 History、换行策略和 Visual Diff。
浏览器文件工具读取 canonical memory；Native Agent 使用宿主文件编辑与既有外部修改接收机制。
Electron 的原生持久化和浏览器工作区事务仍由各自宿主负责，
不共用磁盘路径或建立第二份可写状态。
浏览器 `edit`、`write` 和 `remove` 默认先把候选文件集交给真实 Tinymist 编译 current main；
只有候选 workspace 编译成功才发布 canonical mutation。
当前 main 已经编译失败时，候选状态仍必须一次修复成功，不得用“没有变得更差”放行。
`allow_compile_errors: true` 是明确的中间状态旁路；回执必须标记 `skipped-explicitly`，
不能把旁路冒充为编译成功。
工作区没有可用 current main 时可以发布文件变更，但回执必须标记 `unavailable-no-main`；
后续仍需选择 main 并取得真实 validation 回执，才能宣称文档可用。
浏览器 `list` 按目录获取直接子项的 metadata，`read` 才按需载入文件；
首次读取保留已有 Undo。
目录的 structured page 和模型可读投影都必须有界；
有更多项时显式返回 cursor 或 offset，不在投影层扫描、拼接或隐藏枚举余下目录。
内部 Node 文件 provider 使用分页，最多 256 项，返回未知总数 `total: null` 和 `nextCursor`。
后续请求保持 directory 并传 cursor，不能改用 offset；
目录变化后拒绝续页，调用方重新开始发现。
游标不持有进程或目录句柄，可跨独立 CLI 调用；
Node 略过此前的名称，只读取本页元信息，不缓存完整索引。
最后一个满页之后可能还有空结束页。内存列表继续使用 nextOffset；
嵌入文件树与 DSH 的 provider 分页尚未接通。
文件读取和内部版本计算后再次核对 workspace lifetime，
最终同步提交前校验文件内容与 transient editor。
Electron 写入回执区分 `applied` 与 `saved`；
保存失败保留已应用修改，不能重放命令或静默回滚。
连接编辑器时，`workspace.save` 经同一控制通道调用 durability owner，保存当前 canonical 内容，
不修改 source、不增加 History、不触发 Save As，也不编译或推送 Git。
返回 `saved` 与可用的 `persistenceError`；
保存失败后重试此命令，不能重新执行已应用的编辑。
冲突仍需用户审阅；取消前尚未开始的保存不执行，
已开始的写入正常收口，不能把取消当作回滚。
独立磁盘命令直接持久化文件，没有编辑器待保存状态，不在 help 中提供 `workspace.save`。
当前 Electron 文件修改要求已打开 main；删除当前 main 前需显式切换另一个 main。
无 main 工作区的修改与完整生命周期验收仍在任务清单中。

## 定位

Electron 为每个新建或恢复的 Agent session 注入一个内置 stdio MCP server。
文件命令和文档 inspection 读取该 session 对应编辑器的 canonical source，包括未保存内容。
Inspection 通过受认证通道取得一次源码快照，复用 native Tinymist 验证、结构查询和页面渲染；
不触发保存，不包含 IME、Lens、anchor 或动画中的临时 preview source。
快照只传已加载的 source/resource bytes，不传目录树；只在明确检查另一份源码时按需读取该文件。
原生编译器从 session 的物理 root 按需读取其余依赖；Draft 的 virtual identity 不进入原生路径。
独立 native inspection 复用共享 Node FS 的有界读取与路径策略，只读取明确请求的源码；
目录发现留给 `file.list`，不因根目录的无关文件数量阻止编译。
`workspace.info` 的文件计数标记 `fileCountsScope: known`，只计入本次 inspection 已知文件，不冒充全仓库统计。

工具参数、默认值、annotations、结构化结果和图像投影由 `packages/agent-tools` 共用。
每个工具结果分为三层：canonical structured value 在 schema 和 transport 预算内保留稳定结构；
模型可读文本只投影完成下一步所需的语义；UI renderer 独立生成标题、目标、状态与摘要。
模型文本与 UI 默认视图不得用完整 `JSON.stringify` 代替语义投影；
列表、嵌套集合、单个字符串与整体文本分别设限，截断时说明如何缩小查询或继续分页。
宿主收到同一模型响应中的工具批次时，会保留独立调用的并发机会；
已声明的结果依赖会被延后。
例如 `skill.read` 后的模板发现、`template.list` 后的检查或创建、`package.list` 后的包检查，
以及 `render.summary`／`render.overview` 后的 `render.page`，必须在下一次模型请求中重新发起。
被延后的调用返回可读的可重试错误，不执行副作用；
模型不能通过把依赖调用放进同一批来绕过顺序。
浏览器 function calling 使用同一 registry；memory snapshot adapter 捕获当前 canonical bytes，
并通过真实 WASM provider 读取语义和渲染结果。宿主集成分别拥有控制通道与生命周期。

MCP initialize instructions 同时加载一次 `typst-authoring/SKILL.md`，
作为整个 ACP session 的 Typst authoring contract。
普通用户 prompt 不重复携带该正文。Web 显式选择领域 Skill 时，
浏览器宿主在本轮进入 running 且取消信号生效后，
预载 active snapshot 中的顶层 `SKILL.md`；
模型不再用 `skill.read` 重读该入口。
显式选择的 Native Agent 任务通过自己的 Skill loader 或只读资源工具
直接读取一次对应顶层入口。
入口选中的精确引用、`package.list` 的 Skill／recipe route 或 `skill.list`
仍返回 canonical portable relative path，再按需使用只读资源工具。
宿主不暴露绝对路径，也不预载整个 reference tree。

Electron 的文件修改通过 renderer 现有 external-edit transaction 接入 History 和 Visual Diff；
自动保存与显式工具保存复用 workspace durability owner，Draft 原地保存不打开 Save As。
Draft 的选区由 `editor.state` 提供，文件修改沿用宿主工具；删除和恢复使用共享 Undo／Redo，
持久化写入其物理存储目录，重启后仍保留 Draft 身份和最终文件集合。
Web/DSH 保留既有 canonical workspace transaction。所有宿主都不建立第二份 workspace state。
切换 main 复用 renderer 的 workspace session transaction；
导出复用 renderer 的 Tinymist export pipeline 与 main process 文件写入边界。
模板 inspection 只读取 Template Registry 选中的精确版本；
它可以填充 Tinymist package cache，但不会自行向 workspace 写入模板文件。
模板物化由主进程把同一个精确版本安全复制到当前 session workspace，
再由既有 watcher、History 与 Visual Diff 接收 canonical 变化。

## 工具目录

### Workspace 与控制

- `tylina_workspace_info`：返回 workspace root、live main file、main 是否可用，
  以及已知的 source/resource 文件数量。Packaged resource host path 不进入回执。
- `tylina_set_main_file`：接收 canonical workspace-relative `.typ` 路径；
  先用真实 Typst/Tinymist 编译候选文档，成功后才请求当前 Tylina 窗口切换 main。
  返回 previous main 与确认后的 current main。
- `tylina_export_document`：导出 live main，支持 `pdf`、`png`、`svg`、`pptx-visual`
  与 `pptx-editable`。PDF/PPTX destination 是 workspace-relative 单文件；PNG/SVG destination 是目录。
  图片型 PPTX 保持页面视觉；实验性可编辑 PPTX
  把 compiler 判定安全的普通文本、simple inline math、
  独立图片和实色矩形变成 PowerPoint object。
  Text runs 只有在 paragraph Tag 与 line frame 共同证明 ownership、measure 和 alignment 时才合并。
  同页、同样式且没有显式分行或 inline layout 的普通段落使用 native PowerPoint reflow/justify；
  可证明属于同段且 line box 一致的显式物理分行在一个 fixed text box 内使用 soft break，
  其它 text 保留独立 compiler line、isolated object 或有序矢量／PNG residual layer。
  工具不生成逐词 fragment，也不按 SVG、baseline 或坐标猜测段落。
  文本回退不会移除真实 Frame 中仍可证明且未裁剪的外部／页内 link overlay。
  Complex math、裁剪、旋转和复杂绘制同样保留为 residual layer。
  默认拒绝已有 destination；只有显式 `overwrite: true` 才允许替换。
- `tylina_import_document`：读取一个明确的 workspace-relative PDF、DOCX、PPTX 或 XLSX，
  复用共享 `document-formats` adapter 提取 conservative Markdown，并写入明确的 `.md` destination。
  source 在单次调用内固定为一次 canonical binary snapshot；destination 必须是新的 `.md` 文件。
  结果通过普通文件 transaction 进入 History 和持久化；
  替换已有内容应使用 Agent 的普通文件工具。
  扫描 PDF 未完整识别时默认只返回 `ocr-required` 和有界 receipt，不创建不完整文件；
  Agent 必须显式选择本机 OCR 语言，或设置 `allowIncomplete` 才能发布部分结果。
  OCR 只使用宿主提供的固定 worker、WASM core 与语言模型，不接受调用方提供的 runtime path，
  不退回网络 OCR。Markdown 超过 Agent write budget 时拒绝，改由编辑器 Import Content 处理。
  Web 解析运行在 ingestion Worker；Node、独立 SDK 与 DSH 复用同一 adapter。
  发布包中的 Node 主模块、worker、WASM core 和模型均来自同一固定 Web assets 版本；
  Electron 使用 unpacked physical assets，不能依赖 `app.asar` 内部路径碰巧可被 worker 读取。
  Web、DSH、Electron 与 standalone SDK 使用相同参数；Agent 不读取或回传内部文件版本。

### 文档结构与验证

- `tylina_validate_document`：真实编译 live main，返回有界 diagnostics、hints 与一基 source range；
  `valid: false` 同时标记为失败的 MCP tool result，不能显示为成功步骤。
- `tylina_evaluate_document`：在 current main 的成功编译 snapshot 上执行一个 Typst code-mode expression；
  使用同一个 compiler world、标准库与 document introspector，local scope 为空，
  与 `typst eval --in` 的核心语义一致。输入最多 64 KiB，JSON 结果最多 512 KiB；
  返回 main file、value 与有界 warnings，错误使用真实 Typst evaluation diagnostic。
  它只读 canonical source，但 expression 可能按正常编译规则读取 workspace 或获取 package，
  因此 annotation 同时声明 read-only 与 open-world。
- `tylina_document_outline`：返回 main source 中 provider-derived headings、level 与一基 source location。
- `tylina_semantic_targets`：返回指定 `.typ` source 中 provider-backed structural targets；
  可按 provider node kind 过滤。
- `tylina_render_summary`：返回 live main 的页面数量与 point 尺寸，不传输 SVG。
- `tylina_render_overview`：从一基起始页返回最多八张 36–72 PPI PNG；
  用于先定位页面，再请求细节。
- `tylina_render_page`：按一基页号返回一张 12–288 PPI PNG，默认 72 PPI。
  72 PPI 足够检查布局、溢出与层次；Agent 只有在小字或细节确实需要时才请求更高的
  显式 PPI。文本 JSON 回执包含有界页面 metadata，image content 携带实际 PNG；
  structured receipt 不重复 Base64 或内部版本。

### Catalog 与 Skills

- `tylina_list_packages`：搜索官方 Typst Universe preview package index 的最新版本 metadata，
  包含非 template package，并支持 query、category、discipline、offset 和 limit。
  结果返回 exact spec、entrypoint、compiler compatibility、license、provenance、template 标记，
  以及 `_shared/packages/skill-map.json` 给出的相关 Skill paths 和可选 pinned recipe path。
  Agent 只按选择结果渐进读取对应 Skill 或 recipe；metadata 不是修改 source 或添加依赖的授权。
- `tylina_inspect_package`：只接受 `package.list` 返回的 exact spec，按需读取该版本的
  README、`typst.toml`、entrypoint、有界文件清单，或一个明确的 package-relative UTF-8 source。
  文本最多返回 64 KiB，文件清单最多 256 项、16 层，并报告原始字节数和截断状态。
  Package source 只读，不成为 Document、Lens 或 workspace 文件，也不返回 cache path。
- `tylina_search_images`：使用 exact query 搜索 Openverse 固定公开 API，
  只允许 `public-domain` 或 `adaptable` 明确许可政策，并可选 square、tall 或 wide 比例。
  结果仅保留受控 raster candidate，返回原始作品页、归因、许可、尺寸与 Openverse preview URL；
  不返回或请求 provider-controlled 原图 URL。
  Openverse 自己也不保证 catalog license 准确，因此每项都标记 `licenseReviewRequired`，
  Agent 在发布前必须让用户复核作品页，不能自动选择或声称许可已经验证。
- `tylina_import_image`：导入一个由人工或 Agent 明确选择的 Openverse 候选。
  调用只传候选 UUID、许可政策与新的 destination；工具重新读取固定 detail endpoint，
  并核对当前 metadata 是否完整、许可是否仍满足政策，
  然后只从 Openverse 固定 preview proxy 下载最多 2 MiB 的 PNG、JPEG 或 WebP。
  redirect、空响应、MIME 与 magic bytes 不符、destination 扩展名不符
  均在写入前失败。导入结果返回当前作品页、许可和 attribution，发布前仍须人工复核。
  destination 使用 canonical workspace-relative path，并通过内部 bounded Base64 transport
  进入 create-only canonical resource transaction；替换已有资源使用 Agent 的普通文件工具，
  不在 source 自动插入引用。
- `tylina_list_templates`：读取主进程共享 Template Registry 的有界分页结果；
  结果同时包含官方 Typst Universe template package 和随应用发布的 Tylina Slides 主题，
  支持 query、category 与 discipline filter。用户明确要求查找、选择或使用模板，
  且 workspace 尚无已选 scaffold 时，
  它是 Web search、`typst init` 与手写样式之前的权威发现入口。
- `tylina_inspect_template`：只接受列表返回的精确 `spec`，并按需返回该版本的
  README 或 `theme.md`、`typst.toml`、模板入口源码、有界文件清单和预览图。
  文本携带 byte count 与截断状态；图片作为 MCP image content 返回，
  不把 base64 重复写入 structured content。
- `tylina_materialize_template`：把已选择并 inspect 的精确模板复制到当前 session workspace。
  未指定 destination 时，根目录没有内容不同的已有文件则直接物化；
  否则完整隔离到无冲突的
  `themes/<name>/` 或 `templates/<name>/`。相同文件跳过，已有空文件和非空文件都不覆盖。
  返回实际 destination、entrypoint、created、unchanged
  与 avoided conflicts，供 Agent 后续迁移内容和切换 main。
- `tylina_read_skill_resource`：按 selected catalog route、`package.list` 或 `skill.list` 给出的
  canonical portable path，读取 bundled 或已启用 user/workspace Skill 文本资源；
  不读取 workspace、package cache、二进制主题资产或任意其它宿主路径。
  `_shared/docs/index.json` 是内置 Typst 与 Touying 文档镜像的稳定发现入口；
  每个 collection index 声明 portable `resourceBase` 和 focused routes。

## 路径与 workspace 身份

所有 Agent-facing file 参数与结果使用 `/` 分隔的 canonical workspace-relative path。
不接受 absolute path、`.`、`..`、反斜杠或空 segment。
只有模板 materialization 的 directory destination 可以用单独的 `.` 明确表示 workspace root。

真实 workspace 的 MCP root 是 canonical physical root。
Draft session 的 MCP root 是 Draft storage physical root，
renderer identity 仍保持 `/drafts/<id>` virtual root。
主进程分别保存这两种身份，不能用 feature-local path rewrite 相互猜测。

控制请求使用每个 Agent session 独立的高熵 bearer token，
只发送到随机端口的 `http://127.0.0.1` endpoint。
主进程验证 token、session workspace、realpath ownership、文件类型和 active renderer sender。

## 一致性与失败

Inspection tools 在每次调用时捕获 canonical workspace，并在开始时固定一次 live main。
同一次调用不能在执行中途切换到另一个 main；快照反映读取时的 source，不承诺包含随后发生的编辑。
按需读取期间离开或重新打开同一个 workspace 都会使请求失效；取消后不再返回旧快照。
已连接编辑器的快照读取失败时不能退回磁盘旧版本，也不能重新递归扫描 workspace。
Template list 与 Gallery 共用主进程中的一个五分钟 catalog snapshot；
分页和 Gallery 过滤不会各自联网，也不会逐项解析 package。
只有 template inspect 的精确 `spec` 才通过 Tinymist 定位 exact-version template root。
Package list 使用相同官方 index URL，但保留非 template entries，
并在当前 tool service 内缓存十分钟；
请求取消会中止尚未完成的默认网络读取，失败明确返回 unavailable，不能伪装为空 catalog。
`package.list` 只读取 metadata，不逐项下载 package；`package.inspect` 才解析一个所选 exact spec。
Web 从固定官方 preview archive URL 下载且拒绝 redirect，
由 Rust/WASM 校验 manifest identity、entrypoint、归档路径和大小预算；
只把所请求文本的有界前缀与有界文件清单复制到 JavaScript。
Electron 与 standalone SDK 先让 Tinymist 解析同一 exact spec，再从其精确版本 cache root 只读导航；
cache root、native path、symlink 和特殊文件不进入回执。
Agent 可以用 inspection 核对 API，但仍不能把 list metadata 写成已经检查过源码。
Openverse search 与 import 分别独立计入上游 anonymous rate limit，不自动重试或绕过限流。
Web 直接使用 CORS-enabled public API；Electron 使用 Chromium network stack，SDK/DSH 使用宿主 fetch。
所有宿主使用相同固定 origin、无凭据、无 redirect、有界 response 与取消契约。

当前窗口已离开 session workspace、main 不存在、候选 main 编译失败、
destination 越界或已有输出未授权覆盖时，工具必须失败，
不能使用 launch-time main 或旧 preview 兜底。
模板物化同样要求该 session workspace 仍是当前窗口的 active workspace；
显式 destination 存在内容不同的已有文件、目标祖先是 symlink，
或模板超过文件与字节预算时必须失败，
不能留下半套模板或覆盖用户内容。

Agent turn 中由 ACP 报告的 `.typ` file edit 会使先前 validation receipt 失效。
只有最后一次此类 edit 之后完成、且返回 `valid: true` 的
`tylina_validate_document` 调用，才是当前 source 的成功回执。
Agent 在没有当前回执时结束，main 最多发起两次同一任务内的 verifier continuation；
仍无回执则本轮进入 error，不能伪装成 ready 或已成功交付。

`tylina_set_main_file` 不写 source；其 mutation annotation 是 non-destructive。
`tylina_export_document` 会写 workspace output，annotation 标记为 destructive，
使 Agent permission surface 可以在调用前表达文件写入风险。
`tylina_import_document` 只创建新的 destination，因此声明为 non-destructive、不可重放的 mutation；
`ocr-required` 回执没有写入；调用方补充明确的 OCR policy 后再调用。
`tylina_materialize_template` 只增加 workspace 文件，annotation 是 non-destructive mutation；
相同 workspace 状态下重复调用只会跳过 byte-identical 文件，因此 annotation 声明幂等；
若用户在两次调用之间修改文件，后一次调用仍以冲突隔离或失败保护新状态。

模板和普通 package 的 metadata、README、源码、文件名及网络错误均是不可信输入。
宿主必须按 catalog 中的 exact `spec` 重新解析 package，拒绝 caller-controlled host path、
符号链接、特殊文件和越界路径。单项文本、图片与文件清单都有固定预算；
远程缩略图只接受官方 `packages.typst.org/preview/thumbnails/` HTTPS asset。
Repository 与 thumbnail URL 只作 provenance 或 fallback，不能用 repository HEAD
替代 inspect 所选的 package version。

## 推荐工作流

创建或重构多文件 Typst 文档时：

1. 用 `tylina_workspace_info` 确认 workspace 与 current main。
2. Agent 通过自身受审计的文件编辑能力创建或修改 source/resources。
3. 保持当前入口时，用 `tylina_validate_document` 验证 current main。
   如需切换入口，先调用 `tylina_set_main_file`；该工具编译候选 main，失败时拒绝切换。
   切换成功后，再用 `tylina_validate_document` 取得新 current main 的最终回执。
   Source 后续再次变化时，旧回执立即失效，必须重新验证。
4. 用 summary → overview → page 的顺序做视觉检查。
5. 用户要求交付文件时，再调用 `tylina_export_document`。

这个顺序同样适用于 Slides Skills：模板 Draft 已有 `demo.typ` 与 `theme.md` 时，
Agent 可以生成 `main.typ`，通过 `tylina_set_main_file` 的编译门把它设为 current main，
再取得 current-main validation 回执，而不是让用户手动到 file tree 切换入口。

用户要求选择新模板、且当前 workspace 没有已选 scaffold 时：

1. 用 `tylina_list_templates` 做有界 shortlist。
2. 只对候选 exact `spec` 调用 `tylina_inspect_template`；
   先读说明与入口，只有视觉比较有帮助时才请求 thumbnail。
3. 用 `tylina_materialize_template` 把完整模板写入当前 workspace；
   文件系统能力完整的 Agent 也可以从 `tylina_workspace_info` 返回的只读 resource root
   检查资源，但不能手抄模板、静默覆盖冲突或创建第二个项目 root。
4. 根据返回的 destination 与 entrypoint 迁移内容；需要切换入口时，先用
   `tylina_set_main_file` 编译并选择候选，再用 `tylina_validate_document` 验证 current main。
