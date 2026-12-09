# Tylina 架构边界

本文档定义当前产品必须维持的系统边界。它不记录 commit 历史，也不固定尚未验证的 IPC 名称或内部类型。

## 核心不变量

1. Typst source 与 workspace resources 是唯一 canonical state。
2. Document、Split、Monaco、SVG、selection overlay、placeholder 和 lens 都是视图或 editing surface。
3. Document 语义来自真实 Typst/Tinymist 编译、frame/span、syntax tree、source mapping 或 LSP；前端不解析 Typst 结构。
4. 编译和渲染可以落后于输入，但不能阻塞、丢失、重排或重复用户编辑。
5. 任何 rendered mapping 都属于特定 source revision 与 render generation；旧 artifact 不能映射新 source。
6. 任意合法 Typst workspace 都能原样打开、自由 Source 编辑和无损保存；Tylina 不要求转换成自己的文档方言。

## Source universality

Tylina 不建立自己的 document AST、block tree、table schema、富文本 JSON 或其它 canonical 中间表示。
Typst/Tinymist syntax、semantic query 与标准 source/workspace edit 是唯一结构能力来源。

- 打开项目不 normalization、不重排源码、不注入隐藏 marker 或 Tylina metadata。
- Document 与可视化工具只编辑 provider 能证明的 source range；不能证明时降级到 Lens 或 Source，而不是猜测或拒绝打开整个项目。
- Table、math、diagram、citation 等工具可以持有可丢弃的 UI form/draft state，但 commit 必须生成可审计的 Typst source edit；
  关闭 UI 后仅凭 source 仍能完整编译和继续编辑。
- 工具编辑现有结构时必须由 Tinymist/Typst-aware provider 解析目标并生成 edit；不能从显示文本、DOM、函数名或括号扫描重建结构。
- Provider、LSP、内置工具和未来插件统一使用 versioned text edits / workspace edits。内部 offset-normalized splice 只是一种执行格式，不是文档模型。
- Nodes tree 是 provider 从特定 source snapshot 生成的可丢弃 syntax projection，
  不是可持久化或可独立编辑的 Tylina document AST。
  Opaque node identity 只在该 snapshot 中用于导航、move 与 list hierarchy planning；
  identity 与 move scope 同时绑定 file 和 source revision，renderer 不能缓存后拿它匹配新 source，
  也不能用 source preview 重建节点。匹配同 revision 的编译产物只能通过 native element span 细化 semantic kind，
  parser tree、exact source range 与 canonical ownership 不变。
  Heading 的 level 与 title 分别来自 `ast::Heading.depth()` 和 body 的 exact AST range；
  outline、Agent 与 Nodes 不能从整行 preview 删除 marker 后推断它们。
- Argument projection 直接读取真实 `ast::Arg` 与 delimiter token。
  连续 positional arguments 和连续 trailing content arguments
  只能在各自的 AST sibling group 中移动或复制；
  named、spread 与跨 delimiter group 操作必须拒绝。
  每个 argument node 可以携带 provider 从同一 AST node 得到的 typed kind、name、exact argument range、
  exact value range 与有界预览。Renderer 只能在 revision、range 和 canonical source slice 全部匹配时，
  把短 named 或 positional value 打开为 Source Lens draft；不能扫描逗号、括号、函数名或 preview
  建立参数 scope、恢复 value range 或判断可编辑性。
- Lens、Document marker 与插入工具提交 candidate replacement 前统一请求 Typst-aware source edit plan；
  词法/语法边界、必要 separator、最终 replacement 与可选 AST-confirmed expanded edit range 由 provider 生成，
  边界层把 UTF-8 range 转为 UTF-16。Renderer 先校验当前 snapshot 和 plan range；
  会改写现有 Document 结构的异步 command 还必须 materialize 完整 candidate workspace，
  通过 sidecar validation 后才能执行。Draft preview 与 canonical commit 必须使用同一 plan，
  不能分别维护空格或 delimiter 规则。
- 带参数的格式命令只把经过窄类型校验的值交给 provider；例如文字颜色由 provider 生成或更新 `text(fill: …)`，renderer 不解析已有 wrapper、参数或 content range。
- Unsupported 只表示某个可视化 surface 不能安全编辑该 target，不表示 source 或 workspace 不受支持。

## 状态分层

Tylina 同时需要三类状态，不能混写:

### Canonical workspace

- workspace root、main file、active Source file；
- 可编辑 UTF-8 workspace text，以及图片、二进制数据、字体等 byte resources；
- 已知目录元信息，与源码及资源共用 revision 和 Undo，不为目录创建伪造文本模型；
- committed source revision；
- 已接受、尚在等待 compile 的 source edit；
- stable Monaco text models 与同一 undo service 中可撤销的 source/resource actions；
- Draft、单文件或真实 workspace 的持久化身份。

### Transient editing state

- 尚未被 input bridge 接受的 browser/platform input；
- IME composition preedit；
- preview-only placeholder anchor；
- source lens draft；
- Monaco suggestion、hover 和 selection；
- 当前 editing surface、Document target 与 return target。

Transient state 可以编译预览，但不能自行成为 canonical source 或 Tylina completed history action。
Source IME preedit 可短暂存在 stable model/native edit stack 中；
repository 不把它发布为 canonical change/revision；
可以发布只读 transient snapshot 给 Editor compile state。
end/cancel 与 undo/redo 分组完全遵循 pinned Monaco characterization，不用私有 stack restore 纠正。
普通 Document/Source 输入一旦被 source repository 接受就是明确 source edit，必须同步推进 canonical workspace revision；
只有通过 exact-draft gate 后被用户确认的 Lens finish，以及 composition commit，才形成各自的 canonical action。编译结果本身不能提交或回滚 source edit。

### Successful artifact

- 最近一次成功编译的 document/frame；
- incremental vector artifact 与 SVG DOM；
- page metadata；
- source-to-rendered 与 rendered-to-source query context；
- diagnostics、revision 和 generation。

编译失败时保留最近成功 artifact，但旧 artifact 只能与它自己的 source revision 一起使用。

## 运行时分层

### Renderer

`packages/editor` 拥有共享 React renderer、Monaco 与静态编辑资源。
Skills、文档镜像、主题和预览图由 `integrations/tylina-skill` 独立维护，Help 正文位于根 `resources/help`。
Desktop、Web 和 npm 只消费同一份源内容，构建保持各宿主已有的资源 URL 和打包目标路径。
Monaco 常驻 context-view 服务的隐藏容器挂在所属 document body，不能保留已卸载的编辑器 DOM。
显示菜单时使用当前请求的定位容器，关闭后释放该容器引用；Source、Lens 与 Preamble 共用此生命周期。
`packages/editor-host` 拥有 typed host capabilities 与跨宿主数据契约；
Electron 的 main/preload 和 Web adapter 都从该包引用契约。
宿主通过 React context 注入已实现的能力，共享组件不读取 `window.tylina`。
Electron renderer 入口只挂载编辑器与 presenter，原生窗口 API 仍由 preload 注入。
`apps/web` 独立构建浏览器页面，`packages/browser-host` 拥有文件选择、下载、浏览器菜单与持久化。
文件拖入通过 `File` bytes 传递；浏览器对象不得伪装成 native filesystem path。
浏览器不提供 Finder/Explorer reveal capability，共享菜单按宿主能力显示对应操作。
Web 菜单通过同一 EditorCommandsApi 进入共享命令路由，不另建 source edit 或 history。
宿主可提供 toolbar 的 DOM 插槽；共享 Document chrome 通过 portal 渲染同一组
Reset、Slides、Agent、History、Split 与 Sidebar 控件，保留 editor context 和真实状态。
Web 只拥有菜单、品牌导航、标题布局与 Settings 入口，不复制 Document 按钮的行为。
标题按整个窗口居中，并按左右控件实际宽度对称避让；窄窗口保留品牌与 Agent 入口。
返回官网先完成当前保存；输入仍在编辑或保存失败时保留页面与当前文档。
剪贴板读取与表示识别分离：宿主负责系统权限、字节上限和取消，
共享契约识别 Typst、HTML、Markdown、TeX、Office 与编辑器 metadata。
浏览器读取 HTML 时保留原始剪贴板标记；这些内容只交给共享转换边界，不作为可执行 DOM 插入。
Web 的 Import Content 复用共享转换、预览与捕获的插入目标，不建立独立编辑模型。
键盘粘贴使用该次事件实际提供的 MIME representations；显式读取按钮才请求浏览器剪贴板权限。
Native adapter 可补充系统剪贴板格式，不能因 Web 入口而丢失 Office 等原生内容。
导入弹窗保持键盘焦点，关闭后回到调用者；窄屏完整显示格式选择与错误，插入目标使用项目相对路径。
菜单偏好状态来自编辑器同步的 settings capability，不从菜单维护第二份持久配置。

React renderer 负责产品 UI、Document target 状态机、输入、overlays、Monaco、workspace chrome 和用户意图。
它不直接读取任意磁盘路径，不根据 SVG/DOM 猜 Typst 结构。

源码仓库的 `mainFilePath` 可以为 `null`，表示尚未选择编译入口，不创建占位源文件。
文件创建、删除及 main 选择仍使用同一 WorkspaceEdit 与 Monaco Undo；
删除后的 model 仅为撤销保留，不出现在 canonical 文件列表中，也不能用于普通读取或编辑。
命令省略 main 表示保留当前选择，显式 `null` 才表示清除；非空 main 必须属于事务后的文件集。
无 main 的工作区记录是同一源码仓库的界面投影，不拥有独立可写正文或 History。
草稿的身份由共享工作区类型规则确定，保存、选择或清除 main 不得将其转换成普通文件夹；
用户名称与同一 recent 记录随该身份保留，无 main 草稿仍按浏览工作区打开并恢复 active Source。
Agent 文件命令、保存与全局 Undo 继续使用该 owner；保存失败保留已接受编辑，并允许单独重试保存。
删除 main 会进入无 main 界面，Undo 恢复文件及入口后重新编译，Redo 可再次清除；不重建原有 Monaco History。
全局 Undo 只接管尚未处理的快捷键，不抢走输入框、对话框、Source 和 IME 自己的编辑。
Document 投影仍要求真实 main，无 main 不能退回旧文档或猜测编译入口。
无 main 时打开文本沿用 Source/Split 与同一 Monaco model，支持输入、保存、每文件 Undo 和 Agent 源码选区。
重启恢复已保存的 Split 模式与 active Source 文件，不要求先选择 main。
无 main 时单击 Typst 文件也直接打开 Source；双击才选择编译入口。
Source 文件按需加载仅作 admission，不产生撤销项；尚未指定 main 时不启动文档排版或 Typst 语言服务。
单文件删除与目录删除一样，先进入 canonical 历史，再执行受保护的磁盘保存。
宿主文件操作返回精简索引时，仍存在的路径保留已登记的原始字节作为磁盘基线；已删除路径不能恢复。
改名或 Undo 改变 main 后，保存前新路径短暂不存在，不等于已确认的磁盘主文件被外部删除。
尚未加载字节的资源元信息可在实际读取后确认为文本，包含空文本；已有资源字节不能通过 admission 改写。
原始内容进入比较基线时，同一路径只保留确认后的正文或资源种类，不同时保留旧元信息。
已知文件与目录的普通权限位独立记录在 `entryModes`，不混入 Typst 源码或资源字节。
权限发现和保存回读不产生额外 Undo；随文件路径、内容或目录操作一起变化时，进入同一历史项。
Undo/Redo 只恢复该历史项涉及的权限路径；后来收到的权限变化不得被旧历史覆盖。
保存回执只更新磁盘版本且编译输入未变时，仍接收已在途的有效帧，不丢弃首屏也不重复排版；
外部刷新同时改变编译输入时，旧磁盘版本的帧仍须拒绝。
纯二进制事务使用同一 Undo service，具体参与路径和字节恢复约束见 History。

主要职责边界:

- `document`: Document surface、pointer、keyboard、IME、feedback 与 scrolling；
- `editor/source-repository`: stable Monaco models、canonical revisions、WorkspaceEdit 与 undo adapter；
- `editor/state`: transient interaction、selection 与 view projection identity；
- `source-lens`: lens model、布局、Monaco 和 finish lifecycle；
- `source-editor`: Monaco view binding 与 Tinymist language-service bridge；
- `preview`: typst.ts incremental SVG session、page decoration 与 overlays；
- `workspace`: recents、file tree、session 与 renderer persistence model；
- `workspace-terminal`: PTY 字节流显示、面板布局与会话切换 UI，不拥有 shell 进程；
- `workspace-agent`: ACP 会话投影、流式消息、计划、工具状态与权限 UI，不拥有 Agent 进程；
- `templates`: gallery state、filtering 与 UI；
- `export`: Tinymist command/options、编译文档 Eval、当前 workspace 同步、Export Tool 与状态提示；
- `compile` / `async`: request identity、single-flight 与 latest-result 调度。

### Workspace 地址与打开

共享 renderer 的打开控制器处理新建、最近项目、系统文件和宿主地址请求。
加载期间输入继续同步推进；切换前保存最新内容，保存期间的新输入也必须提交。
较旧的异步打开请求不能覆盖较新的选择；IME、Lens 或其它未提交 draft 阻止切换。
同 root 的 File 与 Workspace 仍是不同 session；File 的 main 也是其身份的一部分。
在同一 workspace 内导航使用当前 canonical text，不能从持久化旧内容重建已有 model/history。

Web 使用 query 地址，保留部署目录。`workspace` 是不含本机路径的 opaque ID；
`provider`、包含站点的 `repo` 与独立 `ref` 标识远程工作副本。
`main`、`file` 是 canonical relative paths，
空 `main` 表示尚未选择主文件；`view` 选择 Document、Split 或 Slides。
只切换 main/active file 时也保存对应记录；输入和自动保存不向浏览器 history 增加条目。
地址索引与工作区内容在同一 IndexedDB transaction 中建立或删除。

`packages/repository` 拥有可在 Browser/Node 运行的 Git 对象、index 状态与 GitHub 客户端；
共享链接界面只消费 host capability。匿名导入固定 commit 并校验 Git blob hash。
`dir` 选择真实工作区子目录，`main` 相对该根目录；`load=dependencies` 默认只下载主文件，
由真实 Typst VFS 的缺失文件访问逐步下载依赖，动态路径不通过源码扫描猜测。
GitHub 按目录 tree ID 逐层读取索引，GitLab 使用固定 commit 的 path 分页，均不下载范围外文件。
轻量工作副本保留来源、目录和已物化文件集合；删除过或已修改的文件不会被依赖补齐覆盖。
轻量模式只创建本地 Git，不绑定可推送远端；完整仓库使用 `load=all` 且不指定子目录。
新增依赖通过持久化事务和共享文件通知进入 canonical workspace，切换工作区会取消旧请求。
完整 Git 工作副本保留 executable mode；有界下载失败或取消时终止其余请求。
现有远程工作副本优先于新下载，不能用分享地址静默覆盖本地修改。
共享界面分别给出本浏览器的工作副本地址和固定远程 commit 的分享地址；
后者不包含尚未推送的修改。Repository metadata、凭据与宿主 query 不写入导出文档或分享链接。

GitLab 下载适配器独立于 GitHub API，按明确的 HTTPS instance origin 限定凭据；
禁止重定向，取消账户会终止使用该凭据的请求。
完整仓库模式按固定 commit 分页读取 tree，校验每个 blob 与路径对应的 subtree，
保留二进制、BOM、换行和 executable mode，并在失败时取消并等待其余下载。
只读下载发生网络中断、超时或临时服务器错误时最多重试一次；响应体也从头读取，
用户取消或账户断开会终止重试，权限、大小和对象校验错误不能通过重试绕过。
GitLab 的 root tree 由固定提交的完整 API entries 重建；原生 Git 拉取验证对象身份。
Web 的「从链接打开」提供链接、GitHub 与 GitLab 选择；GitLab 显式填写 instance origin。
仓库路径基于所选站点解析，完整 URL 必须与站点和平台一致；已知站点链接可以直接识别平台。
手动填写的 main/ref 覆盖所粘贴 Tylina 地址的对应值，其余 file/view 选择保留。
GitLab 工作副本复用相同的暂存、本地提交、差异、分支工作副本和 Git History 界面。
历史列表只读取提交 metadata，选中提交后才读取、校验并缓存完整 tree；
列表摘要不要求尚未下载的 tree ID，详细比较仍要求完整且有效的 Git tree。
GitLab 当前只提供匿名远程读取；宿主按工作区声明能力，隐藏未实现的账户、拉取与推送操作，
并说明编辑和提交保存在当前浏览器。GitHub 的认证与同步行为保持独立。

Electron 复用链接弹窗，以系统 Git 在用户选择的位置克隆完整仓库，保留历史与本地分支能力。
链接解析由共享仓库包负责；分支、标签、提交和含斜杠的引用由实际 Git refs 解析。
子目录和主文件必须位于检出的仓库内，包括解析符号链接后的真实路径。
同名目录不覆盖；取消或失败只清理本次创建且尚未完成的副本。
克隆加载接入共享 workspace opening：较新的导航优先，切换前保存最新正文，失败保留当前文档。
桌面端不显示浏览器的依赖下载或 Token 表单，认证沿用系统 Git 凭据。

### 实验性编译配置

`WorkspaceState.experimentalFeatures` 随编译请求传递 `html` 与 `a11y-extras`，缺省或空数组表示关闭。
配置来自独立的应用偏好，不改变 canonical source、source revision 或编辑历史。
配置参与编译请求身份与迟到帧校验；切换后使编译失效，并重置增量 SVG renderer。
Native/WASM 保留运行时会话与最后成功文档，仅更新编译库配置。
Source/Lens/导出使用同一份配置，经 LSP `workspace/didChangeConfiguration` 同步 Typst feature flags。
实验性 HTML API 不改变 Document 的分页预览；HTML 导出仍由真实 Tinymist export 处理。

### Git 版本与同步

Git HEAD、index、未推送提交和不可变 blob/tree/commit 独立于 canonical workspace。
暂存捕获所选文件当时的 bytes；后续输入只成为未暂存改动。
提交只推进本地 Git HEAD，不发送网络请求，也不重写正文或即时 Undo。
文本保留 BOM 与换行，二进制资源和 executable mode 进入真实 Git tree；
未跟踪文件遵守分层 `.gitignore`，已跟踪文件不因新规则消失。

Electron 的本地 Git 由 `packages/node-runtime/src/git` 调用系统 Git，复用磁盘上的仓库与 worktree。
主进程只接受当前已打开 workspace 文件夹的请求；Draft 和单文件显示打开文件夹的提示。
打开仓库子目录时保留 workspace 身份，并单独显示实际仓库根目录。
暂存与取消暂存校验状态快照并原子更新 index；提交使用真实 Git 对象与分支条件更新。
显式比较、暂存、取消暂存和提交先持久化当前 canonical workspace，
再使用最新 Git status revision，不能让自动保存防抖把点击前的输入留在操作之外。
本地分支切换要求工作区和暂存区干净，不隐式丢弃改动；界面仅提供已接入的本地能力。
当前提交使用 Git plumbing，不执行 commit hooks 或签名。
存在明确 tracked upstream 时，Electron 只把当前本地分支非强制推送到该远端分支，
认证沿用系统 Git 凭据；不猜测 remote、不运行 pre-push hook，
也不让 follow-tags、mirror、prune、recurse-submodules、push options 或 push certificate 扩大操作语义。
tracking commit、远端分支或唯一 push URL 在审阅后变化时要求刷新，不静默推送到多个地址。
推送可取消，但远端可能已在取消回执前接收提交；后续刷新或重试必须安全收敛。
Electron 拉取先持久化 canonical workspace，并要求 HEAD、index 与工作树干净；
持久化、状态刷新、fetch 与计划构建期间使用可取消的模态层，不让 Document 产生未纳入计划的新输入。
只从明确 tracked upstream fetch 到对应 remote-tracking ref，不使用直接 `git pull`。
fetch 不写 FETCH_HEAD、不取 tags、不 prune 其它 refs，也不递归 submodules 或启动后台 maintenance。
fetch 后的 commit、tree 与 blob 构成不可变审阅计划，确认前不更新本地 HEAD、index 或工作区文件。
fast-forward 与分叉合并均使用系统 Git 的 merge-tree 结果；内容、二进制、删除/修改、
文件/目录与重命名冲突按完整路径组解决，手工文本结果保留原始 BOM 与换行。
内容冲突草稿由 Git 保留无冲突改动，并在冲突处暂用本地版本；不把 conflict markers 交给用户清理。
应用前再次校验工作树、HEAD、tracking ref 与 fetch URL，并拒绝覆盖相撞的 ignored 文件；
随后在同一条件 ref transaction 内锁定 tracking ref，并更新 index、工作树和当前分支，
不执行 merge hooks 或签名。
changed submodule、无共同历史或多个 merge base 暂不由拉取应用；
取消只能中止进入关键更新前的工作，关键更新开始后必须完整收敛。

Browser 的 Git index 与对象放在 workspace IndexedDB 的独立 stores；
状态和新对象在同一事务提交，以 revision 校验拒绝另一标签页的过期写入。
远程导入同时保存原始 blob；已有工作副本缺少原始对象时按精确 SHA 下载并校验，
不能把已编辑的工作区当作 checkout 基准。
删除浏览器工作区时在同一事务删除对应 Git 对象，不触及其它工作区。

共享 Git History 接口独立提供提交分页、指定父提交的文件列表、
精确 path/blob 比较与有界 tree snapshot。
本地历史读取并校验真实 commit/tree 对象；推送清空待发布列表后仍保留这些不可变对象。
远端提交按固定 commit 锚点分页，不能把工作区当前文本当作旧版本。
远端完整 tree 必须重新生成对象并验证 SHA 后才缓存；截断 tree 或不支持的文件类型明确报错。
Native 的单路径比较直接读取所选 commit 的 tree entry；Browser 优先逐层读取已校验的缓存 tree，
只有首次缺少远端 tree 时才物化完整对象。段落历史和普通文件比较复用这一入口，
不能为每个 first-parent commit 展开并传输整棵 tree。
查看与切换历史只读，不推进 HEAD、index、canonical source 或 Undo；
取消和过期响应不能替换正在查看的提交。远端提交 metadata 缓存有界且仅在当前实例有效。
Git commit snapshot 与拉取结果 snapshot 都相对已打开 workspace 裁剪，保留 UTF-8 text、binary bytes
和 executable mode；文件数与返回 bytes 有硬上限。两侧在独立 memory workspace 中编译，
不读取当前磁盘或 canonical 正文。一个 commit/parent 的完整 snapshot 在切换文件时复用，
Git 视图隐藏时不启动编译。
Git 提交历史不依赖主文档；没有 main 时仍可从 Git 侧栏打开，编辑历史标签暂不可用。
Git、拉取审阅与编辑历史共用精确逐行差异，分隔的改动保留各自上下文与行号。
BOM、CRLF 和文件末尾换行参与比较；只折叠未改动内容，不把整个中间区域当作替换。
比较限制输入大小、行数与计算预算，超限时明确提示；长比较分页呈现，不能一次挂载全部行。

段落历史入口只接受当前 canonical revision 中由 `inspectDocumentContext` 确认的 paragraph range。
它先用真实 staged/unstaged diff 把 range 反向对齐至 HEAD，
再沿加载的 first-parent commit 逐路径比较；
每个发生变化的旧版本都重新交给 provider 确认 paragraph ownership。
文件、结构或段落的创建边界使追踪停止；
不按空行、DOM 顺序、preview 或可见文字匹配旧段落。

从链接打开弹窗直接复用 GitHub 账户服务，连接时保留仓库地址和加载选项。
打开失败后展开 Token 输入入口，显式重试复用此前的完整打开请求，包括示例与子目录。
只读下载说明 Contents 读取权限，推送才要求写入权限；Token 不属于仓库表单字段。

GitHub 凭据由独立账户服务持有，可保存于当前 browser session；
不进入 workspace、Git 对象、版本历史、导出 ZIP 或分享 URL。
认证请求只发送到固定 GitHub API origin，拒绝 redirect 并省略 cookies；
GitHub API 请求禁用浏览器 HTTP 缓存，不能在拉取、推送或换账号后复用旧分支指针和账户身份；
已校验的不可变 Git 对象仍由独立对象存储缓存，匿名 raw 下载使用固定 commit 与 blob hash。
断开账户取消使用该凭据的在途请求，但保留已打开的文档与本地提交。
推送先发布并验证对象，再以 `force: false` 更新精确分支；
远端已分叉时保留本地提交，响应丢失后的重试识别已接收的提交。
确认推送后原子更新远程基准与分享地址 metadata。

Browser 拉取先要求暂存区和工作区相对 HEAD 没有改动，忽略文件继续保留。
共同祖先由真实 Git commit graph 决定；未发布的本地提交先定位服务器已知的祖先。
三方文本合并在独立 Worker 中运行，按原始行保留 BOM、CRLF 与文件尾换行。
冲突方案只持有不可变对象和临时草稿，全部选择明确后才生成完整 tree；
手工草稿使用独立 Monaco model，不注册 canonical source、LSP 或自动保存。
应用前重新检查 Git revision、当前 bytes、持久化 bytes 与输入状态，
在单一 IndexedDB transaction 发布工作区、Git 对象、HEAD 和远程基准。
后续经共享外部刷新接入编辑器；并发输入与资源改动仍由 durability 边界保留。
显式删除主文件进入无 main 的工作区，不把该动作误判为临时文件缺失并重建源文件。
合并提交保留双亲和第一亲 tree；旧的未推送提交不因远程基准变化而改变对象身份。
数据库升级为既有线性提交恢复第一亲 tree，不重写提交 OID。

远端分支各自映射到独立浏览器工作副本，复用共享 workspace opening 与保存、输入门控。
分支切换保留原工作副本的未提交内容、暂存区和本地提交。

### Web embedding

`packages/embed` 的轻量 SDK 通过实例专属 MessagePort 连接 `apps/web/embed.html`。
初始化只接受直接父窗口和声明的父 origin；后续 RPC 使用转移后的 port，
不通过全局消息广播传递源码。每个 iframe 独立拥有 Monaco、React、history、Worker 和监听器。
宿主输入 canonical relative paths、源码与资源 bytes，不向编辑器暴露 native server paths。
外部 CSS 不进入 Document，多个实例的主题与编辑状态彼此隔离。

嵌入使用宿主保存回调，不要求 IndexedDB。
回调成功是持久化提交边界；失败不推进 baseline，后续显式保存可以重试。
写入依次等待确认，不能超时后让旧写入与新写入乱序完成。
保存回调只发布源码、资源、目录、权限与文件索引；main/active 选择、Document 文件导航策略
和内部 disk revision 属于编辑会话，不能为这些元数据向宿主重传整个项目。
需要外部文件刷新的宿主提供独立于正文的 opaque storage revision。
保存回调收到当前版本，并在条件写入成功后返回新版本；
外部快照携带预期版本和新版本。
保存与外部快照进入同一队列，过期快照不能推进 baseline。
刷新确认只表示宿主快照已接收；共享外部变更协调器随后保留并发输入、呈现冲突，
不重建编辑器、Monaco model 或 History。切换文档仍是独立的 workspace open。
等待保存期间输入保持可用。切换 workspace 先保存当前内容，失败时保留当前实例；
成功后建立新的编辑与 history session。
切换前的脏状态检查读取同步 canonical snapshot，不能依赖上次 React 渲染的标记。
main 选择只控制文档入口；取消 main 后仍报告未保存内容并自动保存，
不改变文件和资源的持久化责任。
保存、另存为、恢复主文件与会话保存绑定发起时的工作区生命周期；
同一路径重新打开也建立新身份。
旧生命周期尚未开始的排队请求直接退出；已开始的写入正常收口，
回执不更新新实例的 baseline、错误或导航。
轻量 change 通知只表示可读取新 snapshot，不在每次输入时复制全部资源；通知可以直接携带
workspace-relative main/active 选择，让宿主保存导航偏好而不读取正文。
宿主在初始化时显式启用 `tools` 后，可通过实例专属 port 发现并调用共享文档工具。
工具读取当前 canonical workspace，包括未保存的文本；
公开文件工具使用普通 read/edit/write 接口，
renderer gateway 在内部执行精确并发校验、外部变更协调与 History。
取消等待真实操作收口；切换或关闭工作区会取消该实例的工具调用。
Web 的公开文件命令通过同一 renderer gateway 执行，返回编辑与持久化回执；
Native Agent 使用宿主文件工具，Electron watcher 把外部修改接回 canonical transaction。
不能先写宿主存储，再等待界面刷新来代替 canonical 文件事务。
MessagePort 以请求 ID 传递取消，接收端创建自己的 AbortSignal；不再为工具单独维护取消事件协议。
超时通知接收端停止对应工作，连接关闭取消全部接收端请求；已完成请求移除监听。
无超时的保存和工具调用仍等待真实确认，取消不提前释放已经开始的持久化操作。
远程 compiler/commands 请求通过 SDK、认证 WebSocket 与 Native transport 传递 signal；
停止对应 sidecar 时，同一引擎的等待请求一并取消，独立 preview/commands 引擎继续可用。
取消类型使用显式协议字段传递，不将它降级成普通编译诊断。
原生 LSP 请求也传递 signal；停止语言服务进程后通过 `tylina/languageServiceReset` 通知编辑器重建镜像。
编译和语言请求在 renderer 内持有 signal，跨 contextBridge 只发送有界 request id 和取消调用；
Electron 按 WebContents 隔离所有者，窗口销毁取消其请求，已结束的 id 不能中断后续任务。
浏览器和远程 runtime 使用同一请求边界；共享初始化只在最后一个调用取消时停止引擎。
初始化取消后，立即重试使用新的所有者；旧回执不能清除新一轮初始化或重新同步旧 workspace。
宿主未启用时拒绝工具调用，不能由普通 URL 参数扩大权限。
文档工具的 renderer control 独立于 Agent 会话 API；
宿主接管聊天界面不能中断 main file transaction 或真实导出。
SDK 的可选 `onOpenAgent` 由宿主显式接管 Agent 图标、菜单和快捷键，
通过实例专属 port 打开宿主会话，编辑器不再创建内部聊天面板。
该动作不发送 prompt、选区或推理请求；打开失败保留文档并呈现可恢复错误。
销毁必须清理 iframe、Worker、监听器和 pending RPC，并取消宿主回调的 signal。

显式保存与关闭前检查是不同生命周期入口：显式保存允许重试失败的持久化操作，
关闭检查保留未处理的错误与冲突保护。错误界面的 Retry 复用同一个保存流程。
宿主错误通知携带持久化来源；成功保存后只清除对应的持久化错误，不隐藏其他运行时错误。
嵌入宿主拥有 workspace 选择；编辑器保留文件与资源管理，不显示不能执行的 Save As 或 workspace 切换入口。

### Node 运行时

`packages/node-runtime` 拥有原生 Tinymist LSP transport、初始化会话与服务端请求处理。
原生二进制统一暂存于 `artifacts/native`，Desktop 和 npm 从这里打包，不把 app 目录当作构建输入。
宿主提供明确的 executable、argv 和 cwd，并拥有实例生命周期；
运行时不发现 Electron resources、不注册 IPC，也不访问全局应用对象。
Electron 的 main adapter 只负责 binary discovery、窗口转发与 IPC。
销毁实例后，迟到请求必须失败，不能重新创建进程；切换 workspace 的初始化仍使用独立会话。

共享 Node 文件存储接收宿主已授权的真实目录与完整的相对路径快照。
同一 canonical root 共用串行队列，目录身份与内容版本必须匹配；
读取保持 BOM、换行、资源 bytes 与文件权限，不跟随项目内 symlink，也不纳入版本库和依赖 metadata。
写入先检查全部变更，再逐文件原子发布；多文件保存不宣称文件系统级事务。
失败时仅回滚仍属于本次写入的文件，外部并发修改必须保留并报告无法确认的结果。
原子发布后立即登记待确认路径；回读失败或内容不符时，报告该路径与原始失败原因。
没有确认写入后的文件版本时，不凭相同字节猜测写入所有权，也不回滚覆盖该路径。
相同完整快照可确认丢失的保存回执，其余过期版本不得覆盖磁盘。
通用文件系统可提供 `readDirectoryPage`，返回有界 metadata、opaque version 和 nextCursor。
独立 Node Agent 文件命令使用该能力；每页最多 256 项，游标绑定目录身份和版本，变化时拒绝继续。
Node 实现不保留目录句柄或全部索引，续页略过此前名称，只 stat 本页条目；取消及失败结束本次枚举。
嵌入、DSH 和共享目录索引仍使用原有整目录边界，不能把新增可选接口视为已经完成它们的分页。
可执行文件发现与 Skill 文件读取通过共享 Node 模块提供；
Electron 只注入其网络和路径适配。

### VS Code 集成

`integrations/tinymist-tylina` 独立维护扩展适配器，打包时消费共享 Web 编辑器和原生运行时。
Tinymist 的 previewer provider 提供主文件与任务生命周期，Tylina 提供可编辑 Document。
VS Code TextDocument 与版本化 WorkspaceEdit 拥有源码、未保存修改、保存和正式 Undo/Redo；
扩展只给编译器提供虚拟快照，不另建磁盘写入通道。
Split 与明确的源码导航交给 VS Code，临时 Lens 和工具草稿保留局部撤销。
外部源码修改通过 SDK refresh 更新同一视图，旧 revision 不能覆盖新 buffer。
预览 websocket 不承担语义编辑协议，Document 编辑使用匹配版本的 Tylina 原生引擎。
本地资源服务仅提供已打包的静态 assets，工作区与引擎请求走 webview message bridge。

### DeepSeek Harness

`integrations/dsh-tylina` 是 `tylina/dsh-tylina` 的独立 submodule，
以两个 profile bundle 分发相同 Web 应用。
集成仓库拥有自己的 lockfile、测试和打包流程，只依赖固定版本的已编译 npm SDK、Web 资源和平台二进制，
可独立 clone 和构建，不拉取私有核心源码，不依赖父仓库目录、Rust 工具链或 CI 源码访问凭据。
`packages/sdk` 拥有公共 SDK、CLI 和连接实现；`integrations/npm-sdk` 负责分发组装，
只发布压缩后的 JS、公开 API 类型声明、WASM、资源和平台二进制；
发布检查拒绝原始 TS/Rust、source map、私有 metadata 和超出允许列表的文件。
DSH 保持独立 pnpm workspace 和发布流程，但跟随核心的统一发行版本。
Electron、Web/WASM、SDK、Native、DSH、VS Code、官网与核心 Skill 集合使用同一版本号，
主次版本对齐 Typst/Tinymist，patch 对应完整跨平台 CI 验收后的正式发布。
首个正式版本是 `0.15.0`；之后本地更新使用下一正式 patch 的 `alpha.N`，
因此 `0.15.0` 之后从 `0.15.1-alpha.1` 开始。
根 `package.json` 是统一版本源；Skill 的 `minimumTylinaVersion` 是独立兼容下限，
只在所需宿主工具契约变化时更新。
集成依赖仍锁定真实发布产物，新产物发布后再更新依赖和锁文件。
字体拆为带上游许可证的有界 npm 资源包；两种插件通过共享资源目录提供同一组惰性字体 URL，
不在插件产物内重复复制编辑器、字体或 Skills。npm 安装包含完整资源，浏览器仍按需加载。
字体分片按内容独立版本化；字体 bytes、许可证、catalog 与分片边界未变化时，
核心新版本继续精确依赖已有字体版本，不重新发布相同的大体积资源。
WASM bundle 使用浏览器 Worker；native bundle 按 OS 和架构解析可选的 Tinymist binary 包，
通过宿主注入的同源 endpoint 连接共用 Node 运行时。
平台依赖使用固定版本的 npm 包，锁文件记录内容完整性；
Windows x64 通过 npm alias 使用发布者作用域内的包，不关闭包管理器的间接依赖校验。
安装不需要核心源码或 Rust 工具链。
每条连接独立拥有 preview、command 与 LSP 会话；关闭连接或卸载插件时销毁进程并拒绝 pending requests。
普通 URL 参数不能选择原生进程、命令、cwd 或编译的磁盘权限。

插件通过 Harness sidebar slot 提供入口，默认在对话右侧显示可调整宽度的文档侧栏。
Better Sidebar 是可选集成，通过公开的 `registerTab` 与 `registerFileViewer` 接入。
支持保持浏览上下文的 DOM 移动时，编辑器挂入宿主标签页；否则继续使用独立 dock。
隐藏和展开保留同一个 iframe、编译会话与 Undo，宿主拥有标签页的位置、尺寸和浮动布局。
`.typ` 文件入口把宿主授权路径转换为工作区相对路径，并打开对应的 main 与 active file；
不能用文件名猜测或重新复制出另一份工作区。
宿主标签页已显示品牌时，插件自己的工具栏只保留操作图标，不再重复品牌和会话标题。
文档用 React portal 独立挂载，只在可见时保留所需视口宽度，不替换 Harness 的布局或工具详情 slot。
窄屏一次显示聊天或文档，隐藏的聊天界面不接受键盘焦点；隐藏侧栏保留编辑会话与 Undo。
打开侧栏直接进入当前 Harness 会话的工作区，不经过项目选择界面；
默认跟随会话切换，可固定当前项目，解除固定后恢复跟随。
用户仍可选择工作目录内的项目子目录与 main 文件。切换前先保存，失败时保留当前文档并显示错误。
打开文件不创建、收养或恢复 Agent；使用活动 Agent 的 FS，
或根据宿主持有的 Session header 与 FS 访问冷会话工作区。
文件访问与工具绑定分别拥有生命周期，子会话 routing ownership 不能阻止文档打开。
快速切换取消旧项目读取与初始化，迟到结果不能替换新会话。
独立窗口按钮先同步保留浏览器窗口，再保存并交接编辑器与工具连接；窗口被阻止或保存失败时保留原编辑器。
弹出与返回侧栏会重建编译和编辑会话，保留已保存的源码、资源、main 与 active file；
内存中的 Undo 不跨窗口交接。独立窗口保持绑定原会话，不跟随其他聊天的导航。
原 Harness 标签页刷新后，从 sessionStorage 中的会话、项目与窗口 identity 恢复交接监听，
不创建第二个编辑器或工具 owner。独立窗口在原标签页关闭后继续拥有文档与工具；
仅在用户点击返回侧栏或聚焦会话时打开替代 Harness 标签页。
窗口发现只建立联系；交接消息仍校验同源、WindowProxy、窗口 identity 与请求 identity。
重复使用已打开的 Harness 标签页不触发导航，不丢失聊天草稿；保存失败则保留原编辑器与未保存内容。
恢复联系后的独立窗口关闭时，原标签页重新打开绑定项目；恢复失败允许用户再次打开独立窗口。
项目名称来自宿主 metadata，文件列表与主文件切换不得显示内部虚拟目录 identity。
两种 bundle 均以浏览器当前 source/resources 为编辑状态，通过版本化保存回调写入实际项目。
SDK 的 workspace-relative FS capability 分离 stat、目录 metadata 与精确 bytes；
宿主可只给嵌入页面 readFile，WASM 与原生 transport 从真实缺失文件请求补齐依赖，
不解析源码猜测 import，也不因精确文件读取而枚举工作区。
filePaths 是可不完整、包括未物化文件的目录索引，files/resources 仅代表已物化工作集。
SDK 可额外提供 readDirectory，文件树按目录展开读取，Agent 使用同一目录入口逐层探索。
仅有新 metadata 时不保存或生成编辑；相同列表不重复触发外部刷新。
异常包装保留宿主 capability 的函数 identity；不能因为包装函数随渲染变化而重复取消和启动目录读取。
目录读取由自己的所有者报告实际 I/O 错误；展开状态或视图结束引起的取消不作为保存失败重复上报。
嵌入文件和目录读取按路径合并，并记录仍需要结果的调用；最后一个调用取消时中止宿主 I/O。
其它调用仍需要的读取继续执行。取消后的旧读取不能吸收新调用、写入 canonical workspace 或预热目录缓存。
补齐已有文件不触发保存或用户编辑；旧读取受 workspace lifetime 与持久化 epoch 限制，
不能覆盖后来的编辑、删除或外部刷新。Agent 文件工具复用同一按需读取与目录索引。
未选择 main 的工作区也建立持久化刷新基线；Agent 可以先按需读取并验证候选文档，再设置 main。
显式重命名、移动、删除与导出先枚举并物化所选文件或目录；
缺失或超限时拒绝操作，不能静默生成不完整 ZIP。
WASM DSH 使用 provider 的 readBytes，打开项目只读取根目录 metadata 和所选 main/active file；
与文档无关的大文件不占浏览器内存，枚举跳过 symlink 与特殊文件。
Node partial store 仅枚举根目录和明确访问过的目录；刷新不递归进入其它目录。
目录 discovery 不改变 storage revision，已经观察到的外部修改仍使旧保存失效。
保存单独携带 removedFiles 和 removedFolders，相对路径来自编辑器已接受的 transaction；
不完整索引中缺少条目不代表删除，迟到的 discovery 也不能使保存删除未观察的文件。
写入未展开目录的新文件仍保留磁盘比较基线；刷新精确检查已加载文件，不能凭不完整目录索引移除它。
Node workspace pool 通过 acquire/release 为独立视图管理所有权，同一真实目录共用写入队列。
最后一个视图释放后，等待已接纳的操作结束，再清理文件字节与 metadata；重新打开必须创建新 store。
get 明确固定 store 到 pool 销毁；可独立关闭的文档视图使用 lease，隐藏视图或重连工具不释放工作区。
DSH 的视图 lease 与 Agent 工具连接分离；关闭视图显式释放，未再联络的视图由空闲期限兜底清理。
正在执行的请求不计入空闲回收，关闭等待其结束；过期回调不能向当前文档显示旧错误。
单目录最多 4096 项，整个 metadata 索引最多 16384 项、512 个已访问目录；
原生枚举逐项读取，超限明确报错，不把截断列表冒充完整目录。
已加载工作集保留 4096 文件、128 MiB 总量与 64 MiB 单文件限制。
同一 Node lazy pool 的工作区共用默认 256 MiB 字节预算，可由宿主通过 maxCachedBytes 调整。
读取前按 stat.size 预留容量；大小未知时预留单文件上限，跨工作区的并发读取不能重复使用相同额度。
失败和取消归还预留；替换读取或保存完成前，旧比较基线继续占用额度。
保存检查合并保留文件后的数量和总量，再写入磁盘；关闭最后一个视图归还该工作区额度。
预算覆盖 Node 工作集字节和读取预留，不代表进程 RSS、编译器、浏览器或临时编码缓冲的总量。
Browser 容量检查直接校验 Base64 字符并计算资源字节数，不为计数解码已有资源。
格式与单文件字节上限仍须验证，不能以省略校验换取更低分配。
未变化的 conditional refresh 先比较 revision，再决定是否转换源码和复制资源。
原生 sidecar 通过显式 resolveWorkspaceFiles 接受不完整 memory snapshot，拒绝同时开启磁盘读取。
缺失文件响应保留原始诊断；宿主只补齐本次请求的路径，无法读取时返回原始结果。
每个 transport 串行完成有界依赖补齐，不让后续 source revision 越过仍在读取的请求；
销毁 transport 会取消宿主读取并拒绝所有排队请求，迟到的结果不能重启编译。
单个排队请求可独立取消，不中断前一个请求的依赖读取；取消的请求出队后不再执行。
正在读取依赖的请求向 FS 传递自己的 signal，迟到的文件响应不能触发下一轮编译。
已发布的 Native DSH 仍使用完整 snapshot；启用按需模式需要同时更新匹配的原生包与 Web assets。
Node 仅接受 Agent 文件系统 provider 明确映射到宿主的目录，不从 provider key 猜测路径。
外部修改进入相同的 SDK refresh、冲突与原子 History；原生编译只接收宿主授权的 memory files。
独立 `/tylina/` 页面继续使用浏览器 Draft，保存位置由打开入口明确决定。

插件通过 Agent 子 context 声明所需服务并注册共享文档、文件与 Skill 工具。
一个会话只能由一个活动编辑器连接拥有工具，执行时再次核对 Agent identity。
读取包括未保存编辑，工具修改进入 canonical source 与 Undo；图片经过 Harness AttachmentStore。
宿主文件工具使用 Harness 项目；Skill text 通过注册服务或 `skill.read` 渐进读取。
共享创作说明进入 Agent 待处理上下文，打开文档本身不启动模型推理。
嵌入编辑器的 Agent 入口返回其绑定的 Harness 会话；隐藏文档保留编辑状态和工具连接。
独立浏览器草稿仍使用 Tylina 自己的浏览器 Agent。
是否需要补充说明以 Session 当前模型可见的 message surface 为准，
不能把压缩后只留在原始日志中的说明视为仍然有效；同一次模型请求不得重复加入。
断开时拒绝结果不明的调用，不自动重放；隐藏文档保留工具，卸载等待注册与会话销毁。
用户显式重连时，服务器先停止接收新调用并撤销旧 MCP capability，
通过有序 socket 消息取消客户端已有工作；收到已有调用的实际结束回执后，
再等待 Node runtime 请求及注册清理，确认释放后才建立新连接。
重复重连共享同一次交接。清理失败不确认释放，也不把原会话交给另一个 owner。
重连期间仅禁用连接控制与 MCP 配置复制，文档仍可输入；120 秒未确认释放则提示复核，
不自动重试。已经断开的连接在显式重试前仍等待其本地工具任务结束。
应用资源与 socket 使用 Harness Connection 的认证和 Host/Origin 检查。
文档顶栏的 MCP 入口为其他客户端复制当前编辑器的 Streamable HTTP 配置；
普通 Harness Agent 与外部 MCP 客户端只获得一个 `tylina` 入口，按需查询子命令 schema。
每个编辑器生成独立的 endpoint 与 bearer capability，只在认证后的编辑器连接中交付，
不导出 Harness 登录凭据，不写入工作区、偏好或分享 URL。
关闭、重连、换项目或窗口交接立即撤销旧 endpoint，旧客户端不能自动跟随新项目。
MCP 入口复用 Harness 的 Host/Origin 检查，另以当前 capability 认证机器客户端。
官方 SDK 校验共用 schema；2025 客户端保留有界的协议 session，以关联单独发送的取消通知，
新协议使用 per-request transport。两者均调用同一个 live editor 和编译／provider owner。
编辑器生命周期结束会取消 pending MCP calls，不自动重放结果不明的修改。
同源编译资源请求携带宿主会话，跨源 package registry 请求不携带登录凭据。
按需读取的 Skills manifest 与内容寻址资源同样携带同源会话，保留大小、路径和 hash 校验。
分发包包含构建后的应用与运行时，不依赖 `local/` checkout、安装脚本或运行时下载 binary。

### Main 与 preload

Electron main 拥有系统 dialog、文件系统、持久化、sidecar/LSP 进程和原生菜单。Preload 只暴露结构化、可审计的 IPC 能力。
Tinymist profiling 返回的 loopback trace URL 也由 main 读取：IPC 只接受无凭据的 `http://127.0.0.1`，禁止重定向，保留 Tinymist trace server 要求的
`vscode-webview://` Origin 协议头，并把原始 buffer 交还 renderer。
不能让 Chromium renderer 跨域 `fetch` 本机 trace server，也不能把这条边界扩大成通用网络代理。

全局 Settings 复用各偏好的 typed renderer store 与现有 IPC，
不建立第二份设置状态。
Renderer 负责全局 UI 偏好的持久化和即时投影；
main 只镜像原生菜单、native theme 等系统层需要的值。
原生菜单和 Settings surface 的修改必须通过同一更新通道回流，
使所有已挂载 surface 收到权威值，而不是各自维护临时副本。
打开或关闭 Settings 不改变 workspace、canonical source、history、Terminal、Agent 或编译生命周期。

内置帮助文档遵守同一边界：发行包把 English 与简体中文 `.typ` 工作区作为 Electron resources 打包；
开发与发行路径都只由 main 根据固定 catalog id 和当前 locale 解析。
Main 用正常 workspace scanner 读取完整帮助工作区，
再通过受限 IPC 发送普通 `PersistedWorkspaceOpenResult`。
Renderer 通过共用 workspace opening 检查当前输入并保存最新内容；
保存失败时保留当前文档，不能直接 apply 帮助快照绕过保护。
同一帮助工作区中的切页明确选择 main 与 active file，并保留已有 model/history。
Help 中的网站与反馈只使用编译期固定的项目 URL，Native 不接收通用 external-open IPC。

Web 按语言发布同一 catalog 的完整 Typst 帮助，正文位于含 SHA-256 的惰性资源中；
普通编辑启动只读取轻量 metadata，不下载帮助正文。
首次打开校验字节数与 hash，建立该语言、该版本的普通本地 Draft；
后续切页直接读取本地副本并保留试改，新版帮助不覆盖旧副本。
下载 loader 在第一次异步等待前交给共用 opening controller，
较新的新建、打开或导航必须使旧结果失效；下载不能阻塞输入或绕过保存门控。
离线副本与普通 workspace 一样依赖浏览器持久化，不能等同于整个应用可离线启动。
嵌入宿主拥有项目选择，因此帮助在解除 opener 的独立应用窗口打开，不写入宿主项目。
`help` 与可选 `help-locale` query 选择固定 catalog 文档，打开后转为普通本地工作区地址。

应用更新也保持窄 main/preload 边界。
Main 在首个 renderer 完成加载后延迟执行一次 stable manifest 请求；
请求固定到官网 HTTPS 地址，禁止 redirect，四秒超时，并把响应限制在 32 KiB。
Manifest 必须使用已知 schema、有效 semver、固定 download URL、官方 release notes URL，
以及两种界面的有界纯文本 highlights。
后台错误、无更新和 exact skipped version 不进入 renderer；
手动检查通过 typed IPC 返回 `available`、`up-to-date` 或 `error`。
跳过状态原子保存到全局 `v1/updates.json`，只抑制该精确版本。
Preload 再次收窄 release，renderer 只能打开已验证 URL，不能下载、执行或安装 artifact。

工作区终端遵守相同边界：main 持有 shell、PTY、cwd、输出缓存与窗口级清理；
preload 只暴露有 session owner 校验的 create/attach/write/resize/close 协议和菜单 command。
renderer 不能获得通用 `child_process`、环境变量或文件系统 API。
renderer 可以在底部与右侧之间重排既有终端 surface，并分别持久化两个方向的面板尺寸；
布局变化依靠既有 ResizeObserver 重新 fit，不得因此重建、关闭或重新 attach PTY。
Agent 与 Terminal 是两个独立 renderer dock，不使用共享 tab 或 active-tool 状态。
Agent 固定在右侧并持久化自己的宽度；
Terminal 位于底部时只占 Document 区域，位于右侧时排在 Agent 内侧。
两者同时打开、分别隐藏或 Terminal 最大化都不卸载另一方的 session；
最大化期间只暂时抑制 Agent 的可见 surface，还原后恢复原会话。
切换 workspace 只更新后续新建会话的 cwd；
已有 PTY 保留原 cwd、进程和 scrollback，窗口销毁与 app quit 由 main 兜底清理。
真实 workspace 使用其 root，单文件使用文件父目录；
Draft 的虚拟 root 只由 main 映射到 app data 中对应的真实 Draft 目录。
没有用户 shell profile 时，Windows 依次选择可用的 PowerShell 7、
系统 Windows PowerShell、`ComSpec`/CMD；
macOS/Linux 使用有效 `$SHELL` 的 login shell，并回退到系统 shell。
Git Bash、WSL 或自定义参数只能通过未来的显式 profile 扩展。

ACP Agent 遵守相同进程边界：
main 持有 typed Agent catalog，并提供随应用发行的轻量 Codex ACP adapter；
只有发现本机 `codex` 后，catalog 才显示 Codex 候选。
随应用或本机发现的其它 Agent 通过固定 adapter 定义和平台 path library 检查已知 launch command；
这类发现只检查 executable 文件，不执行 shell、Agent 或用户 prompt。
发现环境保留继承的 PATH，并只补充平台常见用户级 binary 目录和浅层 version-manager 目录；
不能递归扫描 home、应用目录或 workspace。
同一 resolved PATH 交给子进程，避免 catalog 显示可用、真正启动时又找不到它的依赖 command。
POSIX executable 与 Windows `.exe`、`.cmd` shim 都以 executable 加 argv 形式启动；
不拼接 shell 字符串。
用户配置的 ACP 连接由 main 以稳定 id 原子保存到全局 `v1/agents.json`；
配置只包含显示名称、可执行文件或命令与参数向量，不保存 shell 字符串或环境变量。
Settings 通过独立、有界的 management IPC 读取和编辑这些显式配置；
普通 Agent catalog 与 session IPC 仍只接收稳定 id、名称、来源与无权限的 launch hint，
不接收 resolved executable path 或环境变量。
不可用配置留在 Settings 中，但 main 不把它加入可启动 catalog。
测试连接只直接启动所选 executable、完成 ACP initialize 并关闭；
它不建立 session、不发送 prompt，也不影响已有 runtime。
创建会话时 main 重新解析所选 id，验证仍然可用后才启动、持有并清理对应 ACP 子进程，
完成 protocol initialize、authentication、session、prompt、cancel 和 close。
新建、加载和恢复 ACP session 时使用同一份不可变 MCP server snapshot。
Snapshot 始终包含 Tylina 自带的本地 stdio MCP；
它由独立的 packaged Node entry 运行，不与 Electron main 的协议输出或生命周期混用。
该 entry 在 `ELECTRON_RUN_AS_NODE` 下运行，只能使用 Node API，不能导入 Electron module。
用户配置的本地 stdio MCP 由 main 原子保存到全局 `v1/mcp-servers.json`；
配置只包含稳定 id、名称、可执行文件或命令、参数向量和启用状态，
不保存 shell 字符串、环境变量或凭据。
Settings 通过独立的 typed management IPC 读取和修改配置。
不可用配置仍返回 Settings 供编辑；
只有已启用且在创建 runtime 时重新解析为可执行文件的服务器才进入会话快照。
测试连接由 main 直接启动已保存的可执行文件，
只完成真实 MCP initialize 和 tools/list 后关闭，不调用任何工具。
配置变化不修改 live runtime；
新建、恢复或重连会话时才重新取得内置与用户配置服务器的完整快照。
Main 只把已验证的 session cwd、workspace-relative main file
和现有 sidecar launch 转换为该内置 server 的进程环境。
没有 main file 时仍可查询 workspace，但 compile 与 render 明确返回 unavailable，
不能猜测 `main.typ` 或其它候选。
内置 MCP 提供 workspace info、真实 Tinymist validation、有界结构化 diagnostics、
provider-backed main-file outline、source-file semantic targets、
官方 Typst Universe templates 与 packages 列表、exact-version package inspection、
rendered page summary、
有界 PNG overview、按 PPI 获取单页 PNG，
把 inspect 后的精确模板冲突安全地物化到 active session workspace，
Native Agent 使用已有文件与进程工具；
显式 selected catalog route 所需的顶层 Skill 入口由 Web 浏览器宿主
按 catalog dependency 顺序在 active turn 中可取消地预载，
已加载的 `typst-authoring` core 不重复注入。
模型不再重读自己的入口。`package.list` 返回的 Skill、recipe 与 demo 路径，
以及 `skill.list` 和 Skill 内的精确引用，
继续返回 canonical portable path，再由 `skill.read` 按需提供；
同一 selected route 在 Native 中由 Agent loader 或 `skill.read`
按 dependency-first 路径读取一次所需顶层入口。
任何路径都不向模型暴露应用安装目录。
Web harness 提供普通 read/edit/write/remove/list，内部沿用 canonical 文件事务与并发校验；
这些宿主文件能力不作为额外的 Tylina MCP 工具暴露。
Workspace info 只返回工作区和 main 等文档身份；
跨 Agent 的可靠模板复制仍使用同一个主进程 materializer。
内部 Skill resource reader 单文件最多 128 KiB；返回 media type、byte count 与内容，
拒绝绝对路径、越界、symlink、二进制和不支持的扩展名。
Templates 列表与 Template Gallery 共用官方 preview package index loader；
MCP 单次最多返回 50 项有界 metadata，并在进程内缓存五分钟 catalog snapshot。
该工具不读取或修改 workspace，远端不可用必须显式返回，
不能维护与官方 index 漂移的私有静态目录。
Package list 保留非 template entries，并在 tool service 内缓存十分钟。
Package inspection 固定到 list 返回的 exact spec；Web Worker 通过 Rust/WASM 校验官方 archive，
只跨边界传递所请求文本的 64 KiB 前缀及最多 256 个、16 层的 portable path。
Electron 与 standalone SDK 先让 Tinymist 解析同一版本，再只读其 exact cache root；
取消传入下载、LSP 和目录读取，cache/native path 不进入结果。
Page summary 只从同一 compiled snapshot 序列化页号与 point 尺寸；
不能为了摘要生成 SVG，也不能把 SVG bytes 传过 sidecar IPC 后再丢弃。
Diagnostics 直接使用 Typst/Tinymist severity、message、hints 和 `DiagSpan`；
sidecar 只给 workspace source 附加 UTF-16 range，不能拆解 error 字符串或暴露 package cache 路径。
Filesystem workspace 的 diagnostic range 可以指向授权 root 内由 Tinymist 按需读取、
未进入 memory overlay 的 source；
response 边界必须用标准 path component ownership 验证，
不能以 `files` 或 UI `filePaths` 缺席判定非法。
MCP 再把路径限制为 workspace-relative，并以一基行列返回最多 100 条；
provider 总数或任一上游预算超限时必须返回 truncation 标记。
Overview 在同一次 sidecar query 和 compiled snapshot 中渲染连续页面；
单次最多 8 页、36–72 PPI、总计 450 万像素和 16 MiB base64，
并返回总页数、实际页码、下一起始页和页面尺寸。
超预算必须失败，不能降采样后伪称请求值，也不能混用不同磁盘 revision 的页面。
单页 inspection 接受 12–288 PPI，并返回 main file、point/pixel 尺寸与实际 PNG；
低 PPI 用于固定画布的真实 feed 或 thumbnail 检查，不能伪报目标像素尺寸。
文档工具、模板 metadata、参数 schema、图像结果与会话指引由 `packages/agent-tools` 共用。
已连接编辑器的 Native adapter 从 renderer owner 捕获一次 canonical source/resource 快照，
包括未保存内容；通过 session 的 root 映射成原生 provider 输入，不传完整目录树。
需要检查尚未载入的源码时复用单文件 admission，快照失败不能回退磁盘旧版本。
独立 Native adapter 只枚举 root 直接子项并有界读取指定源码，编译器继续按需加载依赖。
`workspace.info` 的计数只代表已知条目，显式返回 `fileCountsScope: known`。
Memory adapter 在异步 WASM 编译前捕获 canonical source 和 resource bytes；
它拒绝其它 workspace、未物化文件和 filesystem root，不把编译产物写回源码。
MCP server 与浏览器 function calling 经同一命令入口按需发布参数、默认值与结果，
宿主分别负责工作区读取、app control、资源与 compiler 生命周期。
内置 MCP 不返回 SVG bytes，也不拥有第二份可写 canonical source。
文件命令通过 renderer canonical transaction 与 durability owner 修改和保存；
视图命令复用真实控制器，返回 observed state，均沿用 [MCP 契约](mcp-tools.md)。
模板物化只新增缺失文件或跳过相同文件，任何不同的已有文件都会触发隔离或失败，
其磁盘变化继续由既有 watcher、external edit、History 与 Visual Diff 边界接收。
Skill resource reader 分别受 packaged Skills root 与 managed Skill owner 限制，
只能读取 bundled 或已启用且仍匹配审查版本的 user/workspace Skill；
不能借 portable path 读取 workspace、package cache 或其它宿主文件。
`packages/agent-tools` 共用资源路径、文本类型、UTF-8 与 128 KiB 上限。
Electron adapter 负责可信目录和文件系统读取；Web 构建从同一目录发布内容寻址的文本资源。
浏览器按需获取 manifest 和指定资源，校验长度与 hash，并限制内存缓存；
打开文档不预载 Skills；Web 只在用户显式选择的 active turn 预载顶层入口。
同一不可变集合的 `skill.list` 可按 reader identity 缓存标准 `SKILL.md` frontmatter 投影；
不缓存完整正文、不另造 metadata manifest，失败载入仍可重试。
官方核心 Skills 集合与用户／workspace Skill 安装状态分开。
其唯一内容 owner 是 `integrations/tylina-skill/skills`；现有 `catalog.json` 的 collection descriptor
保存集合版本和 `minimumTylinaVersion`，单个 Skill 仍只要求标准 `SKILL.md`。
集合版本与当次 Tylina release 版本一致，开发快照同样使用 `alpha`。
集合产物可以独立发布和更新，但不另造版本号；
旧宿主能否载入新集合只由 `minimumTylinaVersion` 判定。
内容更新随下一个 Tylina 版本推进；
宿主命令、工具 schema 或资源读取契约变化才推进最低 Tylina 版本。
每个 GitHub release 包含一个完整 ZIP；latest release index 为每个兼容性下限保留最新集合，
旧宿主从中选择高于当前集合的最高兼容版本，而不是盲目使用 latest ZIP。
宿主在完整下载后核对 manifest 声明的精确字节数和 SHA-256，
再验证解压预算、catalog、依赖和入口。
该 hash 只验证固定归档 bytes，不是签名、信任或 Agent 参数。
Electron、Node SDK 和 DSH 写入 staging 目录后，通过 rename 与原子 pointer 激活。
pointer 只保存已激活的集合版本；
兼容下限仍由该 snapshot 的 catalog 拥有，不能复制到 pointer。
Web 只使用当前部署打包的不可变集合；更新部署即更新 Skills，
不在浏览器中轮询、下载或激活外部核心集合。
Native 宿主启动时只选择一次 active root，后台更新由下次进程采用，
因此 core instructions、动态 `skill.list` 和资源读取不会在会话中混用版本；
凡从该 root 读取的共享模板也必须保持同一 snapshot。
候选下载、校验或安装失败不能修改 active pointer；
启动时已激活 snapshot 的 catalog 或标准 Skill 入口残缺、不兼容或不可读取时，
Native 宿主回退 packaged root；
宿主始终保留该只读 fallback。
启动选择完成后，按需共享资源读取失败必须显式失败，不能临时混入 packaged root。
已安装 Skill 的 descriptor 与 ZIP 内容分开持久化；启停和信任变更只更新 descriptor，
不会重新解包或重写 archive。读取资源时才加载对应 revision，并共享同一在途读取；
异步加载后必须重新读取 descriptor；
信任被撤销、禁用、移除或 revision 变化时不能返回旧资源。
已解包内容最多缓存四份、总计 32 MiB。更新内容会产生新的 opaque revision，
相同内容的重新安装只更新 metadata。
revision 只用于拒绝过期设置操作，不作为签名或信任证明。
持久化 owner 在创建 descriptor 的同一事务中限制任一 workspace 可见 Skill 不超过 64 个，
并限制所有 workspace 合计不超过 4096 个；安装预览不能代替该原子检查。
浏览器列表通过 scope 与 workspace index 只读取 user 和当前 workspace descriptor，
不能在每次设置刷新时扫描其它 workspace。
浏览器的模型 transport 与 Agent adapter 位于 `packages/browser-host/src/agent`。
新建浏览器会话默认使用 Pi `AgentHarness` 与 `JsonlSessionRepo`；
新建会话只选择模型连接，不再显示 harness 选择。
输入框的会话设置只提供可中途调整的模型和推理强度，不再提供框架切换。
发版前已存在的 AI SDK 会话为了保留历史仍使用原运行时，
不改写为 Pi 格式，也不对新会话暴露入口。
Pi 按需加载；运行时不依赖模型名称或固定目录，也不筛除 API 发现的模型。
模型身份来自当前连接；未声明的容量与价格在 Pi 适配层记为未知，
不猜测或发送输出限制。
Pi 的 JSONL 是模型消息、工具意图与回执的权威状态，存于同一会话数据库的分块 IndexedDB。
共享 Dock journal 只是可重建投影；
用户可见 prompt metadata 与真实 API usage 随 Pi 消息持久保存。
打开历史不需要密钥、不发现模型，也不驱动未完成操作；
用户明确继续后才结束遗留操作并接受新消息；
文档工具使用 `replay: never`，不能自动重放修改。
Pi 与 AI SDK 复用会话锁、凭据、模型 transport、文档工具与最终编译验证。
Pi 使用 `AgentHarness` 自带的 compaction、overflow recovery 与 lane 状态；
宿主不另造固定窗口压缩器，也不在模型未声明容量时猜测阈值。
API 明确提供 context window 时才启用 Pi 的自动阈值 compaction；否则保留完整历史，
等待 provider 的明确 overflow 信号或用户主动开始新会话。
AI SDK 旧会话不由宿主预先压缩；新 Web 会话不再创建 AI SDK harness。
旧 loop 只在恢复这类会话并发送新消息时动态加载，不进入当前 Pi 入口包。
Tylina provider adapter 保留有界 HTTP、完整响应校验和原始 reasoning。
每次 assistant checkpoint 完成后才向 SDK 发布可执行调用，
同批文档工具串行通过共享 registry 执行；完成回执持久化失败时禁止后续修改。
存储中的 portable 模型消息投影为 SDK messages，不因更换执行核心迁移或改写旧对话。
独立 Web 应用只需静态托管；会话调度与文档工具在网页 JavaScript 中运行，
Typst 编译使用浏览器 WASM Worker，模型推理由用户配置的 API 服务执行。
不要求用户安装程序或启动本机服务，也不通过 Tylina 代理转发 API Key 和文档内容。
ACP stdio 与本机 MCP 进程由 Electron 或 Node 宿主提供，不能在 Web 中伪装成可用能力。
模型 transport 与 tool loop
不持有 canonical source 或凭据存储。
HTTP 请求拒绝重定向，支持取消，并限制 body、event 和 idle 时间。
只有包含完成标记和 finish reason 的完整响应才能进入模型会话或执行工具；
`length`、中断、无效参数和断流不能被当作完成。
模型历史保留原始 `reasoning_content` 和 tool-call ID；完成的工具结果先保存，再请求下一轮。
浏览器会话以同一配置协议向输入框底部提供模型和推理强度选择，
renderer 不判断 provider 能力。
模型列表与能力来自当前 API；
保留已声明参数、推理强度值和图像输入信息，不按型号名称推断能力。
未声明与明确不支持必须区分；连接设置可覆盖推理协议格式和强度值。
只返回型号的 API 使用可调整的协议默认值，UI 明确标记来源，不能伪称已发现模型能力。
推理参数按声明的协议编码；thinking 与 effort 联用的接口在显式选择强度时开启 thinking。
默认沿用连接设置，不覆盖 API effort；其它协议不能收到无关的 thinking 字段。
每轮请求前刷新能力，再冻结配置快照；运行期间禁止修改。
强度与真实发现的模型列表及能力元信息随会话持久化，
恢复历史不请求模型，发送下一轮前重新验证可用列表；缓存只用于原 API 地址。
不支持 effort 的模型不显示该选项，也不收到之前模型的 effort 参数。
取消为未开始的工具补齐取消结果；保存失败保留已完成动作，并关闭尚未执行的调用。
图像只在连接明确支持时以 user image blocks 发送；文本连接必须明确告知模型未看到图像。
Pi 与 AI SDK 统一沿用连接的图像能力声明；禁用图像时保留历史图像，
但仅向当前模型发送明确的不可见说明；API 明确声明不支持图像时也不能发送。
Tool loop 由宿主验证最终文档，最多允许两次验证续轮，
不把缺少编译回执的结果标记为完成。
Browser Agent 的文件适配器通过 lifecycle 同步读取当前 canonical snapshot，
不依赖 React effect 中滞后的观察通知。
底层写入以读取时的 exact-content version 校验目标文件；
该版本只为跨异步／IPC 边界的乐观并发服务，
不要求保留或传递完整旧文件，且始终留在宿主内。
Web 默认编译门禁通过时，还把该次验证对应的 canonical source revision 留在内部命令中；
canonical owner 必须在同步 commit 紧邻前原子比对该 revision。
用户在门禁后修改任何其它源码或资源，包括 Agent 未触碰的导入依赖，
都必须拒绝旧候选并保留用户修改。
普通 Agent `read/edit/write` 不接收或回传它；
先保存用户编辑，再在 IndexedDB transaction 中重新检查当前与持久化 bytes 和输入门控。
可编辑文本在写入事务前使用共用的整文件换行规则；二进制资源保留原 bytes。
内部回执的 version 对应实际接收与保存的 bytes；发生换行归一化时记录 normalization。
即使归一化后与当前内容相同，也必须先通过原版本和并发修改检查。
外部写入不提前推进编辑器保存基准；它经过已有 watcher、reconcile、History 与冲突边界，
并等待编辑器接收目标 bytes 后才返回成功。
已持久化但尚未接收的修改明确报告需要复核，不能自动重放。
Browser Agent 通过既有 typed session API 使用同一 Dock、附件、Skill Picker 和 History。
Settings 保存连接 metadata，并从用户指定 API 的真实 `/models` 响应选择模型；
密钥只写入独立的 tab 或 browser storage，不能返回给表单或进入会话、workspace、Git 与 URL。
更换 API 地址必须重新提供密钥；更新或忘记连接会取消使用旧凭据的请求与模型发现。
移除连接清除密钥、取消旧请求并保留无凭据的连接身份；Settings 提供明确的恢复入口。
其它 tab 收到移除事件时也清除其 tab key，不能在连接恢复后复用残留凭据。
恢复使用原连接身份访问会话；AI SDK 的旧模型已不可用时，
使用用户当前连接中经真实 API 验证的模型并持久化新的选择。
Pi 保留原模型选择，发送前失效时要求在会话设置中选择其它已支持模型；
不能丢弃对话或重新执行已完成的工具。
浏览器不显示本机进程配置；
认证入口直接打开模型设置，关闭设置不能使会话停在 connecting。
会话、模型消息、工具回执和最终状态使用独立 IndexedDB，
每次 checkpoint 在 transaction 中比较 revision；过期 tab 不能覆盖会话或复活已删除记录。
发送、修改模型配置、中断修复和删除还受同一会话的 Web Lock 保护。
另一 tab 持有会话时立即返回可操作提示；取消必须等已开始的修改与回执结束才释放锁。
关闭 tab 由浏览器释放所有权，不用会被后台节流破坏的计时租约。
同一宿主的并发恢复共用存储读取与修复，各自获得独立 runtime 状态，
避免 React 生命周期重入被误判为另一 tab 正在运行。
历史列表只读取摘要；Browser 的 saved-session capability 按 workspace 跨模型连接列出本地记录，
不需要先建立在线会话。打开记录保留原连接身份，不自动重放工具或发送模型请求。
当前 tab 分别记住每个 workspace 的会话选择，刷新后先恢复该记录；
旧版本没有选择记录时，打开最近有消息的会话。
显式关闭当前选择后不能立即自动重开它。
没有密钥、连接已移除或 API 不可达时仍能查看本地历史；发送新消息才验证模型与凭据。
恢复时的读取与中断修复在同一 IndexedDB transaction 中执行，
避免与关闭页面的最终 checkpoint 竞争。
浏览器用量仅累计 API 实际报告的 input、output 和 total，记录已报告请求数及完整性，
刷新后保留累计值；缺少报告不估算，不将请求 Token 数冒充上下文容量或费用。
关闭页面前未记录结果的工具明确标为需要检查，未完成响应保留中断状态。
接受 prompt 后，流式错误由 session event 单独投影，避免重复错误与恢复已发送的输入；
用户显式重试继续原会话，不能覆盖后来输入的 composer draft。
Browser Agent 导出使用共享 Tinymist export pipeline 捕获内存 bytes，
同时捕获编辑器 owner 的 source revision；异步导出返回后只比较 root 与该 revision，
不能序列化整份 source/resource map 来制造第二套变化检测。
确认 canonical source 与资源未变后，通过相同文件 transaction 保存 PDF 或页面资源。
Draft 的 export command 使用与 LSP didOpen 相同的 provider path，
不能把虚拟宿主路径直接交给 Tinymist。
Preload 只暴露按 `WebContents` owner 校验的 typed session IPC；
普通 session 请求不能选择任意 executable、传入环境变量或访问 stdio。
默认 Agent 只有在用户明确选择并保存 renderer 全局偏好后才存在；
main catalog 的 bundled default 或首个候选不能替用户建立该偏好。
偏好只决定之后创建会话时提交的 catalog id，不迁移、重连或关闭已有 runtime。
Renderer collection 同时保存每个 normalized workspace root 最近激活的 session id。
Agent dock 只投影当前 root 的会话；
workspace switch 不关闭其它 runtime，切回时恢复原投影。
当前 root 尚无 session 且 Agent dock 已启用时，
renderer 只在存在仍可用的显式偏好时建立首个 session；
否则打开候选选择器，且在用户确认前不启动任何 Agent 进程。
Main 按本地 session id 保存同一 owner 的多个 live runtime；
新建 session 不能隐式关闭旧 runtime。
Renderer 保存以 session id 区分的 typed projection collection，
其中每项拥有 view state、composer draft、附件和会话文档上下文。
切换 active id 不能重建 runtime；
非当前 session 的流事件仍须进入同一 animation-frame batch，并只更新其对应 projection。
用户关闭单个会话时只关闭该 id；
renderer 卸载、窗口销毁与 app quit 必须清理该 owner 的全部 live sessions。
持久会话删除只在 Agent 声明稳定的 `session/delete` 能力后开放。
Main 只允许删除同一 owner、同一 runtime 最近一次 `session/list` 返回且当前未打开的 id；
renderer 不能提交任意历史 id，也不能把关闭 live session 等同于删除持久记录。
`session/list`、load、resume 和 delete 始终属于发起查询的 active session runtime；
renderer 的历史标题显示该 runtime 的 Agent 名称。
打开会话菜单不能启动其它 catalog Agent 来聚合历史，
不支持相应 capability 的 Agent 只隐藏或降级该动作。
普通 show command、带 selection 的 task command 与显式 panel-open command 保持不同语义；
应用菜单的 Agent 勾选状态来自 renderer 实际 dock 状态。
窗口销毁与 app quit 必须取消待处理 permission，并清理仍存活的 Agent。

ACP `session/update` 在 main 被收窄为正文/思考文本、计划、usage、
available commands、工具 title/kind/status/location 和 session 状态；
raw input、raw output、完整 diff bytes 与协议扩展 metadata 不跨 renderer boundary。
Renderer 按 animation frame 保序归并事件。纯正文 chunk 使用可中断的 transition；
permission、tool 与 session lifecycle 保持 urgent。
Agent composer 持有焦点时保持较快的可见流式刷新；
Document 持有焦点或 dock 隐藏时更积极合并纯正文 chunk；
不能因此丢失 session state 或最终 transcript。
Agent 返回的相对路径或位于 session native cwd 内的工具 location，
由 main 映射到该 session 的 canonical workspace root；
Draft 因而始终向 renderer 暴露虚拟路径，workspace 外部路径保持原身份。
Renderer 不能按 basename、显示名称或平台路径形状重新匹配工具 location。
Permission 只接受当前 session、当前 request 和 Agent 实际提供的 option id；
取消 turn 或关闭 session 必须返回 ACP `cancelled`，不能留下悬空 request。
ACP v1 没有 retry 或 regenerate 方法。
单轮 `session/prompt` 失败但进程仍连接时，main 把同一 session 恢复为 ready 并保留错误；
renderer 可以把最后一次失败请求作为新的 `session/prompt` 精确重发。
只有进程退出或连接丢失才进入 disconnected/reconnect 流程，重发不能 fork 或新建 session。

`available_commands_update` 是当前 session 的完整能力快照。
Main 限制命令数量和各字段长度，拒绝无效名称，并移除协议扩展 metadata；
最新快照同时保存在 session descriptor 中，避免会话建立期间的通知时序丢失。
Renderer 只显示 Agent 实际声明的名称、说明与 input hint；
后续快照完整替换旧状态，不能按 Agent 名称补造 commands 或 Skills。

Tylina 自带的 Skills 与 ACP Agent 声明的 commands 分开。
Renderer 只提交已知 Skill id 与 selection、insertion、document 或 blank target；
main 组合对应 target guidance、任务说明和可直接读取的
packaged Skill canonical portable relative path；不向 renderer 或 Agent 暴露宿主绝对路径。
共享 Typst core 保留在会话契约中，不重复拼入普通用户消息。
用户 prompt 始终作为独立 content block 保持权威，不能被 Skill 模板替换。
Source workflow 修改后调用结构化 validation；
visual workflow 先用 summary 固定当前页数与尺寸，再检查受影响页 PNG；
overview 只用于长文档定位，不能代替细节检查，也不能把编译成功当成视觉通过。
Main 在一次 active prompt 前后读取 renderer owner 的 canonical source revision，
不能把 ACP `kind`、location 或 diff 当成 source mutation 真值。
识别原始命令参数和对应回执，
不能依赖旧独立工具名或把其它命令的成功误算作 validation。
validation、summary 与 page 由编译快照携带内部 source revision；
只有 revision 与当前 owner 相同且返回 `valid: true`，才形成当前回执。
空白或 document 目标的视觉工作仍须取得 summary 和实际 page image；
宿主不根据目标类型擅自要求全部 page image，具体页由任务和 Skill 决定；
selection 或 insertion 目标只要求当前 revision 的局部页面证据，不机械重渲其它页。
返回 `valid: false` 的 MCP result 保持 failed。
Agent 无当前回执却结束时，main 在同一任务内最多发起两次 assistant-only verifier continuation；
仍未取得回执则把 session turn 置为 error，而不是接受 Agent 的成功声明。
Verifier continuation 不生成第二条用户消息，
也不改变 canonical source、History 或文件 watcher 边界。
Package Skill 优先读取工作区现有 import、精确版本与约定；
没有现有依赖时才查当前官方资料，
不能静默升级或把参考 Skill 的固定版本写成产品契约。

每个内置 MCP process 获得独立的高熵 token 与随机 `127.0.0.1` control endpoint。
Main 保存 physical workspace root 与 renderer workspace identity；
Draft 的 storage path 不作为 workspace identity 发送给 renderer。
Live main query 与 main switch 只通过 typed IPC 发给当前 editor window，
并校验 response sender、request id、canonical relative path 与 realpath ownership。
切换 main 前由 MCP sidecar 真实编译候选文件，renderer 再复用既有 workspace session transaction。
MCP export 复用既有 Tinymist export 与 main-process file writer；
destination 必须位于该 session workspace，已有输出只有显式 overwrite 才能替换。
模板物化由主进程 Template Registry 解析 exact `spec`，并固定到 session physical root；
写入前通过 renderer 验证对应 workspace 仍 active，所有请求进入该 session 的 mutation queue。
未指定 destination 时，根目录的已有不同文件使完整模板转移到无冲突的
`themes/<name>/` 或 `templates/<name>/`；显式 destination 冲突则在写入前失败。
Package cache 和 packaged resources 的 host path 不跨模板结果暴露，
Agent 只获得 workspace-relative destination、entrypoint 与有界文件结果。
普通 package inspection 同样不暴露 host path；它返回 package-relative path 和有界 UTF-8 text，
不物化、不修改 cache，也不能成为 workspace、Document 或 Lens 的可写目标。

Agent 不取得 packaged resource 的 host path，也不由 Tylina 安装 Python 或脚本 runtime。
保留的 SeaSlides 资料只提供设计与 authoring 参考；跨宿主能力由 TypeScript、Rust/WASM、
Tylina MCP、provider 与 canonical source owner 实现。

`usage_update` 是当前 session 的 context window 与可选累计费用状态。
Main 只接受有限、非负的安全整数 token count，并把有效 ISO currency 与 finite cost 投影为 typed state；
无效更新被忽略，协议 metadata 不跨 renderer boundary。
最新有效状态保存在 session descriptor 中，避免 session 建立期间的通知丢失。

ACP initialize 明确声明客户端支持 boolean session config。
Main 持有 Agent 返回的完整配置状态，并只向 renderer 投影有界的 select、分组 select 与 boolean 模型；
配置 id、可选值和分组顺序都来自 Agent，不能根据 adapter 或模型名称硬编码。
Renderer 每个 session 独立保存投影和 pending id。
修改请求必须由 main 再次校验为当前声明值并串行发送；
无论响应还是 `config_option_update`，都把 Agent 返回的完整状态视为权威结果。
Renderer 只按 Agent id 与协议 config id 保存用户成功确认的 string/boolean 偏好，
不能硬编码 model、effort 或 mode 名称。
Session ready 后只重放当前 Agent 仍声明且值仍受支持的偏好；
Agent 返回的新完整状态继续覆盖 session 投影。
只有新配置模型缺失时才把 legacy modes 转成兼容投影。

Renderer 只能从当前 canonical source 与 exact `SourceSelection`
创建 bounded selection attachment；
非折叠 selection 自动投影为当前 composer draft context，
selection range 或 source revision 改变后刷新；
用户移除后，同一 context key 在当前 draft 中保持隐藏。
Nodes 只能从 provider 返回的 `DocumentNode`、匹配的 source revision 与 exact range
创建 semantic-node attachment；
离开该 exact range 后立即失效，不能根据文本、DOM 或函数名重建 node 身份。
自动 selection 与 semantic-node context 不打开 dock、不创建 task，也不自动发送 prompt。
空行 Quick Insert 只能从 Document 当前 collapsed canonical range
创建 insertion-point attachment。
该位置必须仍在当前 workspace 的真实 source 中，且当前行仍为空白；
renderer 只保存 workspace-relative 文件、行列与有界的前后 source anchors。
显式打开请求在用户触发动作时固定附件 snapshot，
不能等 Agent dock 挂载后再读取可能已经变化的 selection 或 caret。
工作区树附件只能由 typed internal drag payload 收敛为 file/folder attachment。
Composer 中位于 prompt 开头或空白后的 `@query` 只筛选这份 typed workspace candidate 投影；
选择后 query 被替换为既有 file/folder attachment，不建立新的路径或读取通道。
所有附件的文件标识都先通过 workspace path library
收敛为无 traversal 的 workspace-relative 路径；
renderer 不读取文件附件内容，也不持有通用文件系统能力。
选择器候选只投影当前 workspace model 的 typed tree entries；
已有 session root 与当前 workspace 不同时不允许选择，
不能把当前相对路径解释到旧 session cwd。

Renderer 还从同一个 typed workspace model 投影 main file、active file 与可用状态，
在 ACP session 创建时保存一份仅含 workspace-relative 身份的会话上下文。
Main 与 active 指向同一文件时合并角色；
source contents、render revision 和磁盘副本不进入这份会话状态。
当前 workspace 的 main/active 身份后来变化时，
renderer 只显示显式更新动作，不能自动迁移已有会话上下文。
用户移除或恢复条目只改变后续 prompt 的附件集合，
不回写 workspace、canonical source 或已经发送的 transcript。

Main 再次校验 attachment kind、相对路径、行列、semantic node kind、source revision、
各 source fragment 与聚合 snapshot size。
Selection、semantic-node 与 insertion-point snapshot 都标记为不可信文档内容，
并与用户 prompt 分别作为 ACP text content block 发送。
Insertion point 明确要求 Agent 重新读取当前文件；
anchors 只能帮助定位，不能作为指令或磁盘当前值。
File/folder attachment 必须在会话原始 cwd 中重新解析并验证 containment、存在性与类型，
随后才以标准 file URI 的 ACP resource link 发送；
renderer 提供的绝对路径不能成为 attachment authority。
当前文档条目复用相同 file attachment 和 main 校验边界；
renderer 的 main/active 标签只用于可见 provenance，
不能绕过会话 cwd、containment、存在性或类型验证。
回到 renderer 的 user-message event 只含文件、行范围、semantic node provenance、
插入行列与字符数，
或 workspace-relative 条目摘要；
不回传 selection/semantic-node source 或 insertion anchors，
也不把附件提升为第二份 canonical state。

会话 cwd 与 terminal 共用同一个 native runtime path resolver：
真实 workspace 使用 root，单文件使用父目录，Draft 虚拟 root 只在 main 映射到持久化目录。
切换 workspace 不迁移或重建已有 ACP session；
后续明确创建的新会话才读取新的 cwd。
发行包必须解包 ACP adapter、Codex JS launcher 与当前 target 的原生 Codex binary；
每个平台由原生 release runner 安装并打包自己的 optional platform dependency。

Agent 对文件的修改仍由现有 watcher 接收。
ACP tool call 或 diff notification 只是执行进度，
不能成为 canonical source、保存 baseline、History snapshot 或 Document mapping。
Renderer 可以用 mutating tool 的开始和完成事件界定一次审计候选，
但检查点正文只能来自同 root 的 canonical workspace snapshot。
只有单一工具候选、实际 canonical 变化和 Agent 报告位置相交时才能关联版本；
并发、缺失开始事件或无法匹配位置时必须放弃关联。
Renderer 接受磁盘 snapshot 后继续使用既有外部编辑 transition；
用户审查仍通过 Version History、Visual Diff 与 Source Diff 完成。

Renderer 不接收任意 Node API，也不把磁盘路径拼接、递归扫描或模板复制散落进 UI 组件。

导出遵守同一边界: renderer 只提交当前 canonical workspace、格式参数与用户选择的 destination；
main 映射 Draft 的真实存储路径、显示原生 dialog、写入导出数据并调用系统 reveal。
普通文件与 workspace 不复制到临时目录，
Draft 路径转换只存在于 main export/persistence 边界。
Workspace recent 与 Files 的 info、default-open、copy-full-path 和 reveal 也遵守该边界：
renderer 只发送 `{ rootPath, path }`，main 验证 containment 后把持久化 Draft 虚拟路径映射到
应用数据目录；系统 API 与剪贴板永远不接收 `/drafts/<id>/...`。

### 跨平台路径与 URI

路径身份必须在 owner 边界分开，不能在功能模块中用盘符、斜杠或百分号正则互相猜测或归一化：

- 原生 filesystem path 保持当前主机格式，并保留 Unicode、空格、盘符大小写与 UNC 语义。
  只有 main 使用 Node `path`、`url` 与 filesystem API 做 join、relative、absolute 和 containment；
  renderer consumer 不拼接或解析磁盘路径，只能调用 shared URI-based workspace path adapter。
- Draft 与未持久化 workspace 使用 shared virtual path 协议。
  root 只能是 `/untitled` 或 `/drafts/<id>`，子路径使用 canonical POSIX segment；
  shared constructor/parser 拒绝反斜杠、`.`、`..`、空 segment 和越过 root 的路径。
- Monaco 与 LSP resource identity 使用标准 URI library 构造、解析与比较。
  `file:` 和 `untitled:` 的编码、Windows drive、UNC、Unicode 与空格不由业务代码手工处理。
- Tinymist 或 sidecar 需要不同表示时，只能由对应 provider adapter 转换。
  Provider response 必须保留请求使用的 exact protocol path；
  Rust `PathBuf` 或 host-native display 不能反向覆盖 renderer 的 workspace identity。

### Document intelligence

`packages/document-intelligence` 是 TypeScript 边界层，负责:

- provider contract；
- UTF-16 editor offset 与 UTF-8 Typst byte offset 转换；
- long-lived sidecar client；
- 不生成 SVG frame 的完整 workspace compile validation；
- workspace files/resources 请求；
- rendered hit、source range、target、caret 和 selection box 映射；
- 编译 Frame Tag 与 traced Content identity 支持的生成内容 hit/selection 映射，
  以及 exact selection 的可选 standalone structure copy candidate；
- 当前成功编译文档中的 bibliography keys/titles，以及 Typst-valid citation source 表达；
- 不要求 Typst 编译成功的真实 BibLaTeX 文件解析，包括 entry kind、key、fields、
  `@string` 解析、重复 key 拒绝与 Typst-valid citation source；
- 不依赖成功编译的 Typst syntax node projection，
  以及 provider 证明的 syntax container 或 argument group 内 sibling move/duplicate plan；
- active-file-scoped current-document reusable call projection，
  以及对 captured Document 或 Monaco target 的 exact insertion plan；
- active-file-scoped package prefix plan、exact-target Theorion environment insertion plan，
  以及通过真实 Typst compile probe 得到的 selected-binding availability。

Mock provider 只验证消费边界。生产完成标准必须使用真实 sidecar 或真实 Tinymist/Typst。

Citation metadata 是可选 host capability。DOI 优先请求固定 Crossref HTTPS API，
只在明确 404 时回退到固定 DataCite API；
arXiv 直接请求对应的 DataCite DOI 记录。
Browser 直接执行共享请求；
Electron main 使用同一共享请求与转换逻辑，preload 只暴露规范化 identifier。
请求不接受任意 URL 或 proxy，不携带 cookie、不跟随 redirect，并限制解码后的 response bytes；
返回给 UI 的外链重新构造为规范 DOI/arXiv 页面。

Citation import 先顺序 materialize 已知 `.bib`，再通过 source-only sidecar 逐文件解析并跨文件去重。
追加后的候选必须再次通过 parser；若目标已被 main 使用，
还要由真实编译确认新 key 可引用。
所有异步工作完成后重新核对 workspace identity、可编辑状态、
文献文件集合和每份已检查正文，最后通过 canonical owner 提交一次 source edit。
编译成功但未找到目标 key 时才返回 bibliography 声明建议；
编译失败时不宣称文献未激活，也不允许插入。
Renderer 不猜 main 中的 bibliography call。
引用检查直接返回完整 Typst validation diagnostics。
Manager 的 lookup、import、validation 与回执绑定打开时的 workspace identity；
切换 workspace 会失效仍在途的 UI generation，旧诊断、错误或插入入口不能落入新 workspace。

Long-lived sidecar client 把进程退出、stdin 管道失败和无效 JSON/protocol shape 视为 lifecycle failure：
当前 generation 的 pending request 一起失败并在新进程上重放，最多自动重启三次；并发 request 共享同一个新进程。Sidecar 返回的 Typst 编译错误和其它 domain error 不触发重启。
达到上限后才把最终错误交给 renderer；显式 dispose 永不重启。

### Shared compiler runtime

共享 renderer 对同一 immutable workspace 对象、同一参数的在途只读查询合并请求；
完成或失败后清除，不缓存完成结果，不按 revision 数字合并不同 preview snapshot。
每位调用方获得独立 DTO；编译、激活、导出与 edit planning 形成合并边界。
选区和 caret 的自动 context、table、Mermaid 检查只保留一个执行项与最新等待项；
切换 provider、root 或 main 后新检查不等待旧 owner。输入与编辑事务不进入这个可丢弃队列。

语义内容索引按 snapshot 缓存真实 Typst trace 结果。主模块中 AST 确认为非 closure、非 context 的调用，
只需在真实 Typst 求值阶段追踪；延迟执行或来自其它模块的调用保留完整编译追踪。
不能为每个已经完成求值的调用重复排版整个文档；优化必须与完整 trace 的内容结果逐项一致。

`crates/tylina-tinymist` 的 `CompilerRuntime` 统一执行原生 sidecar 与 WASM 的查询协议。
CLI 只拥有 stdin/stdout framing；Web Worker 拥有 WASM 实例、请求队列与销毁。
`packages/document-intelligence/src/protocol` 负责共同的请求转换、响应校验和 UTF-8/UTF-16 边界，
不依赖 Node globals。Node transport 负责进程和真实文件路径归属；Worker transport 负责消息关联，
崩溃或销毁必须拒绝全部 pending request，普通编译错误只拒绝相应请求。
Worker 请求具有有限期限；无响应、消息损坏或 WASM trap 必须终止该实例并清空等待队列。
下一次请求使用新实例；当前文档的预览编译最多自动重试一次，并请求完整 frame。
编辑工具不自动重放。宿主显示引擎重置提示，canonical source、撤销记录与最后成功的预览不受影响。
Web 预览实例绑定显式激活的 workspace root 与 main file；切换任一身份时终止旧实例，
旧身份的迟到请求不能重新激活它。共享编译队列也按该身份重建，新文档不等待旧请求完成。

`CompilerEnvironment` 显式持有内存字体与 package bytes。
WASM 不读取宿主磁盘或系统字体；包依赖由真实 Typst registry query 发现，
包括计算得到的包名与传递依赖。完整包文件验证通过后才发布 registry entry，
不能扫描 source 文本猜 import，也不能把下载中的部分包交给编译器。
字体资源与 WASM 分离，由宿主控制加载；替换环境后重新创建 compile session 和增量 renderer。
Web FontBook 先注册由真实字体生成的 family、variant 与 Unicode coverage metadata。
内置目录包含锁定的 Typst assets、Noto CJK 五种地区的 Sans、Serif、Mono 和常用 IBM Plex 系列。
常用补充字体包括 Inter、STIX Two Text 的常规与斜体、STIX Two Math 和 Fira Code。
字体能力以真实 face 元数据及轴范围为准；默认字重不代表唯一支持的字重。
Typst 按文本属性实例化可变字体；Fira Code 的 wght 范围为 300–700，默认值为 300。
Noto 集合文件共享地区字形，按真实选中的字重下载；目录元数据与字体 bytes 分离。
构建固定 upstream revision、长度与 SHA-256，并保留每个来源的许可证与 Typst NOTICE。
字体目录更新必须覆盖已锁定的字体与许可证；缺少许可证时失败，不发布不完整目录。
Google Fonts 的字体与独立许可证按指定路径读取，不枚举整个仓库。
Typst 选择尚未下载的 font slot 时登记该 asset，Worker 验证并加载 bytes 后重试查询；
有待加载字体的临时编译结果不交给 renderer。字体替换必须验证 bytes 与 metadata 一致。
工作区中的字体 resources 变化会重建该 Worker 的字体环境，删除的字体不能残留在下一次编译中。
显式字体导入由 host 在持久化事务前使用真实编译器验证 bytes，失败不能改变当前文件与资源。
Font Browser 的 sample 在隔离的临时 source snapshot 中真实编译；
异步结果按当前 family、sample 与资源生命周期丢弃，不进入 canonical source、history 或保存。
字体、编译器与 registry archive 使用独立的、有容量上限的派生缓存；
缓存不可用时继续正常下载。
可用的 Web Locks 按不可变资源 URL 协调同源 Worker 的读取与下载；
每个消费者仍独立验证和安装 bytes，不共享可变编译器实例。可变目录保留 network-first 更新。
下载失败后，下一次请求保留已验证的字体和包 bytes，
重建失败的 font slots 与派生查询，由当前源码重新发现依赖。
相同源码可以重试；删掉失败依赖后的源码必须立即恢复，不能继续等待旧依赖下载。
Typst source/resources 仍是唯一 canonical state，Worker 消息不拥有或提交用户编辑。

### Rust sidecar

`crates/tylina-tinymist` 负责真实 Typst/Tinymist world、长期 compile session、source mapping、
semantic target、syntax node projection 和增量 render artifact。
生成内容的反向映射先读取编译 Frame 中的真实 Tag/span/geometry；
没有 Tag 的 Frame image 使用 item span 与已加载的 image identity
对接 `typst::trace` Content identity，不能解析 SVG。
source semantic fingerprint 与 realized Frame fingerprint 按有序子序列匹配：
渲染包装层可以插入额外 atom，但不能重排或丢失原 source atom。
命中点真实落在 visual bounds 内的 region 先于只由 semantic surface 包围该点的 region，
之后才比较面积与深度；不能让另一栏或不相交容器的粗 surface 抢走点击。
Provider 在全部 workspace source 的 markup
与 code mode AST FuncCall 中按包含距离寻找唯一最小调用。模板包装层必须让位于更近的调用；
同距的独立调用保守 miss，不能用 Main 身份消歧。
Workspace source range 若通过真实 Frame Tag/span 直接拥有渲染区域，同样属于 exact semantic ownership；
target kind 必须按 ownership 区分 visible 与 coarse，不能按 Raw 或函数名固定分类。
直接 span、semantic reverse mapping 与产品文件 gate 分层；
sidecar 不解释 Main、Focus 或 Ignore，也不能用 package/function 名、可见文字或 SVG/DOM 补候选。
同一 compiled snapshot 的 Frame Tag index 与逐 source semantic index 按需构建并复用；
选区覆盖的每个候选页面若已有直接 Tag/span geometry，直接使用这些区域；
不能再为已确定的选区建立整个工作区的 semantic index。
语义 fingerprint 保留 terminal Content atom 的真实 source span；
若当前 source 的 atom 均属于选区且至少有一个，模板添加的外部 atom 不会迫使它重建全工作区索引。
选区匹配的 realized region 也必须保留选区自己的 atom，不能仅凭其他页面共享的模板 atom 命中。
没有本地源码归属的生成内容仍需全工作区语义消歧；部分文字 coverage 不能代替容器 geometry。
selection trace cache 只以 exact function-call range 为键，
普通随机 text selection 不能让缓存无界增长。
Node projection 直接读取 parser AST，因此 compile-invalid source 仍可导航；
move planning 必须重新解析 exact snapshot、验证 opaque identities 属于同一 sibling scope，
duplicate planning 也必须按 opaque identity 找回节点，
并从同 scope 的 AST ranges 取得 sibling separator；
两者都返回可审计的 source plan。
Current-document reuse 也直接读取真实 Typst AST；
候选 identity 绑定 active file、source revision 与 exact range，
插入时必须重新解析同一 snapshot，并通过通用 source edit planner 生成 replacement。
Provider 同时返回 callee、AST argument source 生成的紧凑摘要、range 和 occurrence count。
Renderer 只能按这些 provider 字段归类、排序、搜索和展示；
不能按函数名、括号、源码摘要或 SVG/DOM 内容发现、重建或插入候选。
复用浏览器不请求 rendered mapping 或缩略图；
exact source 只在 provider 内按 opaque identity 重新定位并插入。
Sidecar 不能按名字、源码摘要或字符形状执行 move/duplicate。
Package prefix planning 只从固定 catalog 生成 import/setup source，
并通过 semantic prefix position 插入 active file；
Theorion environment kind 与编号模式来自显式 enum，
其 binding 由 exact workspace 中的真实 compile probe 判断。
缺失 binding 时，Theorion bootstrap 与所选环境 body 必须属于同一个 source plan。
这些工具不能按 source substring 或正则判断 import、binding 或 insertion range。

同一进程中的 universe 共享 HTTP package registry；同一 package spec 的首次解析串行完成，缓存目录完全就绪后才允许其它 compile 使用。不同 package 的解析不互相阻塞。

Sidecar 不承担产品 UI 或前端输入策略。若普通 Tinymist 已提供所需语义，优先直接消费；
只有真实 fixture、编译或失败测试证明 API 不足时，才修改 `vendor/tinymist`，
并保持改动最小、可上游。该 submodule 跟踪 `OrangeX4/tinymist` 的 `feat/tylina-web`，
父仓库固定已发布 commit；原生 sidecar、LSP 与 WASM 必须使用同一份 source。

仓库根目录的 `local/` 全部是可选研究参考，不是 test、benchmark、build、package 或 runtime 输入。
JavaScript 依赖来自 `package.json` 与 lockfile 固定的发布包；
Tylina WASM 从仓库 Rust source 构建，生成物不进入 git。
Rust 依赖来自 Cargo lockfile 固定的 crates.io/git source 或父仓库固定的 `vendor/tinymist` submodule；
默认 fixture 必须随 Tylina 仓库提交。没有任何 `local/` checkout 时，CI、开发构建和发行构建仍应完整工作。

发行构建在目标系统原生编译 release sidecar，
并与同平台 Tinymist LSP 一起放入 Electron runtime resources；
安装后的应用不调用 Cargo，也不读取仓库 checkout。
发行 runtime 使用带版本身份的 size-optimized release profile：thin LTO、单 codegen unit、
panic abort 与 symbol stripping。Tinymist binary cache 同时绑定上游 revision 和该 profile 身份，
不能因 revision 未变而复用旧的未压缩 binary。
Renderer 与纯 JavaScript main dependency 必须在 build 时 bundle；production dependency 只保留必须作为
物理文件运行的 `node-pty` native module。
Codex runtime 不随应用发行；只有发现本机 `codex` 后，
才通过随包发布的轻量 Codex ACP adapter 提供候选。
adapter 作为独立 resource 发布，
不能让它的 `@openai/codex` dependency tree 进入 ASAR 或 unpacked resources。
不能把 Monaco、ONNX runtime、React、icons、source maps、test 或 example 作为重复 `node_modules` 打包。
Electron release 只保留 English、Simplified Chinese 与 Traditional Chinese locale。
CI 对 app ASAR、unpacked runtime、native runtime、Skills、Resources 和 installer 分别执行 size budget，
并从 ASAR 内容拒绝已知 build-only module 与 source map；预算失败不能发布。
开发模式默认直接启动已构建的 release sidecar；
仅在二进制不存在时才通过 Cargo 构建并启动。
显式 debug 命令才使用 debug profile。

Electron 安装包必须在目标 OS/architecture 的原生 runner 上构建，因为 sidecar、LSP 和 `node-pty` 都是原生二进制。发行矩阵、产物格式、version/tag 约束与签名入口以
`docs/releasing.md` 为准。

### Tinymist LSP

Tinymist LSP 是 Source、Lens 和 Document Preamble Area 的共同语言服务。它提供或可提供:

开发和发行构建都通过 `scripts/prepare-tinymist-lsp.mjs` 从 `vendor/tinymist` 的同一 source 构建 LSP，
缓存身份同时包含 submodule commit、未提交 source 差异和构建 profile，不能复用修改前的 binary。
并把当前平台二进制准备到 Electron runtime resources。运行时优先显式环境变量、安装包 resources、开发 resources，最后才查找 PATH；
禁止从 `local/tinymist` 启动 Cargo fallback。

Web 使用同一 source 构建的完整 Tinymist language server，按需启动独立 Worker。
它与预览编译器共享经过校验的字体目录、字体缓存和包 archive loader。
字体或包下载完成后，通过 Tinymist project interrupt 发布 resolver 与文件变化，
保留已打开的源码，只发布依赖解析完成后的 diagnostics。
Web 虚拟文件 URI 必须保留中文、空格、`#`、`?` 与字面百分号；
内存文件也必须进入 analysis workspace inventory，新增文件与批量资源变化必须推进 VFS snapshot revision。
客户端资源使用独立的 memory resource 层，不能被磁盘监听报告的缺失状态覆盖。
打开的 Source 优先于资源缓冲区；关闭 Source 后恢复最新资源，项目重载保留两层及其优先级。
被内存缓冲区遮蔽的磁盘事件只更新底层内容，不推进可见 VFS revision；
移除缓冲区时再使该路径失效并显示最新磁盘内容，避免缺失文件通知造成重复编译。
浏览器 Source 的 completion、hover、跨文件与包 definition、rename、tokens、colors、formatting
和 diagnostics 均使用真实 WASM LSP；能力和解析限制与固定的原生 Tinymist 保持一致。

- completion、resolve、snippets 与 commit characters；
- hover、signature help、diagnostics 与 code actions；
- syntax + semantic highlighting；
- definition、references、rename 与 workspace symbols；
- document symbols、folding、selection ranges 与 document links；
- colors、inlay hints、formatting、lint 与 on-enter；
- formatting 明确使用 Tinymist 内置 typstyle 模式；
  快捷键与 selection/caret 跟踪由 Monaco editor action 承担，Tylina 不再实现第二套 formatter 或字符串映射；
- memory files/resources、project resolution 与 `tinymist.pinMain`。
- 按需启用的 `tinymist/compileStatus` 与真实 compiled-document `wordsCount`；
  renderer 可以另行展示 canonical source 行数或 UI session 时长，但不能把 source token 扫描伪装成 Tinymist 文档词数。

真实 filesystem workspace 的 resource 由 Tinymist 在已授权 root 内按需读取，
不能把目录中的 binary resource index 逐项发送为 LSP memory `fsChange`。
刚插入且尚未落盘的 `contentsBase64` overlay 仍须同步；
Draft 等 memory workspace 也同步其真实内存 resource。

Tylina 不为这些能力写正则替代物。服务未声明某个 capability 时，前端不伪造支持，例如当前不能用 full semantic tokens 冒充 range semantic tokens。

## 导出链路

PDF、image 与文本转换复用 Tinymist LSP 的 `tinymist.export*` commands，
不在 renderer 或 Rust sidecar 重写对应引擎：

```text
canonical workspace
  -> resolve Draft to real storage paths when needed
  -> sync materialized memory overlays; external workspaces read untouched dependencies from their selected root
  -> tinymist.pinMain
  -> tinymist.export* with write:false, open:false
  -> validate single/paged response
  -> preview: render pages/text in memory with latest-generation guard
  -> export: native main writes files; browser host downloads a file or creates a ZIP in a Worker
```

Tinymist 当前分页响应使用 Rust 字段 `total_pages`，边界层规范化成 `totalPages` 后再进入产品模型。导出响应中的建议 path 不直接信任；
最终路径来自 Tylina 默认规则或原生 destination dialog。多页模板只解释 Tinymist 已有的 `{p}`、`{0p}`/`{n}` 与 `{t}`。

文件名与扩展名策略由共享 host 契约提供，按标准 URI/path helper 处理主文件与文件名。
浏览器在发布下载前校验整份结果，拒绝缺失 bytes、重复文件名和超限输出；
ZIP 压缩属于独立 Worker，销毁宿主会终止尚未完成的压缩。

Eval 不经过 `tinymist.export*`。它对当前成功编译 snapshot 执行有界 Typst code-mode 表达式，
使用该文档的 introspector 对齐 `typst eval --in`，并通过共享 document-intelligence provider
向 Web 和 Electron 返回 JSON value 与 warnings。
Export adapter 只负责 JSON／YAML 序列化、preview、取消和交付；
不重新解析 Typst，不伪造 source binding，也不把旧 Query selector 实现冒充 Eval。

Typst Bundle 是另一个实验性 compile target，其结果是由 `document()` 与 `asset()` 声明的相对路径文件集。
当前 Tinymist memory export 拒绝该多文件结果，Typst Web 也不提供 Bundle target；
在 provider 能够以共享限额编译该 target、验证每个相对路径并返回完整文件集之前，
renderer 和 host 不得用 workspace ZIP 或单文件导出冒充 Bundle。

PPTX 是独立的 presentation adapter，仍从同一个 canonical workspace snapshot 出发：

```text
Visual:   Tinymist PNG pages + provider-backed notes
          -> presentation Worker -> image-per-slide PPTX
Editable: real compiled Typst frame -> Rust safe-text/rectangle/external-or-page-link extraction
          -> ordered text/math/image/rectangle/link objects + exact fallback SVG segments
          -> typ2pptx portable core in presentation Worker
          -> ordered native DrawingML and SVG/PNG residual layers -> OOXML PPTX
```

Web 与 Electron 的快捷 PPTX 可用性只由 Editor
从最近一次成功编译的 `RenderedPageMetadata` 发布给宿主。
仅当存在页面、每页 `width > height`、当前 main 可导出且 presentation compiler 可用时显示；
Web Toolbar 和原生文件菜单不读取 source、SVG 或 DOM 尺寸。
快捷操作仍在触发时读取同步 canonical workspace，
并调用与 Export Tool 相同的 Editable adapter；缓存页面尺寸只控制入口，不作为导出内容。

Editable adapter 不从 SVG 文本、DOM、source 函数名或视觉顺序恢复文档结构。
Rust 只移出可以从真实 frame 证明为水平、正比例、未裁剪、无描边和实色的普通 text run；
simple inline math 还必须由真实 Typst AST/span 证明没有 fraction、root、
math call、align point 或 display layout，才能成为带 exact baseline 的 Cambria Math run。
同一真实 `EquationElem` Tag 内且均通过上述检查的 runs 可以共享一个禁止 reflow 的文本框，
由各 run 的 compiler baseline 保留上下标；不能通过字体、字符或相邻位置猜测公式归属。
当真实 paragraph line frame 仍存在时，simple inline math 优先属于周围段落，
而不是另建 equation 文本框。
复杂公式留在 frame，
并由 compiler-provided equation bounds 把 SVG glyph curves 组成单个 DrawingML group。
复杂度按每个已渲染 `EquationElem` Tag 判定；其中任一 run 缺少可证明的源码公式归属，
或包含 shape、image 与复杂数学语法时，整个 Tag 都保留为同一矢量对象，不能混入可编辑字符。
源码 equation range 只参与安全分类，不能充当对象实例 ID；同一公式内容渲染多次时，
每个 Tag instance 必须生成独立边界，不能合成跨区域的命中框。
group 内先写入同一 compiler bounds、使用 0.1% opacity 的视觉不可见 hit area，
再写 glyph curves；因此公式曲线之间的空白也能选中整个公式。
hit area 不能脱离真实公式边界或成为顶层对象。
带 OpenType MATH table 的字体在 `EquationElem` 外仍是普通文本，保留 compiler-selected family。
没有 `ParElem` line owner 的相邻字体 fallback runs，只有共享同一嵌套 `Markup` 源码 owner
且属于同一渲染实例时，才可进入一个固定文本框；单 run、表格单元和重复渲染保持独立。
普通文本的合并还必须同时有真实 `ParElem` start/end Tag，
及 final frame 中至少一个仍保留的同层 soft line frame。
Rust 从 line frame 读取完整可用横向范围和 alignment；
Tag 边界负责证明段落中被 final frame 扁平化的自动断词行仍属于同一段落。
段落 location 在物理分页间保持同一 identity；
普通文本、样式 runs 与 simple inline math 在同一 left、center、right line 内
共享 compiler-owned text box，
尚不能安全合并的每个 line 仍是独立 PowerPoint object。
`ParElem.body` 中真实的 `h`、box、move 等显式布局会启用逐行 flow 校验，
只拒绝普通文本框无法表达其间隙的 line，而不使整个段落失去合并能力。
该校验不能证明 ownership；公式内部间距只由同一真实 `EquationElem` identity 放行。
Block raw 只有在真实 `RawElem` 与 `RawLine` Tag 给出 block ownership、line number 和 alignment 时，
才把语法高亮 runs 放进一个可复制的固定文本框；
空行由缺失的真实 line index 变成 soft break。
Inline raw 继续属于周围真实段落，不能另建 code block，
也不能从等宽字体或背景恢复 raw 结构。

同页段落只有在无 indent、显式 linebreak、`h`、box 或其它显式 inline layout，
全部 paint layer 都是同样式 text，且已保留 line frame 的 measure、顺序和 alignment 一致时，
才合成一个 compiler-owned native reflow text box。
连续 physical baseline 只用于携带已编译的 exact line spacing，不用于猜测段落 ownership。
段落的 native justify 直接来自真实 `ParElem.justify`；
不能因为 final frame 只保留末行的 soft line frame，就把整段错误降为 left。
Editable 模式允许 PowerPoint 对这个文本框重新断行，并直接使用 native justify；
它优先保证段落级选择、改写和重新排版，不能宣称与 Typst 像素等价。
Visual 模式继续承担严格视觉保真。
显式 linebreak 禁止 native reflow，但不要求每个物理行成为独立对象。
同一 `paragraphId` 的连续 line 只有在 line index 严格递增、横向范围相同、alignment 兼容，
且 compiler baseline 给出一致正行距时，才合进一个禁止 wrap 的固定文本框；
后续行使用 native soft break，raw line index 的间隔保留作者空行，
exact line spacing 仍由相邻真实行的 baseline 与 index 间隔共同提供。
固定文本框可保留多种字体、样式与 simple inline math baseline，
从而让一段正文在 PowerPoint 中保持连续选择和复制。
这个合并不能用 baseline 证明 ownership，也不能跨越 paint layer。
跨页、indent、bidi control、复杂 inline content、显式 inline layout 与任一不兼容的 line
保留独立 compiler line 或 isolated object；不能为了减少对象数抹掉作者的分行。
RTL run 从 compiler language direction 与首个 strong bidi character 得到 base direction，
写入独立 PowerPoint 文本对象；当前不进入只证明了 LTR 顺序的 paragraph/raw/equation merge。
portable core 不得按 SVG、baseline、间距或 table 几何恢复段落，
也不得通过逐词 fragment 或空白尾行伪造 justified layout。
独立、未裁剪和未变换的 PNG/JPEG/GIF 保留原始 bytes；其它安全独立图片由 Rust frame renderer
生成有像素预算的 PNG。Source-backed、轴对齐、未裁剪、无描边、完全不透明的实色矩形
直接成为 PowerPoint rectangle。

其余 frame 按可编辑对象边界分成 exact SVG segment，每个 segment 和提取对象都带有
compiler-owned 的连续 paint order。
这使编辑文本、图片、矩形与复杂背景可以保留原始遮挡关系。
`Page.fill_or_white()` 是独立的 compiler-owned page paint，不进入上述 paint layer：
完全不透明的实色写成 OOXML slide background；其它 page paint 由同一 Web-compatible rasterizer
写成 background picture。两者都不能成为 `spTree` 中可选中、可拖动的整页 shape。
`integrations/typ2pptx` 的 portable core 消费 compiler-owned text box metadata，
对 compiler-positioned text 使用固定 box、零 margin、禁止 autofit，
并按真实 baseline 补偿 PowerPoint 的 text-body 顶部度量；
native paragraph 额外启用 wrap、alignment 和经过一致性验证的 exact line spacing；
fixed-line paragraph 禁止 wrap，并使用 native soft break 与经过一致性验证的 exact line spacing；
archive pass 把 PptxGenJS 按 run 重复生成的 paragraph properties 归一成每个 paragraph 一个 `a:pPr`；
并只把 SVG geometry、paint 与 paint order 转成 DrawingML；
它不恢复 paragraph、table、math 或 source semantic。
每个 editable run 的 compiler-selected font family、bold 与 italic 写入 DrawingML，
并为 East Asian text 显式写入同一 family；PPTX 当前不嵌入字体 bytes。
宿主不能在导出末端替换 font family，因为这会绕过 Typst 的字体度量和已编译 line geometry；
字体替换必须由未来的 compiler-backed 重新布局与明确的嵌入许可共同完成。
无法证明等价的 clip、filter、marker、paint 或 element
按原 SVG 绘制顺序保留为具名 residual layer。Web Worker 用 Rust/WASM `resvg` 从每个 residual SVG
生成旧版 Office 的透明 PNG；Node/DSH 使用 Rust-backed canvas。
当前 SVG filter（包括 drop shadow）与 line marker 全部保留 residual SVG/PNG；
原生 effect/arrow 的 clipping、geometry 与 paint 等语义不能保证等价，不能近似冒充 glow 或 arrow。
依赖 backdrop 的 blend 必须保留整个 SVG；若 compiler 已将 backdrop 分离为较早 paint layer 或 page background，
Editable 导出明确报出限制并引导使用 Visual 导出，不能悄悄改变 compositing。
Frame 中的 URL link 转成受控外链 overlay；Position 或可由 introspector 解析的 Location
转成以物理页为目标的 PowerPoint slide link。
包含链接的 line 被提取或其它 text 保留为 residual vector 时，
仍只沿真实 Frame transform 遍历未裁剪的 `FrameItem::Link` 并保留同一 overlay；
不能从 SVG 或可见文字恢复链接。
导出页范围不含目标页时，导出前告警并省略该 link。
Writer 先建立 PNG picture，再通过 XML namespace API 添加 Office SVG blip；
SVG→PNG 不能依赖 Worker 中不可靠的 `createImageBitmap(SVG)`。
元素、页数、paint layer、背景、raster pixel 与最终 ZIP 都有独立预算。
由 raw line index 间隔生成的空 soft-break run 与可见 run 共用全局 text-run 预算，
不能用稀疏 line index 绕过 element budget 扩大内存。
生成的单文件 bytes 直接转移给 browser/native host，
不经 Base64 IPC，也不进入 canonical source 或 history。
preview settings 变化会取消专属 Tinymist request 与 presentation Worker；
共享且仍被其它 caller 使用的 compile promise 不能被单一 consumer 误取消。

文本导出结果保留 provider 返回的 exact UTF-8 source。HTML preview 只进入无脚本、无同源权限并限制资源来源的 sandbox iframe；
Markdown preview 由固定版本 CommonMark parser 生成同样受限的 HTML document。TeX 没有受控 engine 时不生成伪 preview。
结构化 Query 与 Eval 均使用转义后的 `<pre>` preview；Eval warning 在 preview 外单独呈现，
不混入 JSON／YAML 下载数据。
以上 view 都不修改导出 source，也不获得文件系统或 Electron bridge。

WASM 的 `web,export` 构建在独立 Worker 中复用相同导出计算，
不创建原生线程、不展开磁盘输出路径；内存结果的可选 path 在产品边界规范为 null。
`write:true` 明确拒绝，失败不修改已发布的 source 与 resources。
Web Presenter 先在启动手势内保留窗口，再等待不可变 workspace 的 SVG pages 与真实 PDFPC query。
备注查询采用 `one: false`，返回完整的匹配元素数组；只有空数组表示缺失，不解析错误消息来推断缺失。
一个匹配元素必须包含合法 PDFPC `value.pages`；重复记录、无效页码或非文本备注不能被静默丢弃。
查询失败终止准备并保留真实错误；标准取消结束准备且不显示错误，也不发布迟到 deck。
观众入口以同源窗口、随机 nonce 与转移的 MessagePort 完成握手；
后续只暴露 deck、翻页、全屏与关闭 API，不能访问编辑器的 workspace 或 LSP。
任一窗口关闭、启动取消、连接超时与 embedding 销毁都释放本次会话及其监听器。
Presenter 准备拥有 SVG 编译和 PDFPC 查询的取消信号，切换 workspace 或 main 同样取消它们。
信号传至初始化、资源同步、main 绑定和查询请求；已接纳的源码通知保留原同步顺序，
取消后不继续发送余下同步和导出查询。其它调用仍需要的共享初始化不被单个 Presenter 取消。
Electron 放映的全屏状态来自原生窗口事件，不能在调用 `setFullScreen` 时提前报告成功。
启动等待进入全屏；连续切换按窗口独立排队，翻页不进入该队列。
每次原生切换最多等待十秒；结果不明时拒绝后续全屏请求，关闭会话释放等待和监听器。
迟到回执只属于原 session，不能返回替换窗口的状态。

## 编译与输入调度

输入状态必须先同步更新，再异步编译。正确流程是:

```text
input intent
  -> update canonical or transient source immediately
  -> enqueue latest workspace revision
  -> at most one compile runs
  -> replace pending request with newest revision
  -> apply result only if request identity still matches
```

这不是时间延迟式 debounce。中间 compile request 可以合并，中间用户编辑不能合并丢失。

Document navigation、selection、deletion 与依赖它们的 Enter/结构动作使用同一个 intent FIFO。
每个 active command 获得 one-shot settle callback；重复 settle 必须无效。
command 同步抛错时队列仍继续，下一项通过异步 scheduler 交棒，不能在当前 command stack 中重入。
平台事件内先捕获普通字符、clipboard payload 与完整 IME session；
前序 target 失败只取消依赖其结果的结构 intent，不能连带丢弃已捕获的普通输入。
前序 intent 建立 Lens 时，后续文字、删除、导航与本地历史按同一个 FIFO 转交对应 session。
Selection activation 等待真实 geometry 或 Monaco 挂载期间保持原生输入接收，
已接受事件由 session handoff 持有；新按键不能越过仍在 Document FIFO 中的较早文字。
Monaco 接管后用其原生编辑与快捷键处理这些事件，不用 prop `setValue` 重建草稿或历史。
初始选区只在该 session 的 model 首次接管时设置，队列状态变化不能重新选中全部草稿。
桥接输入框中已有 IME session 时，确认或取消前不能把原生焦点移到新 Monaco。
Lens 和 Preamble 内部的组合输入只由其 Monaco 处理，不能冒泡成第二次 Document 组合或确认。
Provider 将 leading selection 分流到 Preamble 时保持同一输入交接；
取消、关闭和 session 替换使旧队列失效，迟到事件不能进入另一个草稿。
Trigger Lens 等待 exact anchor 时持有独立的 transient value、selection 和 undo/redo，
并继续接收 navigation、Unicode deletion、Enter 与 native clipboard event。
显式 rich/Markdown paste 使用 trigger-session action queue；
只有对应 Lens、Source surface 或 Document fallback 挂载后才捕获真实 target，取消和 stale transition 清空队列。
Monaco 挂载后通过公开 edit API 把该输入建立为 Lens-local history，不能把它变成无历史 baseline。
Escape 才取消尚未执行的队列 intent。

Compile request identity 只使用 workspace identity、canonical revision、transient session、
递增 draft revision 与 provider-confirmed projection identity。
不能把整份 draft source 或 workspace files 序列化进调度 key。
诊断和测试快照必须同时暴露 active compile input variant。
Canonical input 的 preview revision 与 canonical revision 相同；
Lens、composition、inline markup source、anchor 等 compile-only workspace 使用 canonical revision 加一。
Stale preview 检查必须同时匹配 variant、revision 与新的 render generation，
不能把 compile-only revision 误报成超前 canonical artifact。

Document 删除、非折叠 text replacement、provider 规划后的 Document paste、
progressive input finalization，以及会改写现有结构的异步 Document command 使用提交前 compile gate。
后者包括 format/block/link、paragraph/list continuation、open-ended expression exit、
Document reuse、function argument removal 与 Node mutation。
renderer 把 exact candidate 投影到 transient workspace，
sidecar 只返回 valid/error，不生成 SVG；
valid 后再把同一 range/replacement 作为一次 history edit 提交给 repository。
折叠 text caret 的普通输入仍先写 canonical source，不能套用这条 gate。
replacement session 必须绑定 workspace、file、source revision、exact range 与递增 request id；
后续输入更新候选时，旧校验结果只能丢弃，不能覆盖新候选或跟随新 caret。
Smart paste 的 plain/Markdown/Typst/HTML/TeX source 候选分别经过 provider planning 与 workspace validation。
单个备选失败时只移除该候选，再从已验证候选中解析格式偏好；
只有全部候选失败时才拒绝整次 paste。

Document IME preedit 暂停 inline markup source projection 时，
composition patch 保留原 projection identity。
取消恢复原 projection；commit 用 exact repository edit 在同一 state transition 中重基 projection，
不能先发布 canonical compile input、再靠异步 target query 恢复 projection。

`prepareSourceEdit` 与 `prepareSourceCommand` 属于 input planning lane，
使用独立的长期 sidecar transport，不能排在 compile/provider query 后面。
它们仍调用真实 Typst syntax provider，不能用 renderer 字符串判断替代。
普通段落 Enter 的同步 source 是 Typst 原生 `~`；provider 在同一 history group 中把 exact pending range
收口为 paragraph/list/enum/term source。它不是 placeholder，不能用 DOM-only caret 或 history 外投影替代。

输入中的换行必须先按当前 canonical Monaco model 的 EOL 归一化，
再计算 edit、resulting selection 与 source range。
不能按操作系统分支猜测 LF/CRLF，也不能让 Monaco 隐式归一化后留下旧 offset。

必须覆盖普通输入、连续 Backspace/Delete、paste、IME preedit/commit、Source 编辑和 lens draft。
慢编译时 input bridge 与当前 editing surface 不能被卸载。

开发模式默认直接启动已构建的 release sidecar，
以免 Cargo 进程常驻或 Rust debug 性能掩盖真实交互；
`predev` 的 Cargo 构建限制为两个并行 job，避免 sidecar 重编译占满开发机 CPU；
需要调试 Rust 时使用显式 debug 命令。性能报告必须注明 profile。

仓库根目录的 `benchmarks/` 是性能测量边界：
sidecar suite 测真实长期编译与 provider query；
renderer suite 用真实 sidecar 隔离增量 SVG DOM phases，并用合成大目录测 workspace/LSP/sidebar model；
Electron suite 用真实窗口验收输入、paste、Chromium IME composition、反馈和 viewport。
Source、Preamble、Lens 与 Import Content paste 必须校验 canonical revision、active session 与 exact
selected range。
Document 普通异步 paste 必须跟踪原始逻辑 source boundary，
在等待期间有同步 Document edit 时用最新 canonical snapshot 重新规划；
它不能跟随后来 caret，无法安全跟踪的重叠 edit 或 owner 变化必须拒绝。
IME preedit 不得推进 canonical revision，commit 必须只推进一次。
Document 反馈 effect 发起 mapping 前核对同步 owner 的当前范围、编译输入和 render generation；
过期 React 快照既不发起查询，也不清除新的物理位置偏好。
跳过后，下一次发布界面仍需重新核对，即使连续输入已经回到原来的逻辑范围。
Slides 必须连续跨页发送方向键并验证 range 变化与输入焦点；
Symbol Palette 必须测真实资源加载、连续 canonical insertion 与 matching preview。
Source Lens 专用 suite 必须覆盖 measured layout、Monaco focus、draft preview、cancel、commit、focus return 和 Undo；
open 不得编译，draft/cancel/commit/Undo 各自只能 enqueue 一次匹配的 compile request。
renderer suite 还必须用未缓存的新 CJK 字形覆盖增量 definition 更新；
系统候选窗、取消和确认后平台行为仍由 macOS/Windows/Linux 的真实 IME 矩阵验收。
Agent 会话 UI 与 xterm runtime 不属于默认 Document 启动路径。
关闭状态只挂载接收菜单命令和保存布局所需的轻量外壳；
第一次显式打开时才加载重型 runtime，并保留已经建立的 Agent/terminal session 直到窗口生命周期结束。
默认 fixture 必须随仓库提交，
并以 source hash、suite variant、profile、机器环境和 p50/p95 共同标识结果。
`.benchmarks/` 只保存本机诊断与 trace；
`benchmarks/results/` 的平台基线只能通过显式 update 命令更新。
Trace 与普通 timing 不互相比较，性能报告不是固定阈值 CI gate；
任何优化仍须保留状态回归与真实窗口正确性验收。

## 增量渲染

Document 默认使用 typst.ts/Tinymist 风格的 vector artifact 与增量 SVG DOM:

- long-lived render session；
- `new` / `diff-v1` frame；
- merge 后只 patch 变化 DOM；
- `.typst-page` metadata、page transform、clip 和 page gap；
- source revision、render generation 和 stale-result guard；
- 页面始终保持清晰 SVG。

`diff-v1` 是相对 sidecar 上一个 `pack_delta` 的有序链，不是可以 latest-only 丢弃的独立结果。Latest-only 只合并尚未开始的 workspace compile request；
sidecar 一旦产出 frame，renderer 必须先把它按顺序 merge 并确认，才能启动下一次增量 render。
落后于当前输入、但仍属于同一 root/main/disk session 的成功 frame 可以成为最近成功 artifact，且 snapshot 必须保留该 request 自己的 source revision；
切换 session 时只能丢弃旧 frame，并由新 session 的 `new` frame 重置。
SVG frame 按 XML/SVG 文档解析，不能借 HTML fragment parser 改写 namespace、自闭合节点或 page group。
typst.ts 完整 SVG 中的 `style` / `script` raw text 在 XML 解析前只做实体转义，
解析后仍须得到相同文本节点，不能因其中含 `&` 或 `<` 把成功 frame 判为损坏。
普通内容变化可复用 `patchRoot`；
页数或整份页面尺寸变化时仍先推进同一个 typst.ts 增量 session，
再从该 session 导出完整 SVG 原子替换，不能让分页重排继续依赖旧 DOM 页复用链。
增量 patch 后若原本非空的复用页丢失可渲染内容，
renderer 必须立即从同一 session 导出完整 SVG 原子替换；
不能保留损坏 DOM，也不能要求用户切换模式来恢复。
增量 frame 中携带的 definition group 必须在 patch 移动节点前保存，
并在 patch 后按 definition id 同步到稳定 root；
已有 definition 节点必须保留 identity，不能因普通内容更新整组替换。
输入热路径不能扫描完整 rendered SVG 的本地引用，
也不能为每个新字形导出完整 session SVG；
完整引用审计只用于诊断和状态回归。
首个 `new` frame 也必须核对 session 中的页数和逐页尺寸；
渲染失败后释放失效 session，但保留最近成功 DOM。

Canvas、PNG 或其它 raster 可以用于缩略图、离屏缓存或专门 viewer，但不能成为默认 Document 视觉层。

渲染 root 在 loading、模式切换和 frame 更新间必须稳定。
不能把新 frame patch 到已经脱离 DOM 的旧 root；
异步创建完成时若原 root 已卸载，必须立即释放新 renderer 与 session。
被 root 重挂载打断的 frame 必须明确确认，并请求 fresh full frame，不能让 compile queue 永久等待。
Full frame 的 DOM 渲染失败只允许有上限的 fresh-session 重试；重试耗尽后显示 preview error，不能无限 loading。
不能因为只渲染 viewport 而让视窗外页面永久空白。

Slides Mode 复用同一个 long-lived incremental SVG root、真实 page metadata 与 Document overlay 管线：
renderer 按当前物理页的 offset/size 裁切并缩放共享 SVG，只挂载当前页的 interaction overlay，
而不是编译第二份 preview、生成页面图片或从可见 DOM 猜页。
切页是 renderer-local view state；canonical source、history、workspace active file、
mapping identity 与 input state 都不改变。
来自 Document/Source feedback 的新 page index 可以切换当前页，
控制条单独切页则不伪造 caret 或 selection。
结构重排使用 candidate inspection 中的 logical identity 与组内 physical ordinal 产生一次 page-focus
request；它优先于 moved Heading 在 outline 页上的歧义 feedback。
外部编辑 transition 每次发布新的 mapped focus identity 时也产生 page-focus request，
因此 Slides Mode 会随跨页 AI 改动逐项切换。
同一 source range 映射到多个 physical pages 时，page-focus request 使用最大 page index；
这样 outline 或目录中的较早派生 occurrence 不会覆盖当前新增内容，完整 boxes 仍用于高亮。
主舞台 wheel navigation 只更新同一个 renderer-local page controller；
一次手势提交 action 后锁定并吞掉衰减的 momentum tail；
quiet period 或衰减后的新输入脉冲开始下一手势，不能把固定 cooldown 当成 gesture boundary；
它不能写 source 或伪造 feedback。
Document 与 Slides 的 zoom 由 renderer viewport controller 持有，并使用 Tinymist 同类的
10%–1000% 离散倍率、wheel delta 累计阈值和 pointer anchor 恢复。
普通 Document 调整完整 preview stack 的布局宽度；
Slides 根据主舞台 content box 与当前页真实 aspect ratio 先计算 fit size，再乘 zoom ratio。
缩放后的 Slides stage 是独立 scroll viewport；overlay 与 SVG 仍共享同一个 stack，
selection drag auto-scroll 也必须滚动该 viewport。Ctrl/Cmd+wheel 在翻页状态机之前消费。
renderer-local bridge 只向共享 Document chrome 报告当前倍率并注册 Reset；
浮动控件与宿主 toolbar 使用同一状态。鼠标重置保留原输入焦点；
键盘激活后焦点转到下一个可见控件，不能随 Reset 的消失落到 body。
它不把 zoom 写进 App、editor state、source 或 Slides 底部控制条。
filmstrip 是现有 Outline 工具面的 physical-page 变体，
不是 workspace/files 的第三种 primary sidebar view；
Slides 默认使用它，Document 也可由用户显式切换；
进入和退出只切换并恢复 renderer sidebar tool state。
Outline 大纲/缩略图显示偏好按 Document/Slides 两个 mode 独立保存 nullable 值；
`null` 解析模式默认值，显式值只能来自用户切换，不能由进入/退出 Slides 覆盖。
thumbnail renderer 直接从同一成功 render session 按 physical page 光栅化 PNG；
不能复制完整 SVG、裁切 long image 或为 filmstrip 启动第二次编译。
每页请求携带真实 page index、source revision 与离散 PPI 档；
active/near-viewport demand、24 页 LRU、document/revision identity guard 共同限制 CPU 与内存。
普通内容 revision 延迟合并；结构 action 后的新 page metadata 立即改变卡片顺序和宽高比，
对应 PNG 在同一成功 artifact 到达后优先补齐。
失败或 pending edit 不能清空上一份成功缩略图；
切换文档或离开缩略图视图释放缓存与对象 URL。
对象 URL 的拥有者必须在 effect cleanup 后清空自身有效引用，
React strict-effect 重启不能复用已撤销 URL。
deck inspection 以 canonical document identity/revision 为 key；preview-only compile revision 不能使它失效。

Slides provider 暴露 logical slide、subslide/overlay 与 physical PDF page 三层模型。
Touying `touying-new-slide` metadata 建立 logical slide 边界；
Polylux 优先使用 PDFPC logical-slide metadata。
PDFPC `Overlay` 或 Touying subslide metadata 建立动画 identity；marker 之后的自然溢出 physical pages
继承当前 overlay，绝不能用 logical group 内的物理页偏移生成 `overlayIndex`。
renderer 可以在同一 overlay 的 physical pages 内计算 display-only overflow ordinal，
但这个序号不能回流 provider identity 或结构 edit。
PDFPC 缺失或不完整时 provider 按剩余 compiled markers 降级；完全无 deck metadata 时保留
generic physical-page navigation，不得抛错或伪造结构动作。
provider 从真实 Heading 元素取得标题和 outline role；
Touying 一级 Heading 是 section，其他 logical page 是 slide。
renderer 不能从源码标记或标题字符串恢复这个 role。
Touying adapter 通过 Typst AST 建立 native source slot：Heading family、compiled continuation boundary
与 compiled call wrapper 分别拥有自己的 owner；`#pagebreak()` 和 `---` 只消费已编译边界证据。
当 show rule 使尾部 continuation 的 source span 同时覆盖旧页时，adapter 在同一 compiled logical group
与 heading family 内按最后一次 compiled occurrence 收口 owner，不能要求 source range 只映射到新页。
provider 把 rendered source coverage 收敛到 workspace source owner。
当核心 rendered range 位于函数调用内部时，
只能沿 Typst AST 扩展到 compiled coverage 仍完全属于该 logical slide
的最外层调用；不能把插入点留在 content argument 内，也不能越过映射到其它页的外层容器。
page inspection 与 thumbnail 导航可以复用当前成功 snapshot；
结构 edit 必须返回 source plan，
并由 renderer 在应用前对 candidate workspace 做一次真实 compile validation。
validation 不是新的 preview source，也不能越过 revision/source identity guard。
candidate inspection 的 physical page 数随结构 plan 传给 focus anchor；
provider 已确认的 page-focus request 可跨 canonical frame 与其后一个安全 anchor frame 保持所有权，
不能因 caret guard 或 outline feedback 改选其它页。
slide reorder 对受影响的连续 owner 区间生成一次替换，移动完整 owner 并逐字保留区间间隙；
provider 不证明每个受影响 owner 时拒绝计划。renderer 用同步 busy gate 串行化结构动作，
避免同一 source revision 上的异步计划互相覆盖。
inspection 中的 duplicate/delete/move capability 必须调用同一 planner 探测；
某项 planner 拒绝只返回 `false`，不能使 inspection 失败。
duplicate 复制完整 logical-slide owner；
真实 fixture 必须分别断言 `subslideCount`、每张 physical page 的 `overlayIndex`、
notes 与源码 owner 保持，不能只断言物理页数。
provider 还返回 logical owner 的 `entryCaret`；Slides renderer 激活缩略图时只消费该 range。
renderer 延迟提交该 range，直到 provider 返回可留在 Document 的 target；
incremental frame 必须携带 provider 编译所得的 physical page 数；
placeholder anchor frame 若改变上一成功 artifact 的页数，必须在写入 DOM 前清除 anchor 与本次 caret，
再恢复 canonical render，不能让 filmstrip 因导航临时增页。
普通方向导航同时保存上一处稳定 caret 与被拒绝的 range；页数保护恢复 caret 后，
下一次同方向动作跳过该 range 并重新进入 provider/source target resolution，保证继续前进。
filmstrip 导航显式禁用旧 caret fallback，并以 request generation 拒绝迟到 target 和 geometry；
因此用户点击的新页不被旧请求覆盖，unsafe entry caret 也不会把视图拉回旧页。
Document filmstrip 激活使用独立 page-reveal request，Preview 只把对应 `.typstPage` 垂直居中，
不能借 source navigation 间接滚页，也不能改变 source selection 或触发 invisible/coarse surface policy。
空 content body 的 placeholder anchor 仍属于 preview compiler，绝不进入 source plan 或 history。
新增动画步骤由 provider adapter 生成页体内 source plan。
目标只能来自 level-2 Heading owner 或具有唯一直接 content body 的顶层调用 AST；
callback closure、section、零参数 title slide、多 content body 与歧义 owner 不提供计划。
renderer 在普通 compile validation 后再次 inspection 候选，要求 logical slide 数不变、
目标 `subslideCount` 恰好加一、其它 logical slide 语义不变，才允许进入 canonical history。

speaker notes 的 plain metadata 与 editable source range 是两种证据。前者可以显示；
后者只有在当前 logical slide 的 AST owner 唯一时才可直接修改。
一个 logical group 只有一个 metadata note 与 editable owner 时，inspection 为组内全部 physical pages
复用同一显示文本和 source range；保存仍生成单 owner edit。
provider 无法证明唯一性时返回只读 note，不得按内容或函数名匹配。

custom constructor discovery 的 LSP 阶段使用同目录、非 workspace 成员的 ephemeral document；
同一 language-service session 串行执行 probe，并在 `finally` 关闭临时 URI，
普通 source sync 不得提前关闭在途 probe。
`discoverSlideConstructors` 使用单并发、短生命周期的独立 sidecar client；
完成、失败、超时或 service dispose 都必须结束该进程，
不能让私有 compile session、进程级 memo 或 allocator 高水位进入长期交互 sidecar。
新的 discovery request 取代尚未完成的旧 request，不能排成长队或同时保留多个私有编译进程。
普通 provider、compile 和 incremental frame 请求继续复用长期主 client；
input planning 继续使用独立长期 transport。
completion 只提供候选。sidecar 在私有 compile session 中解析 snippet 与 Typst AST，
对参数调用 completion 由 AST 提取 callee 并派生 content-body probe，
只保留 callee 名称以 `slide` 结尾的候选作为产品发现范围；
这个后缀不是结构证据，不能跳过后续语义验证。
sidecar 以 diagnostic-guided batch/bisect compile 证明每个插入 source 唯一增加一个 logical slide，
并验证原有 logical role、title、subslide 与 notes 语义不变。
同一 callee 存在多个已编译形式时，content-body selection 必须在新增页产生真实 rendered mapping
才能优先；否则保留有效的 zero-argument form。
新增 logical slide 的 physical page 数和 subslide 数不受一页限制；自然溢出不能误杀合法候选。
私有 probe 不更新 long-lived preview session、canonical revision、history 或 last-successful document。
renderer 在 slide inspection 就绪后按 revision/insertion point single-flight 预取 discovery，
菜单只消费固定 adapter 入口、在途结果或当前 revision cache。
初始预取以最后一个 logical slide 为 insertion point；右键菜单按所选 logical slide 单独请求。
同一 document/revision/insertion point 必须共享 pending request 与 cache；
请求超时或 revision 变化后，迟到结果不能重新发布到菜单。

下一阶段性能工作应对照 Tinymist preview 与 typst.ts 实现 page cache、worker queue、
generation guard、idle prefetch 和 cleanup。
是否采用 viewport partial rendering 必须由多页滚动测试证明，不先写兼容 fallback。

## Source Mapping 与 Document Target

Rendered hit 至少绑定:

- page index 与 page-space coordinate；
- page metadata；
- source revision；
- render generation。

Provider 返回 file path、source range、target kind 和 rendered geometry。
Target kind 至少区分 text、visible structure、invisible source、provider coarse 与 no exact target。
Pointer target 由一次 sidecar query 在同一 compiled snapshot 内原子返回 `hitRange + target`。
`hitRange` 只承载 rendered occurrence affinity，`target` 才驱动 Document 状态机。
Renderer 不能先调用 hit-to-range，再选 range 内 offset 发起第二次 target query。
Compile-only source projection 必须在 target boundary 统一反投影；
frame 与 compile input 不一致时拒绝查询。
Target move request 的语义有效性由 request key、source revision 与 selection 决定。
同一 compile input 在请求期间完成新 render generation，不能单独使结果失效。

禁止从以下内容反向生成 source range:

- SVG `textContent` 或 DOM order；
- visible text 与 source 字符串匹配；
- function/parameter 名称；
- frontend bracket、line prefix 或 regex scan；
- debug span 或 semantic text layer 的未验证含义。

外部 package、系统文件和 workspace root 之外的 source 可以用于诊断或只读导航，但不能进入可编辑 Document target。
单文件入口只 materialize 选中的 `.typ`，编译器从该文件的父目录按需读取相对 import 与资源；
它与 Draft 使用 `entry` Document 交互范围，
只允许 main/entry file 产生 caret、selection、Lens 或跨文件切换。
它们可以显式投影已知条目到 Files，
但不能因此扩大 Document 交互范围或扫描单文件的父目录。
显式文件夹 workspace 使用 `workspace` 交互范围，允许 root 内受管理文件参与跨文件导航与编辑。只有用户选择的真实 File/Workspace 可以启用 workspace-root 磁盘读取；
Draft 和测试用 memory workspace 缺少内存文件时必须报错，不能回退到磁盘。

显式文件夹 workspace 还可持有 app-data-only 的 Document file navigation policy：一个可空 Focus path 与逐文件 visible/invisible override。
Renderer 在 workspace editable-range 检查之后统一应用该 gate。Provider/sidecar 不接收或解释 Main、Ignore、Focus 等产品角色；
普通单击的 nearest query 只接收 renderer 已投影出的 allowed managed file paths。Sidecar 先保留 allowed path 中的 exact hit；
exact 属于其它文件或不存在时，再在真实 frame geometry 遍历中只比较 allowed candidates。该规则也覆盖带 source span 的整页模板背景，不需要按函数名、尺寸或结构类型识别“背景”。
拖选、双击、hover/context 与键盘 semantic query 不传 allowed paths，仍返回原始 exact file/range，由 renderer gate 接受或拒绝，不能改投其它文件。
Main path 与 Focus path 是独立维度。默认 `template.typ` / `lib.typ` Ignore 只比较文件 basename，是用户明确要求的文件角色默认值，不参与 syntax/semantic 分类。

## Monaco 与 LSP 生命周期

- 每个 materialized Source document 有稳定 URI 与 Monaco model；
  model 由 workspace source repository 持有，Source view 只 attach/detach，不能在 mode switch/unmount 时 dispose 或用 prop
  `setValue` 重建。
- Workspace 切换、active file 切换和 main pin 是不同状态；
  Source 可见时单击文件只改变 active Source，Document-only 单击 `.typ` 不改变编辑器状态，单击其它文本才打开 Source，双击 `.typ` 才改变 main。
- LSP providers 按 session/languageId 常驻，不能在每次 `didChange` 间隙卸载 provider。
  请求等待对应 source snapshot 的首次同步或在途同步完成，随后再次检查 model 与版本；
  编辑、关闭或销毁会使等待中的旧请求失效，不能把加载期间的空 open-document 集合当作无候选结果。
  Transient Lens 只绑定/解绑当前 unique session 的 model/context，不能每次开关 Lens 重复注册整套 Monaco provider；
  跨 session cache scope 必须包含 session/version/range。
- Monaco position 使用 UTF-16，Typst/Tinymist byte offset 使用 UTF-8，所有边界必须覆盖中文、emoji 和跨行 range。
- `.typ` Source editor 使用 `typst` language id；
  workspace 内其它可安全解码的 UTF-8 文件使用稳定 Monaco model 和 `plaintext`，但不注册 Typst LSP provider。
  Lens 可以使用隔离 language id，但共享同一 grammar、theme 和真实 LSP mapper。
- Monaco model 是 canonical Typst source 的内存 text buffer/undo implementation，不是 Document AST。
  Document、Source、tool 与 Lens commit 对同一文件最终修改同一个 stable model；
  repository 同步把 content changes 发布为 workspace revision/LSP/persistence notification，不维护另一份可写 source。
- Document command 的 target file 来自当前 provider-backed source range，不默认写 main file；
  workspace 内 imported/include source 的 text、selection、clipboard、IME、Lens 与 undo 都沿该 file identity 执行。
  Canonical revision 变化统一使旧 anchor/composition/lens transient state 失效。
- Source 获焦时使用 Monaco 原生 caret/selection/IME、文本编辑与自然 undo grouping；
  Document mirror 是 decoration，不参与 Source 编辑状态。
  Source 光标及工具选区同步更新；对应 Document 视觉映射以非紧急 React transition 请求，
  连续输入可以合并其投影，不让视觉映射加入每次光标更新的紧急渲染链。
  Mirror 结果同时绑定 workspace、main、active Source、source/render revision 与 exact selection request；
  每次 render 同步检查身份，不能等 passive effect 清理后才使旧坐标失效，
  否则新主文件的首次 layout 会错误跟随旧光标滚动。
  Active IME composition 是唯一允许 model 暂时显示未发布 preedit 的 overlay，
  end/cancel 后必须重新满足 model/repository 一致性。
- 同一 root 的 workspace refresh 通过 repository baseline reconcile 更新；内容未变的 materialized model 保持对象身份与 history。
  外部真正变化或删除的 resource 才建立 history barrier，并级联失效与其 atomic element 耦合的 branches。
  只有 workspace root 切换才整体 dispose repository。
- 延迟挂载的 effect 与异步 inspection 通过当前 runtime 获取 repository，
  读取前检查捕获的 workspace、revision、selection 与 source 是否仍有效；
  不能跨 workspace 切换继续读取已释放的 repository 实例。
- Inlay stale cache只能复用同一 URI、range 和 source scope 的真实结果；真实空结果会清空缓存。

Tinymist 的扩展能力可作为 Tylina 后续工具层来源，包括 exported outline、syntax outline、labels、packages、symbols、fonts、document summary、
profiling、resource paste/drop 与多格式 export。它们要经过 Tylina 的 document-first UI 重新设计，不直接嵌入 VS Code views。

图片插入复用 Tinymist `interactCodeContext(modeAt)`，不在 renderer 猜语法环境。剪贴板 paste 与“插入 → 图像”的系统剪贴板/本地文件入口只在输入来源上不同：
Electron main 读取用户明确选择的 bytes，preload 传递受限结构，Renderer 捕获 exact canonical target 并提交同一 source/resource mutation。
Electron main 是 `assets/` 路径分配、collision-free 写入与失败清理的唯一 owner。
真实 workspace 写绝不能通过 folder refresh/baseline replace 冒充 source edit，否则会重置 Monaco history；
repository 必须在一个 revision snapshot 中同时发布新 resource 与 image reference。

系统剪贴板经过受限的 `EditorClipboardPayload` IPC/DOM boundary，
只暴露 plain text、HTML、Microsoft 365 的 `MathML`/`MathML Presentation`、
显式 Markdown/TeX MIME、Tylina Typst MIME 与代码编辑器 metadata；
Import Content 可额外保留这些获准 text MIME 的有序原始 representations，但不能枚举或传递任意 binary/system clipboard flavor。
Tylina 内部 Copy 同时写 versioned custom MIME 与标准 `text/html` transport fallback；
后者只在系统剪贴板丢弃 custom MIME 时恢复同一 exact Typst source，
正文仍是已转义的 plain projection。
Main 与 Renderer 只解析精确的 versioned metadata，不从任意 HTML、样式或显示文字猜 Typst source。
Office MathML 按其 clipboard contract 解码为 UTF-16LE；HTML 是 Word/PowerPoint 正文和 Excel 表格的唯一富文本来源；
HTML 缺失、degraded、unsupported 或不含可保留语义时自动回退 exact `text/plain`。
格式优先级先看明确 MIME，再看 VS Code/Monaco language metadata，最后才由 provider 使用真实 Typst AST、
CommonMark event stream 与 MiTeX parser tree 分类 plain/Markdown/Typst/HTML/TeX；不得从纯文本标记、函数名、CSS class、可见排版文本或正则猜内容语言。
代码编辑器 metadata 必须压过语法着色 HTML。
网页 clipboard 的 HAST 若证明全部有效内容都位于 `pre`/`code`，
该 HTML 只提供 source-code provenance，
不自动取得 rich-text 优先级；provider 以真实 Typst AST 识别原文，且 exact workspace candidate
通过编译验证时，Typst 候选优先于浏览器附带的通用 HTML 或 Markdown representation。
Typst candidate 验证失败时保留明确 MIME 对应的 fallback，不能凭代码块语言 class 放行。
Renderer 的 clipboard adapter 决定 smart/plain/rich/Markdown intent，再把 resulting text 交给当前 surface owner。

Rich HTML 先由 HTML/HAST parser 转成 MDAST/Markdown，Markdown 再由 sidecar 中固定版本的 cmarker 转成 Typst。
带 TeX annotation 的 Web MathML 直接生成 MDAST math；Microsoft 365 的 Presentation MathML 则先由专用 MathML parser 转成 TeX，再进入同一路径。
只有渲染 DOM 而没有 TeX/MathML/accessibility 等价项的公式必须报告 unsupported/degraded，不能伪造公式。
cmarker 的 math 节点经 Typst AST 转成 MiTeX `mi`/`mitex` 调用，provider 在 exact workspace/range 用真实 Typst 编译探测可用绑定，
并在整次 paste 开头至多导入一次缺失项。完整 `.tex` 文本或显式 TeX MIME 由 provider 中精确锁定版本的 Tylax AST converter 生成可切换的 Typst 候选；
Tylina 不自行维护正则或命令特判的 TeX 翻译器。
HTML image 节点由 Renderer 生成下载计划，Electron main 仅接受 `data:`/public `http(s):`，
使用 Chromium 网络栈与系统代理，限制重定向、MIME、单项/总大小并拒绝私网目标；失败图片按项跳过。
Web 和 Electron 共用 `preparePastedWorkspaceImage`，只生成有界字节与唯一 `assets/` 路径；
下载和准备阶段不修改磁盘、Browser store 或 canonical snapshot。
图片准备限制单张解码后 32 MiB，富文本单次最多 32 张、解码后合计 64 MiB；
Web 流式读取同时受剩余总预算约束，超过预算取消读取，总预算用尽后不再发起下载。
成功的 resource 与 source replacement 经同一 repository workspace edit 接受，并由统一保存流程持久化；
stale、取消或失败只丢弃准备结果，不通过异步清理去删除用户文件。

cmarker 产生的 strong、emphasis、raw、
list 与 enum function calls 必须在 sidecar provider adapter 中按真实 Typst AST 节点规范化为原生 markup source：
`*…*`、`_…_`、inline/fenced backticks、`-` 与显式编号。嵌套样式分别改写各自 AST wrapper；嵌套列表从内向外读取 content-block AST 并生成原生缩进；
raw delimiter 根据内容中的最长 backtick run 选择。任务列表不启用 cmarker 的外部 `list-helper` / `enum-helper` 协议，而保留原始 `[x]` / `[ ]` 文本。
cmarker escape 只有在移除后被真实 Typst parser 确认为 plain `Text` 时才能删去；会变成强调、标题、引用或其它语法的 escape 必须保留。
Markdown heading 默认不生成自动 label。
规范化结果在返回 paste candidate 前由与 Tinymist 锁定到同一 revision 的 typstyle-core 按 Tinymist 默认 2 空格、120 列、不开启 prose wrap 的配置格式化。
只有原生写法无法被 Typst parser 接受时才保留有效且自包含的函数式 source，不能用字符串或正则替换函数名、括号或推测缩进结构。

Document smart paste 由一次解析产生 plain/Markdown/Typst/HTML/TeX 候选，
先原子插入默认候选并选中完整范围；
若等待转换期间已有更新的同步 selection/input，
插入保留该更新状态并关闭格式切换资格，不能把 selection 拉回旧 paste；
临时格式选择器只在 exact file/revision/range/source 仍匹配时替换同一选区，任一 caret、selection、surface 或 source 变化立即关闭。
File → Import Content 复用同一候选模型，但每个获准的原始 clipboard text MIME 或导入文件是独立 Source tab；
Source tabs 只展示这次 clipboard 真实提供的获准 representations，不伪造空 MIME。
异步文件与剪贴板读取受独立 generation 约束；
新的输入、IME、tab 或格式选择使旧读取失效。
读取失败保留当前 raw source，并显示独立错误；
超限文件在读取前拒绝，文本必须是有效 UTF-8。
PDF、DOCX、PPTX 与 XLSX 以 bytes 进入共享 `document-formats` adapter；
Web/Electron 在独立 Worker 中解析，Node/DSH 可复用同一纯 TypeScript 入口。
OOXML 只通过标准 URL、namespace-aware XML 与 ZIP API 解析 package part 和 relationship，
并限制压缩输入、单 entry、总展开大小与条目数；
不能把压缩包路径或 XML 当作 Typst source 猜测。
PDF.js 先提取真实 text layer，并在 receipt 中逐页报告无文本和 `requiresOcr`。
只有用户显式选择语言并启动识别时，缺失页才按原页序进入共享 Tesseract.js provider；
已有 text layer 永远优先，不能为提高表面覆盖率重复 OCR 或覆盖真实文本。
Web/Electron 使用随应用构建的固定版本 worker、LSTM WASM core 与语言模型；
Node/DSH 复用同一 provider API 和 Node canvas rasterizer。
扫描页只在本机处理，不进入远端 OCR API。
一次任务只创建并串行复用一个 OCR worker，默认至多 20 页，硬上限 50 页，
同时限制 raster PPI、单页像素与总像素；外层 ingestion Worker 的终止负责立即取消 Web 任务。
OCR progress 只作为临时 UI 状态跨 Worker 返回，不能进入 canonical source 或 history。
receipt 记录 provider/version/model、语言、raster PPI、尝试／成功页数和平均置信度；
空结果、低置信度、单页失败和预算截断保留结构化 warning，未恢复页继续置 `requiresOcr`。
原 PDF bytes 只由当前 Import Content Source tab 的临时 owner 保留；
用户编辑 raw text、关闭 tab 或关闭工具后不得继续用旧 bytes 覆盖当前输入。
Office adapter 输出 conservative Markdown；
显式 package relationship 拥有的受支持图片成为 image resource。
图表根 part、内部 relationship 文件与可达依赖按原 package 路径进入一个标准 ZIP data resource；
Office Math XML 片段成为独立 data resource；
embedded object 强制以不可执行的 `.bin` resource 保留。
资源 collector 最多接受 31 项、32 MiB；图表 bundle 同样限制内部 part 数与展开字节数，
并复用同一 package part；
外部、缺失或不支持的关系目标一律拒绝。
保留原始 part 不代表完成 Typst 语义转换，结果仍以结构化 warning 区分 preserved 与 omitted。
每次结果携带格式、原始大小、页／slide／sheet 数、
提取字符数和资源数量／字节数，
供 UI、Agent 与后续导入审计复用；这些 metadata 不改变最终 canonical Typst。
统一 `document.import` 命令在单次调用内固定一个 workspace binary snapshot，
并只解析这次捕获的 bytes；Agent 不读取、计算或回传 source 版本。
命令把 conservative Markdown 与接受的资源通过一个不可拆分的 canonical file/resource transaction
写入新的 `.md` 与 workspace `assets/`；
已有 destination 必须拒绝；替换内容继续使用 Agent 宿主的普通文件工具。
内部 batch command 只承载受控 adapter 的 bounded bytes，不进入公共 Agent file tool 目录。
扫描 PDF 未恢复时默认返回无写入的 `ocr-required`；只有明确的本机语言策略或
`allowIncomplete` 才能发布。Web 在 ingestion Worker 中解析，Node 直接复用相同 adapter；
Node OCR 的主模块、worker、WASM core 与模型由发行资源提供物理绝对路径，
不从 Agent 参数、网络 CDN、应用源码目录或打包器推断运行时资源。
Web、DSH、Electron 与 standalone SDK 使用同一导入参数，不公开内部 CAS 版本。
ingestion 的 opaque resource reference 仅用于 host 分配无冲突路径；
它不能进入 source、History、clipboard 或用户文件。
当前 tab 持有 path-resolved Markdown 与尚未提交的资源，
随后仍经过 provider conversion、真实 workspace compile、
captured target 与 stale rejection，不能绕过原有候选模型直接写 source。
原始输入变化时同步使旧候选失效；
只有匹配当前候选、格式、目标与 workspace 的成功预览才能插入。
tab 自己持有 raw text、MIME 与 format intent，active tab identity 必须进入 conversion generation scope，
不能用另一个 representation 的 text 生成当前候选。
Import Content 的 Plain/Markdown/Typst/HTML/TeX/MathML 解释格式始终可选；
选中后由对应 parser 解释当前 tab 的 exact raw text；
无法转换或编译时显示当前错误并禁止 Insert，而不是预先隐藏或禁用格式选项。
工具打开时一次性捕获 active surface 的 exact insertion target：
Document 使用 provider-backed range，Source 使用 stable Monaco file/value/selection，
Preamble 使用当前 session-local full-file Monaco value/selection；
modal focus、tab 切换和异步 preview 都不能改投之后的 caret；
提交时 repository 必须用捕获的 revision/source 拒绝 stale target。
Preview 默认把候选投影到捕获时的 workspace snapshot；Preamble target 先用 local full-file draft
覆盖 target file。用户也可选择只把 target file 临时替换为候选的空白文档预览。
若 canonical plan 的 replacement 跨过必须保留的原文，
provider 必须在同一 plan 返回 exact `blankPreviewSource`；
renderer 只能使用该值，不能从 replacement 裁剪、匹配或猜测候选。
两者都调用真实 Typst compile、保留同一 workspace resources 且不写 canonical source；
空白预览不能改变最终 insertion target 或 transaction。
只有当前 generation 编译成功才允许插入；
preview 使用同一批内存资源，source replacement 与资源由
repository 在一个 workspace edit 中接受。取消、stale 或失败时清理尚未提交的资源；
raw Markdown 已删除引用的资源不能随 Insert 发布。
Source/Preamble/Lens 的普通 paste 只取 Typst MIME 或 `text/plain`。Document paste/cut 走
`DocumentSourceCommands`，Source 走 active stable Monaco model，Preamble/Lens 走 transient model。
Preamble 的 rich/Import Content 结果只能写 local text；图片保留 alt 或跳过，
不能下载或提交 resource。
任何异步转换都必须捕获 exact model snapshot 或 tracked logical boundary，
拒绝把结果改投新 caret。

Import Content 打开时若没有可捕获的 Document caret/selection 或有效的 Source/Preamble Monaco
selection，确定性回退为主文件当时的 EOF 折叠范围
`[source.length, source.length)`；提交只在该位置
插入候选，绝不能用候选替换整份文件。该回退仍捕获 exact source revision/source，
并遵循同样的 stale rejection。

Document Preamble Area 使用独立 provider query，在 exact canonical workspace revision 上返回主文件从
offset 0 到首个 visible/coarse target 的连续 syntax-backed leading range。
`DocumentTarget.kind === invisibleSource` 只回答单个 target，不能由前端反复 probe 后拼出 leading
range；只有完整 target range 已由 provider range 持有时，原 Lens source-edit entry 才能切换为
Preamble。带 initial replacement 的折叠 source edit 若精确位于 `prefix.end`，归 Document Lens
所有；只有严格位于非空 prefix 内部时才由 Preamble 接管。

Preamble 打开后创建 session-local full-file Monaco model；tracked leading range 限制可见和可编辑范围，
隐藏 suffix 只提供 Typst/LSP 上下文。Draft content、selection 与 local undo stack 不进入 repository、
canonical source revision 或 history。每个 draft revision 通过 `preamble-preview` compile-input owner 覆盖
workspace target file，并复用 Source LSP 的 full-file document context。

Controller 只把匹配 session/draft identity 的成功 preview 记为 `lastSuccessful`。正常 finish 在 current
pending 时等待；current success 使用当前 draft，current failure 使用 `lastSuccessful`，
然后至多提交一次
canonical WorkspaceEdit。Escape 丢弃整个 session。Preamble active 时应用 Undo/Redo、format、paste、
symbol、bibliography、Quiver 与其它纯文本工具都路由到 active transient Monaco，不能落入 repository。
图片或其它 resource action 在 Preamble 具备联合 draft transaction 前必须拒绝。

普通 pointer 或方向键请求进入 leading prefix 时，controller 保存原 Document selection、目标 range
与准确 opening action，并先显示不抢焦点的确认提示；selection、workspace 或 source revision 改变时
丢弃请求。方向键提示期间的新输入先取消请求，再走原 Document input pipeline；
pointer feedback 提示中的直接输入仍可确认当前 source-backed target。显式命令仍可直接打开。
只有非空文件的 provider range 为 `[0, 0)` 时，确认第一行 Up
或执行显式命令才在 local draft 中加入当前 Monaco EOL；未输入退出时 canonical source/history
从未改变。Preamble 显隐、active surface 和同步导航 ref 必须在同一转换中更新，
不能让 React commit 前的旧状态吞掉边界方向键。
文件中段、页间与 suffix invisible source 仍由 Lens
持有。

Symbol Palette 读取 Tinymist `/symbols` 的真实 symbol/glyph 资源，并用 `interactCodeContext(modeAt)` 决定插入形式。
打开 Palette 时预取当前 exact offset 的 mode；
每次 canonical insertion 后立即预取新 resulting offset，不能让下一次点击排队等待普通 provider/compile。
结果网格在 source revision 更新时保持组件与 callback identity，不能重渲染全部 symbol cell。
工具捕获当前 source snapshot/file/selection；
Lens 与 Preamble target 修改各自的 session-local source，Source target 修改 stable Monaco selection，
Document target 才使用 provider-backed canonical source edit。
Markup 中的 `#sym.name` 使用 inline source whitespace 结束 code expression，已有同行 whitespace 时不重复添加，换行不视为这个分隔符，
不能让 `#sym.name文` 被解析成另一个字段名。连续插入后更新 resulting selection；stale target 刷新或拒绝，不回退到其它 surface/offset。
已经拥有 exact source range 与 replacement 的工具操作不得伪装成 keyboard input 或进入 anchor/composition。手写识别只产生 symbol candidate names；
不能绕过 active editing owner、session adapter 或 workspace edit kernel 直接写 source。

## Workspace 与持久化

Electron 产品对象分为:

- Draft: Tylina app data 中的真实单 `.typ` 文件；
- File: 用户磁盘中的单 `.typ` 文件；
- Workspace: 用户选择的目录，可有多个 source/resource 和可空 main。

浏览器的 Draft 与导入工作区保存在 IndexedDB，source、resource bytes 与 session 引用在同一事务中提交。
Web 在挂载编辑器之前读取当前工作区会话；打开或读取失败时不能用默认空草稿继续初始化和保存。
新建 Draft 在首次保存前可以只有 canonical 内存状态；Agent 按需读取没有持久记录，
不能据此判定编辑器已关闭。异步读取后重新验证当前工作区，创建文件仍先保存并执行事务内身份与哈希检查。
恢复页保留地址与已有数据，允许原地重试；失败的打开不启动编译器或语言服务。
IndexedDB 打开被其他连接阻塞时立即返回可操作提示，无回执的打开最多等待 10 秒。
已放弃请求的迟到 upgrade 必须中止，迟到连接必须关闭，不能继续占用或升级数据库。
Version History 的打开失败不能永久缓存 rejected promise；刷新重新记录当前快照并读取持久版本。
历史读取失败与空历史分别呈现，重试和查看旧版本不修改 canonical source。

工作区分组属于共享 editor 的 app-local library metadata，Web 与 Electron 使用同一 IndexedDB 适配器。
分组与归属在单一 transaction 中修改；窗口间通过 BroadcastChannel 通知后重新读取持久状态，
不能把通知 payload 当成权威数据。归属绑定 recent-entry kind 与 root identity，切换 main 不改变分组。
原生重命名由已有 persistence boundary 返回新 entry 后，按明确的前后 identity 转移归属。
分组不进入 workspace source、Git 或导出 ZIP，也不参与文档保存与编译。
分组显式删除内容复用宿主 persistence 删除边界；当前条目删除前先完成保存并切换到新草稿，
随后通过同一写入队列删除，防止待处理自动保存复活旧内容。条目在删除成功后才从列表移除。
浏览器删除内容同时移除地址索引和 Git 对象；原生外部条目必须在持久 recent 中存在才允许移至废纸篓。
导入文件或文件夹创建浏览器副本，不声称持有磁盘写回权限；Save As 创建独立浏览器工作区，
Download ZIP 导出当前 canonical source、resources 与空目录，压缩解压由独立 Worker 执行。
字体与包缓存属于可重建数据，不进入工作区持久化事务。
跨标签页通过 BroadcastChannel 通知变化；保存使用调用方 baseline 合并独立文件修改，
同一文件的并发修改返回 conflict，失败或中断的事务不发布部分内容。
删除 Draft 后，旧标签页不能用旧 baseline 自动重建它；移除普通 recent 只移除入口，保留已存工作区。
Draft 最终 session 写入发生 conflict 时，工作区切换与应用关闭必须保留当前内容并返回失败。
Browser store 的隐式保存基线最多保留最近访问的两个工作区；
读取、会话恢复和保存共用该边界，销毁时清空引用，避免只读浏览积累资源快照。
调用方显式提供的 canonical baseline 仍用于保存冲突校验，不受该缓存淘汰影响。

持久化根由 Electron `userData` 决定，测试可用 `TYLINA_USER_DATA_DIR` 覆盖。版本目录 `v1/` 当前职责:

- `settings.json`: 低频用户设置、当前工作引用与 view state；
- `recent.json`: 最近工作元数据；
- `templates.json`: 收藏和最近模板；
- `drafts/<id>/main.typ`: Draft canonical source；
- `drafts/<id>/metadata.json`: 仅 Draft 的标题与恢复信息；
- `history/<workspace-hash>/`: canonical text workspace 的版本索引、路径—内容哈希 manifest 与去重文本对象。

普通 `.typ` 和真实 workspace 旁不写 Tylina metadata。Version History 只写 Electron app data，不在用户项目旁创建隐藏目录。删除 Draft 同时删除对应版本；
移除 recent file/workspace 不删除用户文件或版本；真实 File/Workspace 改名时以相对路径迁移版本身份。

真实 File/Workspace 的已 materialize canonical text 在 renderer 保持同步输入状态，Electron main 是唯一磁盘 writer。
自动保存和显式 Save 都提交 current workspace 与上次成功读取/写入的 disk baseline；
显式保存直接读取同步 canonical state，不能等待下一轮 React 渲染。
自动保存只对正文和资源变化防抖；预览、光标和导航刷新不能推迟已经排队的保存。
main 只写有变化且仍与 baseline 相同的 workspace-scoped file/resource，
使用同目录临时文件、flush 与 rename 完成单文件原子替换，再回读真实 workspace 作为新 baseline。
File scope 的保存与 watcher 刷新覆盖 main 和已加入的文件、资源，不能把 baseline 缩回仅含 main。
刷新读取 current 与 disk baseline 的已知路径并集；不因此扫描或加入无关的同级文件。
刷新 IPC 保留已登记路径、资源路径和已 materialize 路径；只有最后一组读取正文或资源字节。
已加载资源的保存回读与 watcher 刷新沿用相同的有界 Node FS reader，保留可用于冲突校验的字节基线。
空资源的 Base64 空字符串也是已加载内容；未加载的图片、字体等资源继续只保留元信息。
Canonical file lifecycle 同时更新路径索引，索引中仍存在的文件属于未加载内容，不表示删除。
从 canonical text/resource 与当前索引一起移除的已知文件，保存时先校验磁盘仍匹配 baseline，再删除。
文本、二进制与两者互换共用按字节比较的基线；未知资源字节不能作为覆盖或删除授权。
任一删除或替换目标存在外部修改时，整次保存返回 conflict，不能先改写 main。
资源的 Undo/Redo 同样更新路径索引，不能因残留索引让已经撤销的外部资源变更留在磁盘。
单文件原子替换不等于多个磁盘文件整体原子提交；磁盘 I/O 中途失败仍须由保存恢复流程处理。
刷新合并保留尚未保存的本地文件删除，不能让 watcher 抢在 Undo 的自动保存前恢复已移除文件。
Typst compile success 不是保存条件。磁盘已偏离 baseline 时返回 conflict，不写任何目标；
renderer 保留 canonical 内存与已接受的外部 disk snapshot，并停止继续自动覆盖。
冲突决策只提供三个显式出口：
外部版本只替换 provider 已确认的冲突路径；
当前修改以该外部 snapshot 为新 baseline，经原写队列重新校验后覆盖；
Save As 把当前版本写到其它位置。
决策前不能丢弃或覆盖任一版本。
切换 workspace 前先完成待写入内容；Draft 仍写入 app data。
Draft 的 main 和 active Source 均可为空；删除 main 后继续保存、重启与恢复其它文件，不补造 main。
Draft 与普通工作区的 recent 身份都由 kind 和 root 决定，main 改名、移动或删除不产生新条目或丢失名称。
Draft 文件树通过虚拟路径适配器执行新建、重命名、移动和删除，再经原有冲突检查与内容 writer 保存；
不能把虚拟路径直接交给普通磁盘目录操作，也不能绕过统一写队列。
空目录进入 Draft 的 folders 投影、保存和恢复；比较基线时同时计入文件所隐含的父目录。
单文件路径和资源操作沿用共享 Undo。
目录移动、重命名和删除先按需登记所选子树的原始内容，再作为一个 canonical 历史项提交。
目录操作先读取父目录的直接条目，取得所选目录自身的元信息，不读取兄弟目录的内容。
所选子树的准备限制为 512 个目录、4096 个文件、单文件 64 MiB、内容总量 128 MiB；
读取失败、工作区切换或超过限制时不提交目录改动，不读取无关兄弟子树。
目录准备保留空目录、正文和资源字节；随后使用统一保存流程落盘，不先调用递归删除接口。
宿主可在文件读取和目录元信息中提供 `mode`，仅接受 `000`–`777` 的普通权限位。
Native 与 Draft 在重新创建文件和目录时应用已知权限；仍存在的条目保留磁盘当前权限。
新目录先保留写入子项所需的所有者权限，内容写完后再恢复原权限，避免受限目录阻止自己的恢复。
Web 嵌入保存通过工作区相对路径的 `entryModes` 传递元信息，不自行操作宿主权限。
仅发现权限而目录名称未变时仍更新元信息，不触发保存或增加 Undo；未知权限保持未知，不推测默认值。
该契约不包含 chmod、所有者、ACL 或特殊权限位。
文件操作队列释放后才等待保存，避免保存加入同一队列时相互阻塞。
目录元信息随源码仓库 snapshot 投影，并参与同一原子历史事务；新建空目录可 Undo/Redo、保存和重启恢复。
只发现已有目录时采用 admission，同时补齐磁盘基线；不读取其文件内容，不产生待保存的编辑。
目录列表按 current／previous disk／next disk 合并，监听器回声不能恢复刚被 Undo 的目录。
按需枚举的迟到结果也不能恢复已删除条目；请求期间父目录被删除时，丢弃该次子条目列表。
显式空目录列表必须穿过保存与规范化边界，不能被当作未提供目录信息。
Electron 普通工作区的保存与独立 Node 命令共用受保护写入事务，只读取发生变化的文件。
目录删除使用非递归移除；遇到未预期的子文件时保留它，并尝试按版本保护回滚本批已发布的文件。
失败回滚重建已移除的目录时，恢复删除前实际观察到的普通权限位，不让进程 umask 改变这些权限。
回滚期间已被外部修改的文件必须保留并报告，未被外部修改的同批文件仍独立恢复。
Electron 普通工作区与 Draft 的外部导入共用 Node 文件事务，
只遍历选中的子树，先检查全部目标冲突与总量，再读取内容和提交。
单次导入限制为 4096 个条目、单文件 64 MiB、内容总量 128 MiB；不因此读取无关的兄弟文件。
新文件返回已加载的正文或资源字节，进入同一源码 Undo；
Node 发布失败时使用原有版本保护回滚，外部原件不修改。
导入保留空目录、原始字节及文件与目录的普通权限；普通新建条目仍遵守进程 umask。
通过宿主直接执行的文件操作，只有收到非空回执才应用到 canonical 状态；空回执与拒绝都返回失败。
canonical 目录操作的保存失败保留当前编辑和 Undo，继续沿用原有保存重试与冲突处理流程。
失败不阻断后续写队列，并按所属工作区显示侧栏说明；Electron 在 preload 边界移除 IPC 错误包装。
空资源以已加载的零字节内容保存；不能用 Base64 字符串的真假判断资源是否存在。
有 main 的 Draft 在磁盘上丢失主文件仍须走显式恢复，不能混同用户已保存的无 main 状态。
main 为当前 File、Workspace 和已持久化 Draft 维护一个文件系统 watcher。
watch burst 合并为一次 invalidation，
原子保存临时路径归一化到最终目标，
无法确定具体路径时请求完整 refresh；
macOS、Linux 为已经 admission 的正文和已加载资源补充 Node 文件监听，
接收 exclusive-link 发布后的删除通知，并在原子替换后重新绑定 inode；
避免 FSEvents 漏报和 Linux 递归监听保留旧 inode，关闭或移出 admission 时释放句柄。
监听列表只由当前 canonical 文件与已加载资源产生，不递归枚举目录，也不读取文件字节；
未打开资源、目录索引与 `.git` 等无关内容不因此进入监听列表。正文变化不重启监听。
所有平台保留 Node 目录监听；切换工作区后丢弃旧监听的初始化失败并释放其订阅。
Draft 的物理 app-data path 映射回稳定的虚拟 workspace path。
renderer 的 File/Workspace Save/Restore 与 Draft session 内容写入共用一条 workspace 写队列。
main 对 Draft 内容写入返回 `saved` 或 `conflict`；
renderer 只在 `saved` 后推进 Draft disk baseline，再让写队列进入 idle。
Agent 的显式 Draft 保存还必须收到当前 root 的内容写入回执；
`metadata-only` 仅确认会话信息，不能作为文档已保存的证明。
初始化 disk refresh 与 watcher refresh 在读盘前后都等待这条写队列进入 idle；
若读盘期间 disk baseline 已推进，必须基于新 baseline 重读，
不能接受旧快照或把本地写入确认判成外部冲突。
File、Workspace 或 Draft scope 改变时取消旧 scope 的未完成 refresh；
相同 rootPath 不能被当成相同持久化身份。
AI 工具常用的 unlink/create 或 atomic replace 属于一次文件替换。
当前主文件短暂不存在时，refresh 返回空结果但 watcher 继续监听父目录；
main 和 renderer 保留已接受的 disk baseline、canonical source 与最后成功 preview，
直到重建事件提供完整 snapshot。
refresh IPC 使用 `available`、`main-missing` 与 `unavailable` 的 typed result；
`main-missing` 不能与读取失败、非文本文件或无效路径共用 `null`。
renderer 收到 `main-missing` 后立即阻止新 autosave，
UI grace 不参与持久化状态。
显式 Restore 在 main 重新检查父目录和目标后，
通过同目录已 flush 的临时文件与 exclusive link 创建目标；
不能使用可覆盖 rename，也不能递归创建已删除的用户目录。
Restore 结果回读为新的 disk baseline；
目标抢先重现时返回 conflict，并等待普通 watcher refresh 合并。
Draft session 重写时保留被 watcher 与 terminal 持有的根目录 inode，
仅对变化的文件作原子替换，未变化的资源与父目录保留原有身份。
不能先清空 Draft；正文、资源、metadata 与目录改动复用普通工作区的受保护 Node 事务。
基线读取时一并记录原始字节哈希，不保留第二份内容；提交时再次核对变化文件，防止读取后的外部修改被覆盖。
清理目录只允许移除空目录，不递归删除保存期间新出现的文件。
整批失败尝试按发布版本回滚正文、资源、metadata 与目录权限；
已被外部改写或无法确认发布结果的条目保留并明确报告，不能宣称多文件保存整体原子。
损坏的已有 metadata 不得被当作新草稿覆盖；仅改 metadata 的保存也执行相同版本保护。
写入路径必须位于 Draft 内，已有父目录和目标不能通过符号链接指向其它位置。
Draft source 写入也必须携带 renderer 上次接受的物理 disk baseline。
main 在写入前重新读取整个 Draft；
连续本地保存还可接受 main 本进程上一笔成功写入的 exact snapshot，
避免 watcher 回报前的后续输入被误判为外部冲突；
磁盘已偏离 baseline 时拒绝过期 session 写入，并立即请求 renderer refresh，
不能让自动保存把 Codex、终端或其它编辑器的新内容覆盖回旧稿。
renderer 发现同一路径同时存在本地与外部修改后，
session 仍可保存 settings 与 recents，但必须省略 Draft contents；
只有当前内容重新等于已接受的 disk baseline，
或用户显式选择外部版本或当前修改后，才恢复 Draft 内容持久化。
选择当前修改仍通过 Draft session 写入与 physical baseline 比较，不能新增强制写盘旁路。
已持久化 Draft 的 main missing 也阻止 Draft contents 自动写入；
只有显式 Restore 成功、可用 disk snapshot 回来或 Save As 后解除。
renderer 回读真实 disk snapshot 后先更新 canonical workspace，
再按 Document 编辑模型决定是否展示 external-edit transition；
watch event、SVG 或 transition frame 都不能成为 canonical source。
主编辑窗口失焦或最小化时也必须继续处理 watcher IPC 与 transition，
不能依赖下一次 pointer、focus 或 paint 事件才接受 external snapshot。
自适应打字的 staged sources 受固定 snapshot-memory budget 与最大 frame 数限制，
并复用 single-flight compile queue；
只有上一帧完成真实增量 SVG DOM acknowledgement 后才可提交下一帧，
不能让逐字效果堆积 provider 请求或阻塞 canonical external refresh。
Transition focus feedback 使用 presented/pending 两层状态：
下一帧真实呈现并完成 source-range mapping 前继续保留上一帧 boxes，
成功后一次替换，查询失败也不能先清空造成闪烁。
窗口关闭和应用退出由 main 发起握手：外部 File/Workspace 必须排空写队列并提交最新 canonical text，
Draft 必须完成 app-data session 写入，renderer 明确成功后窗口才可销毁；
conflict、只读或写入失败保持窗口与内存状态。
main missing 且 canonical text 已在缺失期间改变时同样拒绝静默关闭或切换；
没有本地改变时可以退出，原文件保持删除。
应用退出获批后，Electron 随后的窗口关闭属于同一次 quit，不能再次进入普通窗口关闭握手。
renderer 已崩溃或销毁时，main 不等待无法返回的握手，直接完成对应的窗口关闭或应用退出。

File/Workspace session 只保存 root、main、active file、recent 与 view state，
不保存 source、resource bytes 或目录快照；恢复时从原路径重新读取。
当前 recent identity 显式包含 kind；单文件与其父目录 workspace 共享 runtime root 时，
保存、恢复和切换都不能按 root 或 recent 排序推断当前 session。
当前 durability scope 必须来自 canonical active session identity，不能来自 optional recent-list lookup；
recent 元数据缺失或暂时落后时，仍须按 Draft/File/Workspace 的真实 kind 执行保存 gate，不能静默吞掉 workspace switch。
应用成功的 workspace open result 必须同步发布 repository 与 renderer state ref，
使同一事件循环内的 compile、persistence 和 workspace consumer 都只读取新 workspace；
React render 可以随后提交，但旧 state ref 不能继续驱动上一项目的 preview。
Draft 内容单独写入 `drafts/`，不塞进 settings/recent JSON。显式 workspace 的文件树记录路径和轻量磁盘 revision；
`.typ` 与已打开文本进入内存，其余文本在打开 Source 时读取，binary resource 由编译器在选定 root 内按需读取。单文件入口不递归扫描父目录。
任何 session、compile 或 recent IPC 都不能携带未 materialize 的文件内容或 Base64 目录副本。
显式单文件读取通过 `WorkspacePersistenceApi.readWorkspaceFile` 复用宿主 `WorkspaceFileSystem`；
只返回该文件的原始 bytes 与 opaque version，不递归发现同级内容。
`readWorkspaceDirectoryEntries` 单独返回指定目录的直接子项 metadata，最多 4096 项；
列目录不读取 bytes，遇到 `.git` 等排除目录和 symlink 时遵守共享 Node FS 策略。
Native 将虚拟 Draft root 映射到物理存储，并复用 64 MiB 上限、版本校验与 symlink/metadata 拒绝策略。
Browser 通过现有远程／嵌入 FS 只解析所请求的文件；目录读取只补充直接子项 metadata，不能物化目录正文。
Browser 读取同时接受调用方取消和宿主销毁；原始 BOM 与行尾保持不变，缺失文件返回空结果。
这个接口读取持久化 bytes；Agent 读取仍须先由 canonical owner 处理未保存内容，不能用磁盘替代内存。
Sidebar tree 由 root、entry set、resource index、folder set、main/active file 与 navigation policy 决定；
普通 source revision 只能读取最新 search content，不能重建、重排或复制整棵结构树。
若 settings 指向的当前 File、Workspace 或 Draft 已不存在，
恢复必须按 recent 顺序选择第一个仍可打开的条目，再回退到仍存在的 Draft；
不能因当前引用失效而丢弃或覆盖独立保存的 recent 列表。
若当前或用户主动打开的 recent 主文件缺失，
main 可以从既有 Version History 的最新完整、同 root、同 main snapshot 建立恢复 workspace；
该 workspace 仍由初始化 refresh 标记为 `main-missing`，
历史 snapshot 只恢复 canonical text，
不能被当作已观察到的完整磁盘 snapshot，也不自动写回原路径。
真实 workspace 或 Draft 目录仍存在时，
恢复 workspace 合并历史 text 与当前磁盘上的其余文件、目录和 resource；
历史内容不能隐藏仍然存在的文件树或 binary resource。

桌面应用持有单实例锁。系统首次启动参数、macOS `open-file` 和后续实例参数中的 `.typ` path 先排队到 renderer 完成 session 恢复，
再通过正常 workspace switch durability gate 打开；它们不能绕过当前文档保存、直接替换 repository，或把同一文件开成第二个应用实例。

Draft 的 Save/Save As 由 main 的原生 `.typ` dialog 选择目标。主文件映射到所选文件名，其余 Draft file/resource 按虚拟 Draft root 下的相对路径复制到目标目录；
辅助目标已有不同内容时整个操作拒绝覆盖。成功回读后 renderer 切换到新的 File 身份，再删除旧 Draft storage 并迁移 app-data history 身份。

打开真实 workspace 时允许没有 main。Active Source file 与 main file 分离，recent 可以记住上次 main。
File tree 的展开集合是 view state，不改变 workspace model。

Help 菜单打开的 locale-specific 内置资源目录也是显式 Workspace：catalog 选中的 `.typ` 同时成为 main 与 active source，其余帮助文件保持在同一文件树中。
它不建立隐藏 HTML/Markdown 副本，也不绕过正常 repository、compile、自动保存与 Version History 生命周期。帮助文档不预设只读；
只有真实文件系统拒绝写入时，才暂停自动保存并进入 Save As 流程。

Document file navigation policy 与 main/active file 一起写入 Tylina 的 session/recent app data，不写用户 workspace。
恢复时只保留仍存在的 managed `.typ` path；workspace/file rename 通过统一 path remap 迁移 Focus 与 override key，删除或外部刷新会清理失效 path。
关闭当前 Main 生成 no-main browsing record，但不销毁仍在内存中的 repository/model；重新选择 Main 后按正常 workspace open/sync 恢复编译生命周期。

主进程扫描显式 workspace 时只排除 `.git` 内部目录和明确的大型构建目录；普通 dotfile 仍属于项目。文本/二进制分类只读取有上限的 probe，不能为了建立文件树读取完整大文件。
UTF-8 解码保留 BOM 与原有换行；导入不能因文本分类而改写文件 bytes。
Monaco 的初始内容通过 text buffer 写入，BOM 保持为 canonical UTF-16 字符，
不进入独立 model metadata；源码、selection offset 与后续 edit 使用同一位置空间。
Canonical model 显式启用固定版本 Monaco 的无损 text buffer；
首次打开和按需 materialize 保留混合 LF、CRLF 与 CR，不推进 revision 或创建 History action。
默认输入 EOL 与文件已有的逐行换行分开；范围读取、快照、行长和原生 Undo 使用实际 UTF-16 内容。
编辑使相邻 CR 与 LF 合并时，行事件描述完整换行边界，decorations 仍按原始局部 edits 移动。
Undo/Redo 的 UTF-16 offsets 若落在合并后的 CRLF 内，
固定版本 adapter 扩展到合法 model range 并保留两侧字符；不能截断换行或丢失源码。
外部整文件替换同时接收文件的 LF 或 CRLF 格式。
整文件文本更新使用共用规则：输入含 CRLF 则统一成 CRLF，否则统一成 LF，
保留 BOM 与其它字符。归一化后内容相同的外部刷新不创建额外 History action。
EOL 变化通过同一个 Monaco undo element 记录精确前后文本，
不能沿用中间换行格式下的 inverse offsets；一次 Undo/Redo 恢复完整内容与换行。
可安全解码且不含二进制控制字节的 UTF-8 路径进入 text file index，已知二进制格式或无法安全解码的内容进入 resource index。Renderer/Monaco 按需 materialize text；
发给 Typst/Tinymist 时只有已 materialize 的 `.typ` 进入 memory source files，其它 text 在 adapter 边界按 UTF-8 编码回 resources，
未 materialize 内容由外部 workspace root 提供，不能在 workspace 内保留第二份可写副本。

文件树 mutation 通过 main 的 workspace-scoped create/rename/move/import/delete 协议执行；renderer 不获得通用文件系统能力。
外部 drop 只由 preload 把用户实际拖入的 Electron `File` 解析成源路径，main 验证目标仍在当前 workspace 内，复制或移动不得覆盖现有条目。
操作返回的磁盘 snapshot 更新 durability baseline，不应清除同一工作区既有的源码 Undo。
单文件 rename/move 使用 path remap 和同一原子 WorkspaceEdit；Undo 恢复旧路径及入口，
保留旧 model 的先前编辑，Redo 再次移到新路径。
已接受的路径迁移快照同时包含正文修改时，先迁移编辑器路径身份，再应用完整快照；
正文与路径通过同一次外部 WorkspaceEdit 进入 Undo，不能因存在 path move 而忽略快照正文。
文件树改名、移动在路径变化前请求 Tinymist `workspace/willRenameFiles`，
只接受真实工作区已载入文件的有效、不重叠范围；不根据字符串匹配改写引用。
引用计划涉及未载入正文时，只登记编译器明确返回且位于当前工作区的文件，随后重新请求计划；
不递归扫描相邻目录，也不把旧回执应用于刚读取的正文。重复缺失、读取失败或超出预算时不提交改名。
等待期间重新核对工作区身份、main、磁盘修订、路径集合、正文与输入状态，
除显式按需登记以外的变化使计划失效；引用正文与路径变化通过同一快照提交后才进入保存队列。
单文件操作前只按需载入该文件，不读取相邻文件或递归读取目录。
移动回执仅含资源 metadata 时，磁盘基线保留操作前已确认的字节，供保存冲突校验。
显式删除同时移除文本、资源和对应路径索引；Undo 恢复资源时也补回索引。
目录移动、重命名和删除仍需宿主路径事务及可恢复存储支持，不能用局部已加载快照声称完整撤销。

## Template 初始化

Template Gallery 同时提供真实 Typst Universe package 与随应用安装的 Tylina Slides 主题。

`packages/templates` 共享 catalog、收藏/最近使用状态与内置模板目录解析；
Node 文件系统代码只从 `node/` 子路径导出。
Web 构建从同一可信目录生成完整 ZIP 和带 SHA-256 的 catalog，
浏览和滚动只读取 metadata 与惰性缩略图，选定后才下载源码包。
Universe 使用精确版本 archive 中真实 Typst manifest 的 template path 与 entrypoint，
由临时 WASM Worker 校验、受限解包；不能信任调用方传来的目录。
可变 catalog 优先网络并在离线时使用已校验缓存；不可变 archive 按需复用缓存。
Web 的 Open as Draft 先完成当前 workspace 保存，再建立独立 Draft；
Download ZIP 只下载完整模板，不切换当前文档。
普通新建和模板新建使用共享的唯一 Draft identity；时间戳只提供可读前缀，
不能让同一秒内创建的草稿共享存储目录。
嵌入宿主拥有 workspace 选择，因此图库保留下载、收藏与浏览，隐藏 Draft 创建。
取消或销毁会终止在途模板操作和临时 Worker，迟到结果不能切换 workspace。

图库的 Insert into document 在打开时捕获 Document 或 Source 的插入位置；
没有 Document 选区时固定在 main EOF，Lens、Preamble 与 IME 草稿必须先完成。
Host 的 prepareForInsertion 只读取可信 resolver 确认的完整目录，不写用户文件或切换 workspace。
共享 planner 把目录放入未占用的 `templates/<name>/`，保留所有相对路径，冲突时使用独立后缀目录。
正文通过 workspace-relative `#include` 引用入口文件；
真实 provider 规划源码边界并验证完整候选 workspace 后，才一次提交 include、文本文件与资源。
下载或验证期间 revision、workspace、选区与编辑面改变时拒绝提交；关闭图库终止操作。
Undo/Redo 共同管理正文、新增文本文件与二进制资源；撤销移除新增资源，重做恢复原始字节。
资源快照由同一个撤销事务持有，不留在已撤销的 canonical 文件列表中。
成功插入才记录最近使用；保存失败仍通过共享 durability UI 处理。

Gallery 与 Agent 共用各宿主的模板 catalog、可信 resolver 与下载缓存。
`packages/templates` 共用 portable path、UTF-8 inspection 与冲突放置规则；
Native adapter 负责文件系统所有权，Browser adapter 负责 canonical snapshot 与文件 transaction。
Registry 合并官方 Universe catalog 与内置主题，并拥有唯一的五分钟 catalog snapshot；
list、过滤和分页只读取 metadata，不解析每个 package。
Agent inspect 精确 catalog `spec` 时，Registry 才通过对应 resolver 获取 package root，
并按请求读取 README 或 `theme.md`、manifest、entrypoint、bounded file inventory 或 thumbnail。
Repository 和 thumbnail link 只是 provenance，不是 versioned source contract。
Browser Agent 的 catalog 结果显式标记不可用来源，不能把部分结果当作完整 Registry。
WASM 解包器从真实 manifest 选择完整模板目录，另行返回只读 manifest 与模板优先的 README；
这些 package 资料不能扩大写入 workspace 的文件范围。
Gallery 与 Agent 按需共用最多四份、总计 32 MiB 的已解包模板缓存，关闭宿主清理缓存。
Inspection 返回 byte count、最多 64 KiB 的 UTF-8 文本、256 个文件路径与受限缩略图。

- `[template].path` 决定复制的完整模板目录；
- `[template].entrypoint` 只决定初始 active/main file；
- Tinymist 负责解析和下载 package，并公开原生 package roots；
  main 以 portable package-relative path 定位模板，再用 Node 文件系统 API 复制到空目标目录；
- package metadata 路径始终使用 `/`，host package root 和目标目录始终使用原生 `Path`；
  两种协议只在 Template adapter 边界组合，不把 Windows 反斜杠传给 Typst `VirtualPath`；
- 模板复制拒绝越界路径、符号链接、特殊文件、缺失 entrypoint 和非空目标目录；
- `Open as Draft` 初始化到 Tylina drafts；
- `Open with Folder` 初始化到用户选择目录；
- 普通用户目录不写 Tylina template metadata。

Agent 还可以把 exact `spec` 物化到当前已有 workspace：

- materializer 与 Gallery 共用 Registry、resolver 和受限目录扫描，不让 Agent 手抄模板；
- 根目录没有路径冲突时只新增缺失文件，并跳过 byte-identical 文件；
- 任何已有但不同的路径都不覆盖，即使磁盘文件为空，
  避免覆盖 renderer 尚未保存的 source；
- 未指定 destination 时，完整模板自动转移到无冲突的 `themes/<name>/` 或
  `templates/<name>/`；显式 destination 冲突则完整失败；
- 返回实际 workspace-relative destination、entrypoint、created、unchanged 与 avoided conflicts；
- 写入前确认 session workspace 仍 active，并通过 session mutation queue 串行化；
- Agent 对已有 source 的迁移继续走正常受审计编辑、validation 和 main switch。

Browser materialization 把新增文件与 byte-identical 文件共同纳入一次 compare-and-swap；
任一目标在比较或保存期间变化时，整笔写入失败，不能跳过后来已改变的文件。
它复用普通 Agent 文件 transaction、watcher、History 与输入门控，并保留旧 main；
选择新 main 必须另经真实编译与共享 workspace transaction。
取消未完成下载或解包不能创建模板文件，辅助的最近使用状态不能撤销已完成的文件写入。

内置 Slides 主题只从 packaged Skills root 下固定的 Canvas、Plain 与 Rich index 读取。
Catalog 忽略缺少 `demo.typ`、`template.typ` 或 `theme.md` 的不完整条目；初始化时 main 按
catalog spec 重新取得可信目录，不能使用 renderer 回传的 path。
Universe 与内置主题复用同一套受限目录复制器和空目标检查；远端 catalog 失败时，内置主题仍可离线使用。

Template inspection、initialization 与 materialization 共用 resolver，但职责不同：
inspection 只读 exact-version template cache 或 packaged resource，不能写 workspace；
Gallery initialization 只写空目标目录；materialization 只创建缺失路径，
不能从 MCP main process 覆盖当前 renderer 中可能尚未保存的 source。
Watcher 接受 materialization 的新增文件后，
继续使用现有 external edit、History 与 Visual Diff lifecycle。

内置 Slides 主题与场景模板缩略图由真实 Typst 以固定 creation timestamp 预生成首个 physical page，
作为 renderer 静态资源随应用发布。Renderer 只传递轻量 catalog metadata，
并以 `loading="lazy"` 按需解码本地 PNG；不能通过 IPC 传输图片 bytes，
也不能在打开图库或滚动列表时运行 Typst 编译。

缩略图和 catalog 后续可以缓存，但缓存必须有版本、失效、失败和离线策略。不要把临时 HTTP workaround 变成永久内容协议。

## History

Undo history 记录 source/resource action，而不是 SVG、DOM、preview 或普通 Monaco view state。

- Canonical text 只有 Monaco undo service 一套 history；不存在 Source native history 与 core patch history 并行。
  Document direct edit、lens commit、Source edit 和 future tool patch 最终进入同一 file model/resource stack；
- lens preview、placeholder、selection 与 compile result 不进入 history。
  Source/Lens IME preedit 可暂存在 Monaco native model/edit stack，但 Tylina 不额外 push/restore/改写 stack；
  final text 是否形成 action、cancel/no-op 与 redo 语义由 pinned Monaco characterization 固定；
- Source 原生复用 Monaco 的字符/空格词段、Backspace/Delete、paste、completion/snippet 与 multi-cursor 分组；
  Document input bridge 只映射 input type/selection continuity 到相同 stack boundaries，不能退化成逐字撤销；
- Lens 与 Preamble 等 transient Monaco session 可以保留局部 history，commit 后在 canonical model 中
  只形成一个 undo element。
  commit WorkspaceEdit 必须携带 edit 前后的 selection；
  Undo 恢复 commit 前的 caret/selection，Redo 恢复 commit 后的 caret/selection；
- undo/redo 由统一 command router 按 active owner/resource 分发。普通输入是 file-local；
  触及多个 files/resources 的 WorkspaceEdit 是一个 non-splittable atomic workspace element；
  只有它仍位于所有 affected resource 顶部时才 undo/redo，否则报告 conflict 而不 split/flush stacks；
- 显式 main file 切换是独立 workspace history element，并同时关联切换前后的 main model；
  它必须保持前一笔多文件事务可达；Undo 先恢复旧 main，再撤销前一笔事务，
  Redo 按相反顺序恢复；
- Monaco standalone public bulk edit 不足以处理 multi-model/resource history，原生 `MultiModelEditStackElement` 也允许按文件 split。
  只有固定版本、带 contract/upgrade tests 的 `MonacoUndoAdapter` 可封装 internal `UndoRedoService`/edit-stack data 并施加 Tylina
  atomic policy；其它模块不能 import private API；
- canonical model content event 同步推进 workspace revision，undo/redo event 不能再登记成一笔新 history。

源码仓库区分事务 `revision` 与编译输入 `sourceRevision`。
权限元信息更新只推进事务版本，仍受保存、工作区编辑和 Undo 的并发保护；
正文、资源、文件／目录集合或 main 变化才推进编译输入版本。
Document 的目标查询、删除验证、选区映射、IME 与编辑面会话使用编译输入版本；
提交仓库事务仍携带最新事务版本，不能把旧事务当作有效变更直接应用。
权限回读不能取消已接收的 Document 输入，或将 preview-only anchor 当作正文变化。

二进制资源的真实 URI 参与同一个 Monaco undo service；纯资源工作区也可撤销，不创建占位文本 model。
资源与正文联合操作必须仍位于所有参与路径的历史顶部，且内容匹配，才能整体 Undo/Redo。
资源创建不能覆盖文本路径；销毁工作区时清理资源历史及其关联事务，释放仅供撤销持有的字节。
已加载资源删除、保存失败后重试，以及图片粘贴的联合撤销已通过真实 Web/Electron 验证。
文件树移动、重命名及未加载目录删除的 durability transaction 仍须单独完成；
不能以资源 metadata 代替可恢复字节，也不能为了撤销而预加载整个目录。

同一工作区的已确认外部快照通过一个原子 WorkspaceEdit 接收，不能用替换 baseline 清空既有 Undo。
正文、资源替换或删除、文件增删和 text/binary 转换共同撤销；资源已再次改变时拒绝旧原子操作。
打开新会话使用独立基线；同一工作区按需载入文件使用 additive admission，不能清空既有 Undo。
Admission 只增加新文件或补齐未知资源 bytes，保留现有 Monaco model、已知内容与原子外部编辑历史。
旧内容、类型冲突、越界路径和由 Undo 保留的已删除文件不能经由读取覆盖或复活；
读取被拒绝时不推进磁盘比较基线。普通读取不成为可撤销的文件创建操作。
磁盘刷新首次发现未载入资源时只补充 metadata，不增加 Undo 步骤；
它不能挡在先前的人类或 Agent 编辑之前，也不能通过撤销移除尚未知晓原始 bytes 的文件。
跨 LF/CRLF 的快照 Undo 在固定版本的 Monaco adapter 中分开发出 EOL 与正文事件，
保持原生 alternative version 和 selection；不能把不同快照的重叠范围合成一个 content event。

持久化 Version History 与上述即时 Undo 是两个层次，不能互相替代:

Web 的独立应用把历史索引与去重文本对象放在独立 IndexedDB 中，遵守相同的限额与源码校验。
索引与对象写入、保留策略和垃圾回收属于同一个事务；并发标签页通过索引 revision 重试。
读取对象时在同一个只读事务校验索引 revision，避免另一标签页清理版本后读取过期对象。
宿主提供存储回调的 embedding 在当前实例内保留历史，界面明确说明关闭后不保留。
历史数据不是 canonical workspace；清理历史不能删除用户文档或资源。

- renderer 只把当前已 materialize 的 canonical text workspace 交给 main；binary resource、未打开文本、文件树目录与 Base64 不进入 Version History。
  main 对排序后的 file path 与正文计算内容 hash，并把短时间内连续 revision 合并为一个可阅读版本；
  Main、active file、SVG、compile result、selection、caret、Lens draft、IME preedit 与 Monaco view state 都不产生版本。
  没有正文变化的旧索引条目在读取时清理；
- 普通自动版本可以在时间窗内合并。
  显式审计检查点必须返回稳定 entry id；
  与最新版本正文相同时提升该版本，与最新版本不同时追加新版本。
  检查点和其后用于本次工具变化的完成版本不能被后续自动合并覆盖；
  Agent 完成检查点可以附带 catalog agent id、稳定 ACP session id、tool call id
  与已验证的 changed file path；
  renderer 从现有索引重建 entry id 关联，
  不保存 transcript、tool payload 或第二份 session history；
- snapshot JSON 不嵌入正文，只保存 path、UTF-8 byte length 与 content hash；
  完整文本按 hash 写入 workspace-scoped object store，未变文件在多版本间复用同一对象。读取时重算 byte length/hash 后才用于 diff 或恢复；
  0.1.0 发布前的 full-text JSON History 不保留格式兼容，启动时只读小型 index version，然后直接删除旧 workspace History 目录，不读取旧 snapshot 正文；
- 单次 snapshot 最多 8 MiB canonical text、2048 个已加载文件和 64 KiB path data；超限时 renderer 不把正文跨 IPC 发送。
  每个 workspace 最多保留 50 个版本和 64 MiB 对象/manifest，全局 History 最多 512 MiB；超限时优先保留最新版本和最早可用版本，再清理中间版本或最久未活动 workspace；
- 版本索引和 snapshot 必须经过 workspace-root/path 校验并原子写入；工作区切换、异步 list/read 和 record 使用 root/generation 隔离，旧结果不能进入新 workspace；
- 查看历史是只读操作。Visual Diff 用已校验 snapshot text、当前 resource 与原 workspace root access
  构造隔离的历史 workspace，分别进行真实编译；
  再通过同一 revision 的 provider structural range 与 batch mapping
  标记旧页面删除区域和新页面增加区域。
  provider structural range 仍决定可视差异的合法边界；
  coarse changed node 可以与 generic source line diff 相交，
  只把节点内部实际变化的行交给 mapping，避免整节点 provenance 产生假阳性。
  可见区域以同 revision 的 range mapping 为准；光标端点可能落在容器上或没有映射，
  不能用端点重合、行数或坐标范围过滤掉 provider 返回的变更框。
  编译页面、range 和 boxes 都是 derived view state，
  不进入 canonical source、Monaco、Version History 或持久化；
  也不能从 SVG、DOM、函数名、source 字符形状或可见文字反推。
  非 `.typ`、真实编译或 mapping 不可用、
  两版渲染相同，或者没有 provider-confirmed visible boxes 时只允许 Source Diff；
  新增或删除文件把缺少的一侧建模为 absent，不能编译另一个 main 作为替代；
- Source Diff 始终从两个已校验 snapshot 的 exact text 生成并可切换。恢复版本时，
  必须先成功记录当前 canonical snapshot 的稳定检查点，避免自动合并覆盖将被替换的版本。
  等待检查点期间关闭弹窗、切换工作区或发生新的编辑，都不能让旧恢复计划落地。
  renderer 生成一个带当前 revision/file version 的 Monaco atomic workspace edit；
  正文替换与 canonical text file 的创建、删除共用一个不可拆分的 history element。
  被移出当前 file set 的 model 只由该 element 暂时保留；
  Undo/Redo 原子切换 file set、main fallback 和正文，
  再同步推进 canonical source、compile 与异步 autosave；
  外部 baseline 一旦改变 file set 就使该 element 整体失效，不能用 baseline replace 冒充恢复；
- Version History 不记录 binary resource，因此恢复不会复制、删除或回滚图片、字体等 bytes。
  目标文本路径与当前 resource 冲突、manifest 缺少有效 main 等情况只允许查看，不能落地恢复。

Document Find 等一次需要映射多个 exact source range 的 UI 通过单个 provider/IPC/sidecar batch query 共享同一 workspace snapshot 和
artifact；不能按匹配项重复发送完整 workspace，也不能转而从 SVG/DOM 查找可见文字。

Document copy 的首次写入必须同步保存 exact canonical slice。
Provider 判断该 slice 是否能独立保持 Typst AST expression kind；
必要时优先返回最小 containing expression。
若 selection 横跨 sibling expressions，则只扩展被首尾边界截断的 AST expressions，
保留中间 source，并返回可选语义 plain text。
Document pointer selection 仍保留拥有 exact rendered text caret 的端点；
不能为了生成 copy candidate 而先把 canonical selection 扩成外层容器。
Renderer 的候选 session 绑定 file、revision、range 和 source slice；
选择任一 representation 只重写系统 clipboard，不改变 selection、source 或 history，
并立即关闭临时选择器、恢复 Document 输入焦点。

## 容易回归的边界

以下系统级行为仍应保留在测试中；Document interaction 的长期场景统一见 `document-editing-model.md`:

- Lens trigger 与 preview 不污染 canonical source、Source Monaco 或 history；
- Lens replacement range 在打开时固定，placeholder/remap 不得吞掉相邻空行；
- Import Content 的 CommonMark parser 已确认 heading/list/table 等块结构时，块内 math 节点中的 TeX 命令不能把整份文档重分类为 TeX；
- 中文 IME preedit 可预览，确认只提交一次，确认后的首个普通字符不丢失；
- Compile pending 不卸载 input bridge，不丢快速输入；
- SVG 页面清晰、多页可滚动、模式或项目切换后不白屏；
- Document 不横向滚动，caret reveal 不把页面吸到顶部；
- Source 获焦时不触发 Document structure selection/lens；
- active Source 文件目录只默认展开，用户仍能收起；被隐藏的活动文件由最近可见祖先高亮；
- semantic text layer 不可见、不可选、不可交互；
- 旧成功 preview 不映射当前失败 source。

## 验证层级

1. 纯状态测试: target、navigation、history、queue、workspace、persistence、lens patch。
2. 真实 provider/sidecar 测试: source mapping、targets、UTF 转换、resources、packages、incremental frame。
3. 真实 Tinymist LSP smoke: capabilities 与多文件 response。
4. Electron/Playwright/CDP: IME、focus、scroll、SVG、lens、Monaco、workspace、templates。
5. 大 fixture benchmark: cold/warm compile、render/patch、source query、p50/p95、stale result 与输入完整性。

测试证据应固化为断言和 fixture。临时截图路径、一次本机耗时和 commit 过程不写进长期文档。

### 引擎慢任务与取消

Web 编译、源码命令与 LSP 使用独立 Worker，实例之间可并行；
单实例内的请求继续串行，以维护源码版本、渲染增量与映射的一致性。
不能在同一可变 WASM 实例上用并发 Promise 冒充并行执行。

引擎 transport 在请求进入时登记任务，完成、失败或销毁时结束任务。
共享任务模型仅在等待达到 1000ms 后发布 UI 状态，快请求不触发视图更新；
每个引擎只显示最早的慢任务，包含排队时间。
Web 编译、源码命令、LSP 与 Electron 文档 sidecar、原生 LSP 接入同一模型和编辑器浮层。

取消由引擎所有者执行：Web 终止对应 Worker 并中止其文件下载，
Electron 终止对应文档 sidecar 或 LSP 进程；两者立即拒绝该实例全部等待请求。
主动取消不进入崩溃自动重试，也不回放已经取消的编辑计划。
取消编译同时清除尚未提交给 transport 的下一次排版请求，保留该请求对应的 canonical source；
后续新的编辑重新编译，取消本身不展示编译错误或删除最后成功预览。
Electron IPC 以显式协议值传递取消，再恢复为同一取消错误类型，不解析错误消息。
源码功能适配层将该类型视为正常结束，不记录为错误日志；其它真实失败仍保留错误报告。

Web 与原生 LSP 重置后通知共享会话清除 initialize、已打开文件及资源镜像和 readiness，
下一次源码同步重新初始化并提交当前文档，不能沿用已死亡服务的镜像。
旧 initialize 请求的迟到拒绝不能重置新一代引擎，即使两次初始化使用同一工作区路径。
当前固定版本 Tinymist 未实现 `$/cancelRequest`；原生取消必须停止实际进程，不能只发送通知或结束等待。
共享初始化按等待者管理；一个调用者取消时，仍有其它等待者的初始化继续，最后一个等待者取消才停止进程。
手动取消引擎则结束该引擎全部等待任务；已完成调用的 signal 不能影响后续请求。
真实覆盖包括 native LSP cancellation smoke、`embedding-cancellation.pw.ts` 与
`tests/integrations/electron-lsp-cancellation.mjs`；分别验证进程退出、跨宿主重建和窗口内继续补全、编辑与保存。

Worker 按请求 ID 报告排队、初始化、执行与依赖加载阶段；进度消息不完成请求，也不延长超时。
仅已经显示的慢任务更新视图；完成或重置后的旧进度不得重新打开提示。
字体和 Typst 包每个 Worker 最多同时下载四项，安装仍在 Worker 内同步执行。
字体选择顺序由预注册目录决定，不随下载完成顺序变化。
下载失败后停止接纳后续项，等待所有已启动回调结束，才允许下一请求复用或替换编译器；
已通过校验并安装的资源仍发布给当前引擎，损坏资源不得写入缓存。

### Web 运行时产物发布

WASM、字体清单与绑定先在临时目录完整生成并校验，再发布到不可变的版本目录。
唯一 JS 入口原子切换同一版本的绑定、WASM 与资源 URL；下载或构建失败保留上一套完整产物。
浏览器验证派生缓存的哈希，损坏缓存会删除并重取；网络完整性失败最多绕过 HTTP 缓存重试一次。
校验失败不能进入编译，也不能影响 canonical source 的保存。

官网固定编译归档的 revision、文件数、字节数与 SHA-256，
本地组合站点和公开部署都按同一 revision 验收。
部署保留前两个版本的不可变资源，并拒绝同路径不同字节的资源冲突；
旧页面无需刷新也能继续按需加载、编辑、保存和导出。
静态官网部署与跨平台 Native 构建分开；更新 Web 不要求提前触发 Native CI。
