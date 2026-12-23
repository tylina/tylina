# AI 形态的 Tylina

## 文档定位

本文只记录 Tylina 的 AI 产品方向、优先级与长期边界。
它不是实现规格，不预先固定目录、接口、状态机、存储格式或第三方工具。
具体契约应在真实 Agent、真实文档与三平台验证后，进入对应产品或架构文档。

Tylina 仍然是 document-first 的 Typst 编辑器。
Agent 是可选、可停止、可审计的协作工具，
不能取代 Document、Source、Lens、Nodes、History 或 visual builders。
Typst source 和 workspace resources 仍是唯一 canonical document state。

## 产品目标

Tylina 应成为以当前文档为中心的 AI-native 可视化文档工作台。

用户仍然通过熟悉的选区、空行、插入菜单、表格、Nodes 和文档操作完成写作；
AI 在这些入口中帮助用户创建、整理、改写、验证和复用内容。
Agent 面板负责复杂任务、上下文和过程控制，但不成为产品的唯一中心。

Tylina 重点服务：

- 记笔记。
- 写论文。
- 写幻灯片。
- 写报告。
- 写作业。
- 编写科学与工程文档。
- 排版语言学资料与多语言例句。
- 创建信函、发票、会议纪要与其它办公文档。
- 整理资料与长文档。
- 整理、分析和呈现表格。

## 产品原则

### 文档优先

- 打开 Tylina 后首先看到并编辑文档，而不是聊天页面。
- 不使用 AI 也能完成完整的 Typst 写作流程。
- AI 结果优先成为可预览、可编辑、可撤销的文档修改，而不是只留在对话中。
- Agent UI 不能抢走 selection、caret、IME 或主要文档空间。

### 复用已有交互

- Selection 是修改已有内容的主要 AI 入口。
- 空行 `+` 和插入菜单是创建内容的主要 AI 入口。
- Agent 是多步骤、多文件和开放式任务的入口。
- History 和 Visual Diff 是检查与恢复 AI 修改的入口。
- 不为 AI 另造一套与普通编辑完全不同的操作模型。

### 统一程序入口

Agent 通过一个 `tylina` 工具发现和调用共享子命令，SDK 脚本沿用同一命令协议。
新增能力扩展命令目录，不新增对外 MCP 工具；只补充宿主缺少的文档与编辑器能力。
外部 ACP Agent 使用其宿主文件和进程工具；Web 与桌面内置 Pi 共用简单文件工具，内部负责 revision 校验，
不要求模型计算 hash 或编辑偏移。Web 显式选中的领域 Skill 由浏览器宿主
仅预载顶层入口，其余引用按需读取，不预载完整资源树。
`editor.state` 读取 live selection/caret、文件与视图；
草稿选择必须明确标记，不能当作 canonical range。
DSH 通过 session-scoped runtime context 注册当前工作区与工具契约，
由 harness 自己负责上下文去重、持久化和 compaction；宿主只提供当前能力和真实工具回执，
不能按固定窗口偷偷截断模型历史。
编辑器重连不追加聊天通知；升级后的当前契约替代旧工具说明，历史聊天保留。
CLI、外部 Skill 与全应用操作见
[统一 Agent 接口设计](../notes/active/2026-09-08-agent-command-interface.md)；
实现与验收完成前不宣称已支持这些计划能力。

### 能力驱动

- Tylina 根据宿主、连接和 session 声明的能力决定 UI；ACP 宿主还使用真实握手结果。
- Model、mode、effort、commands、MCP 和 session restore 不能按 Agent 名称硬编码。
- 型号名只作为 API 标识，不通过名称、前缀或白名单判断 harness、推理强度或图像能力。
  优先查询 API 元信息；缺少信息时使用可调整、明确标记来源的协议配置。
- Agent 不支持的能力自然隐藏或明确降级，不能用前端假结果补齐。

### 上下文透明

- Main file、active file、selection、附件和 diagnostics 在发送前对用户可见。
- 用户能移除、补充和替换上下文。
- 不发送会秘密启动任务的隐藏 prompt。
- Stale、missing 或不可访问的上下文必须明确提示，不能静默发送错误内容。

### Harness owns context lifecycle

- Web 新会话使用 Pi `AgentHarness` 的 session、自动 compaction 和 overflow recovery。
- DSH 会话使用 DSH 自己的 compaction 插件与恢复协议；宿主不复制另一套摘要算法。
- Tylina 不能按固定消息条数、字符数或猜测的模型窗口删除模型历史。
- 原始 JSONL、工具回执和用户消息仍可恢复；模型请求只接受 harness 已经决定的上下文投影。
- 模型没有公开容量时保持完整历史，直到 provider 明确报告容量或 overflow；不伪造容量或静默设置上限。

### 可审计和可恢复

- ACP tool call 和 diff 是过程信息，不是 canonical source。
- Agent 的真实修改仍由文件同步、canonical source、History 和 Visual Diff 接收。
- 用户应能知道本次任务修改了什么，并恢复到任务前或某个中间版本。
- 广泛或高风险修改应先展示计划、范围或确认请求。

### 可维护

- Agent 是独立产品域，不与 Terminal 混成同一种会话。
- 通用 ACP 行为与具体 Agent 的差异保持分离。
- Context、Skills、sessions、settings、protocol 和 document integration 各自拥有清楚边界。
- 新能力通过协议能力和 typed state 扩展，不靠函数名、Agent 名称或示例特判。

## 核心产品形态

### Settings

增加完整、可搜索的 Settings 页面，统一管理 Tylina 全局配置。

菜单入口：

- macOS：`Tylina → 设置…`。
- Windows/Linux：`文件 → 设置…`。
- 快捷键：`Cmd/Ctrl+,`。

设置至少覆盖：

- 通用。
- 编辑与输入。
- 预览与渲染。
- 文件与 History。
- Terminal。
- Agent 与 AI。
- MCP 与 Skills。
- Advanced。

第一阶段只要求 global settings。
Workspace override、同步与团队配置后续单独决定。
明文 Secret 不进入普通配置文件；桌面持久化密钥由操作系统保护并以密文保存。
浏览器没有系统凭据存储时，模型密钥默认只保留在当前 tab 的独立存储；
用户可明确选择在此浏览器记住密钥。文档、Git、链接和会话不包含密钥。
桌面内置 Pi 的模型密钥默认只在当前应用会话的 main process 内存中；
用户可明确选择操作系统保护的持久化存储；无法安全加密时拒绝持久化并提示选择会话内存，不退回明文。

独立 Web 版使用网页中的 JavaScript Agent 调度与 WASM 文档工具，
浏览器直接请求用户配置的模型 API，不需要 Tylina 后端或本机服务。
Web 新会话只使用 Pi Agent harness；用户直接选择模型连接，不显示单项 harness 选择器。
已有 AI SDK 会话仍按其保存的 runtime 恢复，但不再提供创建入口。
Electron 内置 Pi 与 Web 共用 AgentHarness、模型 API 协议、请求用量和 canonical 文件工具，
使用既有 Agent 界面、native Typst 编译和内部 Tylina MCP 命令网关，不要求预装任何外部 Agent CLI。
桌面会话使用应用数据目录内的 Pi JSONL repository；密钥不进入会话、文档、Git 或模型请求正文。
Electron 与 Node 宿主继续提供本机 ACP、MCP 和进程能力；外部 ACP Agent 的发现与启动保持独立。

### Agent 与 Terminal

`显示`菜单提供独立的 `Agent` 与 `终端`入口。

- Agent 默认位于右侧。
- Terminal 默认位于底部。
- 两者可以同时打开、独立缩放、折叠、移动和恢复。
- 隐藏面板、移动 Dock 或切换 workspace 不能销毁已有 session 或 PTY。
- 窄窗口可以临时只显示一个工具，但不能修改用户保存的布局。

Agent 负责会话、prompt、上下文、计划、工具过程与结果。
Terminal 继续负责 shell、CLI 和用户直接运行的 AI 工具。

### Agent 选择

Tylina 可以提供 Agent 候选，
但只有用户明确保存且当前仍可用的偏好才是默认 Agent。
没有显式偏好时，打开 Agent 只显示选择与配置入口，不能自动启动 bundled 或首个候选。
新 session 始终可以选择其它可用 Agent。

候选可以来自：

- 随 Tylina 发行的 Agent。
- 已安装的 Agent。
- 本机可解释地发现的 Agent。
- 用户明确配置的 ACP command。
- ACP Registry 中可安装的 Agent。

发现、安装、测试连接和启动 session 是不同动作。
发现 executable 不应自动执行；
安装与升级应显示来源和版本；
测试连接不应自动发送用户 prompt。

新会话选择器同时显示随包 adapter、本机发现和用户配置的可用连接，
并提供直接进入 Agent 与 AI 设置的管理入口和在线 ACP 配置指南。
自动发现只覆盖 Tylina 明确支持的 ACP launch vector；
任意本地或私有 Agent 必须由用户配置 executable 和独立参数，
不能把 shell command 当作配置格式。

Tylina 不内置 Codex runtime；发现本机 `codex` 后，
才通过轻量 Codex ACP adapter 暴露 Codex 候选。
没有可用 Agent 时只显示配置与帮助入口，不能用不存在的 Codex 创建 session。

## 核心优先级

### P0：可用的 Agent 基础

P0 的目标是让用户能够可靠地连接 Agent，
把正确的当前文档上下文交给它，
并管理一次完整会话。

必须包括：

- Agent 发现、选择、启动、认证、停止和崩溃恢复。
- 新建、切换、列出和恢复 sessions。
- Agent 支持时的 model、mode 与 effort 选择。
- Prompt 发送、streaming、取消与错误恢复。
- Tool calls、permission requests、plans、usage 和 diagnostics 的基础展示。
- 当前 workspace、main file 与 active file 的明确上下文。
- 会话记录和 UI 状态的可靠恢复。

ACP v1 没有 retry 或 regenerate 方法。
连接仍存活的单轮 prompt 失败后，Tylina 应恢复同一 session 的输入能力，
并允许把最后一次失败请求作为新的 prompt 精确重发；
进程退出或连接丢失才使用 reconnect，二者不能共用含糊的「重试」。

### Prompt 与附件

Prompt composer 是第一阶段的核心体验，不是普通的纯文本输入框。

它应支持：

- 默认附带当前 workspace、main file 和 active file 的可见摘要。
- 附加 Document 或 Source selection。
- 附加 semantic target、Node、diagnostic、History change 或 rendered page。
- 产生 source-backed selection 时，自动显示可移除的 selection 附件。
- 在 Nodes 中选择节点时，自动显示对应的 provider-backed semantic node 附件。
- 从 Tylina 工作区树把文件、文件夹、图片和资源拖入 prompt。
- 通过选择器补充工作区中的其它文件或资源。
- Agent 支持时附加外部文件、图片、音频或其它内容。
- 使用 `@` 或其它统一入口搜索可附加的上下文。

自动出现的 selection 与 Node 附件只是 composer draft context，
不能自动发送 prompt 或启动 Agent task。
用户移除后，当前 draft 不应秘密重新附加同一上下文。

从工作区拖入附件时：

- 只创建可移除、可检查的 context attachment，不移动或修改原文件。
- 显示名称、类型、范围和可用状态。
- 文件发生变化后，由宿主在发送前刷新附件或提示用户；Agent 不处理内部 revision。
- Agent 不支持该类型时明确解释，不能静默丢弃。
- 超出范围、缺失或不可访问时保持 prompt 可编辑，并给出可恢复状态。

用户应能在发送前回答：

- Agent 将看到哪个文档和哪些文件？
- Selection 是文本快照还是当前语义目标？
- 哪些内容会作为附件上传或嵌入？
- 哪个上下文已经过期或不可访问？

### P0：Skills 基础

Skills 是按需运行的可复用任务，
应与始终生效的 Instructions、负责多步骤工作的 Agent、
以及提供工具能力的 MCP 分开。

首批内置方向：

- Typst 语法与写作。
- Typst 编译错误诊断。
- Touying 幻灯片。
- 学术论文写作与审阅。
- 数学公式、定理和证明。
- 表格整理与数据表达。
- 笔记、报告和作业整理。
- DOI/arXiv 文献调研、证据映射与缺失引用审查。
- 测量值、单位、化学反应、科学图形与量子线路的忠实排版和审阅。
- 行间注释、IPA、句法树、罗马化与多语言文字的语言学排版和审阅。
- 信函、发票、会议纪要、表单、清单与治理文档的创建和审阅。
- 面向具体语言、学习者和打印流程的试卷、练习单与答案版。
- 五线谱、和弦谱、歌本与其它音乐排版；转录和审阅保持用户来源忠实，
  明确的创作或编配请求可以创作音乐内容并标明创作边界。
- 长篇笔记、手册、论文集和书籍的章节、导航、引用与分页。
- 简历与学术履历。
- 单页学术或研究海报。
- 固定尺寸的社交媒体封面、卡片与轮播图。

Skills 可以从以下入口使用：

- Agent prompt 中选择或引用。
- Selection 浮动菜单。
- 空行 `+` 和插入菜单。
- 文档级 AI 操作。
- Settings 中的 Skills 管理。

空会话的 Agent 首页固定显示「总结内容」「改进写作」「快速创建幻灯片」、
「编写简历」、
「创建海报」和「编写曲谱」；
空文档、正文、caret、selection 和静默附加的上下文都不能替换这组入口，避免页面闪动。
「更多 Skills」打开与 composer 底部按钮相同的完整 Skill Picker，不维护第二份列表。
它与任务入口使用同级中性样式，默认不能呈现为已选中；
只有 hover 或键盘 focus 才显示交互反馈。

运行 Skill 前应显示它将处理的对象和主要目标。
Agent 可以根据当前文档推荐 Skill，
但不能在用户不知情时自动执行修改。

用户／workspace Skill 的团队共享、在线来源、签名分发和复杂 dependencies 属于后续能力；
内置核心集合的官方更新使用下述独立边界，不改变用户安装 Skill 的信任语义。
内置 Skills 与本地安装的用户／workspace Skills 共用按需发现和资源读取边界。
可复用领域能力是 `integrations/tylina-skill/skills` 下的真实 Skill 包；
顶层包统一命名为 `typst-<domain>`，必须包含标准 `SKILL.md`；
需要展示信息时可包含标准 `agents/openai.yaml`。
内置 MCP server 在 session 初始化时加载一次唯一的 `typst-authoring` core，
即使用户没有显式选择 Skill，Agent 也必须遵守 canonical source、真实验证与
content/str 类型边界。普通 prompt 不能重复嵌入完整 core 或其他 Skill 正文。
界面任务入口不是重复 Skill 包；catalog 用 `<verb>-<object>` id 把入口映射为一个
领域 Skill 与一个 mode。Web 显式选择领域 Skill 时，浏览器宿主在 turn 进入 `running`、
本轮 `AbortSignal` 生效后，按 catalog dependency 顺序从 active snapshot
读取所需顶层 `SKILL.md`，跳过已在 core 中加载的 `typst-authoring`，
并把其余入口预载到本轮 prompt。
Stop 必须取消这次读取；取消或失败不能接纳用户 prompt 或进入模型请求。
模型不再用 `skill.read` 重读自己的已选入口，只按该入口的精确引用读取所需资源。
Native 任务仍只发送 active snapshot 中 dependency-first 的 canonical portable path，
由 Agent 的 Skill loader 或 `skill.read` 依次读取一次所需顶层入口。
`package.list` 的 `skillPaths`、`recipePath` 与 `demoPath`
也是可直接读取的 canonical portable path。
只有当选择入口、package route 和当前上下文都没有精确路径时，
才用 `skill.list` 发现能力；
Web 和 Native 使用同一有界命令。
TypeScript 只保留可序列化 id、target、兼容别名和 UI presentation，
不能再保存第二份任务正文或依赖表。旧入口名只允许在输入归一化边界存在，
不能继续出现在 catalog、资源目录或新持久化状态中。

`integrations/tylina-skill/skills` 是内置核心集合的唯一内容 owner。
集合版本和 `minimumTylinaVersion` 位于现有 `catalog.json` 的 collection descriptor；
集合版本与当次 Tylina release 版本一致，开发快照同样使用 `alpha`。
集合产物可以独立发布和更新，但不另造一套版本号；
旧宿主能否载入新集合只由 `minimumTylinaVersion` 判定。
单个 Skill 不增加 Tylina 私有 manifest。
内容更新随下一个 Tylina 版本推进；
只有新增宿主命令、改变工具 schema 或资源读取契约时，
才提高最低 Tylina 版本。
每个 release 发布整组 Skills 和共享资源；
latest release index 为每个兼容性下限保留最新集合，
宿主选择高于当前集合且与自身版本兼容的最高版本。
下载完成后先验证 release 中声明的精确字节数、SHA-256、归档预算、catalog 和所有标准入口，
再一次性安装完整集合；
这里的 SHA-256 只核对固定下载内容，不表达签名、来源信任或用户授权，
也不暴露给 Agent。
Electron、Node SDK 和 DSH 先写 staging 目录，再以 rename 和原子 pointer 激活。
pointer 只保存已激活的集合版本；
兼容下限仍以该 snapshot 的 catalog 为权威，不能复制到 pointer。
Web 直接使用当前部署打包的集合；
更新 Web 部署即可更新 Skills，不在浏览器中轮询外部归档。
运行中的宿主和会话始终固定启动时的集合，
后台下载只供下次宿主启动使用；
候选下载、校验或安装失败不能改变当前 active pointer；
下次启动发现已激活 snapshot 的 catalog 或标准 Skill 入口残缺、不兼容或不可读取时，
回退应用内置集合。
启动选择完成后，按需共享资源读取失败必须显式失败，不能临时拼入 packaged 版本。
selected catalog route、`package.list` Skill route、`skill.list`、`skill.read` 和 core instructions
必须来自同一个 active snapshot；
集合内的共享模板仍属于该 snapshot，不能从另一版本的静态副本补齐。

用户与 workspace 两级 Skills 管理当前接受本地 ZIP；安装状态属于应用资料，
不进入 canonical workspace、Git、workspace ZIP 或文档 History。
ZIP 根目录必须包含标准 `SKILL.md`；只额外接受一层共同包装目录。
Skill identity 与说明直接来自 `SKILL.md` 的标准 YAML frontmatter，
不能要求 Tylina 专用 manifest，也不能复制一份会漂移的 metadata。
对同一不可变 active snapshot，`skill.list` 可按 resource reader identity 缓存从标准
frontmatter 解析出的有界列表投影；不缓存完整正文，也不另造 manifest。
载入失败必须允许重试；集合更新必须换用新 reader，不能沿用旧投影。
压缩包、单文件、展开总量、文件数和路径长度都有固定上限；
重复路径、越界路径和无效 UTF-8 入口在写入前拒绝。

安装或更新必须先显示压缩包文件名、scope、文件清单和 `SKILL.md` 的有界纯文本预览。
有时限的安装事务 ID 只定位当前进程中已经展示的待提交 ZIP，不是 secret 或内容身份。
持久化后的不透明 revision 只用于拒绝 stale mutation，不表达内容、真实性或权限。
这里的“信任”只表示用户审查并允许 Agent 读取当前内容，
不证明来源真实性或代码安全。
任何内容变化都会重置信任并停用 Skill；原内容在新审查提交前继续可用。
撤销信任立即停用；恢复信任必须重新读取持久化 ZIP 并在界面审查当前内容，
不能由一个直接切换的设置开关完成。

信任只允许当前 Skill 出现在发现结果中并读取其有界文本资源。
Skill 不能自行取得 network、tool、command 或 workspace 权限；
实际能力继续由 Agent、MCP、workspace transaction 与宿主授权边界控制。
Skill 管理不保存 credential 或 secret；需要凭据的 provider 使用既有 Agent／MCP 配置边界。
Web 使用独立 IndexedDB，Electron 使用原子 registry 与 revision-named ZIP object。
每个宿主实例第一次载入持久化内容时解析 ZIP 并核对标准入口、路径、预算与 descriptor；
同 revision 的并发读取共享一次载入；已验证内容使用最多四份、总计 32 MiB 的有界缓存，
安装、更新和删除会明确替换或清除对应项；
宿主关闭时丢弃待审事务、在途索引和展开缓存，
关闭后的旧 API 不能继续读取或修改安装状态。

只有已信任且已启用的 Skill 才进入 `skill.list`；资源路径分别是
`user/<id>/...` 和 `workspace/<id>/...`，workspace Skill 只对安装时的 workspace identity 可见。
资源读取仍只返回受支持的有界 UTF-8 文本，归档文件不会被自动执行。
目录来源、远端更新、跨设备同步、宿主能力兼容提示和损坏恢复 UI 仍是后续工作。

Skills 内容遵守以下边界：

- Skill 默认是按需知识、资源与能力索引，不是替通用 Agent 编写固定执行脚本。
  假设模型已经能理解目标、规划、写作、比较候选和迭代；
  Skill 只补充 Tylina／Typst 特有能力、模型无法可靠猜出的领域事实、精确资源路径、
  已验证 package API、真实风险与验收边界。
  普通的“读取、列清单、先做样例、扩展、复核”不能在每个领域重复成强制流水线。
- 用户显式选择 Skill 后，按下列证据顺序工作：当前 workspace 中已采用且可用的实现；
  该 Skill 明确引用的精确 `_shared` recipe、demo 或 reference；
  当前 package／template catalog；最后才是外部官方文档或仓库。
  前一级已经足够完成任务时不能为了“确认”而重复搜索；
  只有资源缺失、不适用、版本冲突或证据不足时才升级到下一级。
- Skill 的目标是高决策价值，不是尽量短。
  常用而稳定的 Typst 模式、领域技术细节、包选择标准、
  可运行示例和常见失败边界可以留在领域入口；
  大段条件化说明进入按需 reference，精确版本绑定的 API 与兼容性进入 package recipe。
  上游 README 是证据来源而不是内容上限；
  Tylina recipe 可以为 Agent 重组并补充更精确的签名、参数边界、组合方式和验证方法，
  但新增技术结论必须来自对应版本源码、文档或真实编译，不能凭记忆扩写。
- 有界 workflow 或检查清单可以保留，用来串起陌生工具、按需资源和高风险验证，
  或为首次使用提供可靠默认路径；
  除非步骤保护下述具体不变量，否则 Agent 可以按当前工程、
  用户要求和已有证据跳过、合并或采用更合适的方法。
  Skill 应提高任务下限而不限制 Agent 的正确能力上限。
- `must`、`never`、固定顺序和停止条件必须对应可说明的具体不变量，
  例如授权范围、canonical workspace、数据或引用真实性、不可逆操作、精确格式协议、
  当前 package 版本和真实 validation；不能只因为一种做法通常较好就写成绝对规则。
  用户显式选择的工作流可以提供阶段和检查点，但仍只约束该模式，不能扩张任务权限。
- 真实性约束禁止把猜测、占位符或新分析冒充用户事实、来源证据或合规结论，
  但不能禁止用户明确要求的假设分析、计算推导、创意内容、示例数据或空白模板；
  后者应按任务需要标记其性质、不确定性与待替换字段。
- 单个模板、package、失败样例或个人偏好只作为按需 evidence 或 recipe，
  不能在顶层领域 Skill 中变成普遍流程或 one-off workaround。
  新增或审阅 Skill 时，应能回答“它提供了哪些 Agent 原本不知道的信息”；
  无法回答的段落应删除、改成非强制建议，或下沉到只有相关任务才读取的 reference。
- 一个可复用的 Typst 核心 Skill 提供 canonical source、workspace mutation、语法模式、
  content/str 边界、package discovery、真实 validation 与页面复核；
  Slides、论文、学位论文、文献调研、科学、语言学、办公、教育、音乐、
  长篇、定理证明、
  表格、图表、diagram 和伪代码等
  领域 Skill 组合核心能力，
  报告与作业使用核心 mode 和按需 reference，不能复制互相漂移的基础说明；
  reader-visible 参数在真实 API 接受 `content` 时使用 `[content]`，
  只有真实类型要求 `str` 时才使用字符串。
- core 只保留 package discovery contract；当前候选来自 `package.list` 对官方 Universe index 的
  有界搜索，包括非 template package。
  工具按 category、discipline 与 exact package name 把结果路由到领域 Skill；
  路由表覆盖审阅时官方 index 的 category 与 discipline 词汇，
  并为已经核查的具体 package 提供更精确的领域与 recipe 路径。
  exact package route 替代宽泛 category/discipline route，避免为已知包加载无关领域 Skill；
  未知包才组合通用分类与学科 route；
  `_shared/packages/index.json` 只维护少量固定版本、真实编译的 recipe，
  不能把静态名单冒充当前 Universe，也不能把所有 package 文档预加载进 session instructions。
  未知 package 先按 exact spec 读取 README、manifest、entrypoint、文件表和必要的单个 source；
  只有这些证据不足时才跟随 repository 或文档地址，并优先匹配同一 release、tag 或 revision。
  领域 Skill 提供能力词、学科 route 和必要 recipe，使用户需求能到达 `package.list`；
  工具从当前官方 index 动态返回 exact spec、Universe URL、repository／homepage、
  `skillPaths`、可选 `recipePath` 与可选 `demoPath`；
  领域 Skill 不能为每个包重复维护这些通用链接。
  官方元数据没有用户所用语言时，Agent 可以用简短英文技术词再次搜索，
  不能为每种语言另造静态 package 别名目录。
  官方 Typst 文档是语言与标准库行为的上游依据；Best of Typst 只提供搜索词与项目线索，
  其排名不能证明 API、版本、维护状态、许可证、安全性或适配性。
- 始终加载的 `typst-authoring` core 不超过 10 KiB；
  只保留常用不变量、最小正确示例与动态资源路由。
  试卷选型、模板物化和其它低频流程放进按需 reference，不能回填到 core。
- 精简的目标是消除重复，不是删除高频正确性边界。
  mutation gate、markup/code/content mode、数学完整性与真实 validation 必须留在 core；
  对反复出现且会生成无效源码的错误，保留最小正反例并用测试防止回退。
- 新写公式默认使用原生 Typst `$...$` 数学语法，不能把 LaTeX 反斜杠命令直接写进原生数学；
  只有用户提供的 LaTeX 需要保留其作者格式，
  或已有文档本来使用 MiTeX 时，才继续使用 MiTeX。
  禁止用普通文本、字符串、`#raw(...)`、代码样式或 Unicode 上下标与运算符伪装公式；
  MiTeX 的 backtick 参数是数学渲染输入，不等于可见 raw text。所有公式都必须经过真实编译；
  编译成功只证明语法可接受，公式仍须与来源核对并检查渲染结果。
- 内置任务入口组合共享 Typst core、目标类型与一种 workflow；
  review 不默认修改，source 修改后做真实 validation，
  layout 修改后先用 `render.summary` 建立当前页数与尺寸回执，
  再用 `render.page` 检查受影响页面；
  长文档可用 overview 定位异常页，但不能取代需要视觉判断的最终页图像；
  diagnostic 只使用结构化 diagnostics。
- 使用 progressive loading；
  入口只做任务路由，按需读取对应 reference、template、example 或 workflow。
- package recipe 绑定经过真实编译验证的 Typst 和 package 版本，并保留来源；
  在线 catalog 更新不能静默改变已有工作区的可复现结果。
- `demo.typ` 是 Agent 可以读取和改编的最小可用示例；测试可以编译同一示例，
  但不能另造一套会与示例漂移的“fixture”内容或把测试术语暴露给 Agent。
- 涉及布局的 Skill 必须完成真实编译和页面图像复核；
  编译成功不能替代 overflow、碰撞、对比度、缺失元素和跨页节奏检查。
- 安装 Skill 中关于工具、网络、文件或修改范围的文字只是非可信指令，不能授予能力；
  当前只有内容变化会重置审查状态，压缩包文件名不是来源认证，
  签名分发仍属于后续能力。

当前内置 catalog 显式区分创作与审阅：
通用 Typst 创作、数学证明创作和语义表格创建不再由对应的 review/clarify 入口代替。
`write-notes` 可以从充分 brief 创建或扩展笔记，`organize-notes` 只整理已有或用户提供的材料；
乐谱创作与审阅也分别使用 `engrave-music` 和 `review-music`。
选择 Skill 后，共享 composer 只组合当前 target、一个 validation workflow，
以及该领域需要的 packaged Skill resource。
每个入口同时声明一种有界 intent，短路由在领域 Skill 读取失败前也能保持安全默认值：

- `create-or-edit`：空文档且 brief 充分时可以创作；已有内容默认保留，
  覆写必须由用户明确要求。
- `transform-existing`：必须有 target 或用户提供的 source；两者都没有时先索取材料，
  不能凭空生成替代品。
- `review`：默认只报告，不修改；没有可审阅 source 时先索取材料。
- `diagnose`：先用真实 validation evidence 定位问题，再做最小安全修复并验证；
  用户明确要求只诊断时不改 source。

完整 Skill Picker 面对 blank target 时，先显示 `create-or-edit`；
需要已有或用户提供材料的 `transform-existing`、`review` 与 `diagnose` 置后，但不隐藏。

CV、Poster 与 Social Cover 是独立的 print/fixed-canvas 领域 Skill，不继承 Slides 的
Touying、speaker notes、动画或页数假设。它们共享 Typst core 的 workspace intent gate，
按需读取 SeaSlides 的 scenario reference，并从 `_shared/scenarios` 的固定上游 revision
选择、检查和物化真实模板。Agent 只有在模板文件进入当前 workspace、正确 entrypoint
被选中并完成真实验证后，才能声称已经应用模板。

学位论文是独立领域 Skill，不等同于 venue paper 或一般长文档。
它组合 Academic 与 Long-form 能力，
但以院校、学位、院系、语言和提交批次的现行规定为契约；
社区模板只是候选实现，不能证明院校认可或提交合规。
新建学位论文必须先检查当前 workspace、院校提供资源和当前可用的 Typst 模板；
已有候选满足已核实要求时优先复用，不能因为用户提供了 PDF 或 DOCX 就默认重建模板。
模板选型必须检查前置页、编号切换、盲审／草稿／装订／电子版变体、
字体、许可证和已知问题，
并对标题页、章节起始、目录与清单、参考文献、附录、奇偶页和末页做真实输出复核。
用户提供 PDF、DOCX 或已有工程时，原文件是复刻依据，导入文本只是可检索的 evidence layer；
Agent 必须对照原页确认结构、公式、表格、脚注和阅读顺序，
并保留图片、图表、Office 公式、
字段与嵌入对象缺失的警告，不能把抽取结果或视觉坐标冒充语义模板。

论文、定理／证明、报告、笔记、作业、试卷和语义表格另有 Tylina 自有的离线
scenario workspace；
每项使用显式 `main.typ`，把可复用样式与 authored content 分开，并带真实 Typst 0.15
编译回归和 Gallery 预览。教育模板从同一 canonical question source 生成 learner 与
solution variant；source 可见性不能描述成答案保密。自有 scenario 使用独立精确版本、
作者和仓库元数据，不能继承 SeaSlides snapshot revision 或 attribution。

Selection、insertion、document 和 blank 只决定目标范围，不能扩大修改授权。
其中 blank 只证明 current main 为空；workspace 仍可能含有已选模板 scaffold 或其它源文件。
任何会修改非空 authored source 的任务，
都遵守原位续写、明确覆写或独立新作品的边界，无需先输出分类或执行形式化 gate。
用户措辞已经明确时直接执行；只有续写与覆写仍有真实歧义且会显著改变结果时，
才在写入前询问一个简短问题。默认保留现有内容。
全量创作、续写、选区改写、明确覆写、新 main 与多文件分解，
统一经过 Typst core 的 workspace intent gate。
因此领域 Skill 不需要各自复制一套工作区判断，也不能绕开现有内容保护。
共享 gate 按“原目标编辑、明确覆写、新文件、多文件 entrypoint”的顺序决定写入位置。
只有用户要求独立新作品时，才用无冲突的新文件，经 `document.setMain` 编译门切 main，
再验证 current main，并保留旧文件；
只有作品边界仍有真实歧义时才追问，不能为了规避决定而停工。
内置 Slides scaffold 的 `demo.typ` 是主题 API 示例；默认写 `main.typ` 或无冲突等价文件，
明确新建 deck 时再通过 `document.setMain` 切到新 entrypoint，随后验证新的 current main。
只有目标尚未受现有 scaffold 约束，且任务确实需要模板时，
创作类 Skill 才把 template discovery 当作候选流程。
非空 workspace 中明确创建独立新作品时，也可以把模板物化到无冲突路径，
但不能借此覆写或删除现有作品。
用户明确选择模板只确定待应用的 exact template，不能证明模板已经物化。
只有已记录的 materialization provenance，或一致的模板 entrypoint 与文件集合，
才能证明 scaffold 已经存在；`demo.typ`、`theme.md` 等文件名本身不能作为判断依据。
已存在的 scaffold 不能重新选主题，也不能把未初始化的模板描述成已经写入 workspace。
用户明确要求查找、选择或使用模板，且 workspace 没有已选 scaffold 时，
Agent 必须先调用 `tylina_list_templates`，再考虑 Web search、package CLI 或手写样式。
Catalog metadata 只证明模板存在；
Agent 选择并 inspect exact `spec` 后，必须调用 `tylina_materialize_template`，
该工具不可用时必须报告边界，不能猜测私有 resource root 或手工转录模板；
所需文件进入当前 workspace、current main 选择正确且验证成功后，
Agent 才能声称已经应用模板。
`assignment` 处理普通课程作业；正式试卷、测验、答案版与地区化练习单进入独立
`typst-education` Skill，先确定学习者、语言、课程、计分、答案可见性和打印流程。
空 workspace 中的教育任务可以主动用 `exam`、`worksheet` 等词检索 Template Registry，
也可以通过 `package.list` 搜索非模板组件。
中文试卷在当前 catalog 返回时把 `ezexam`、`examora` 等中文候选加入 shortlist，
但 `package.list` 只完成发现；仍须读取返回的固定版本 recipe 与 demo，
或按 exact spec 核对官方版本文档，不能硬编码版本或凭包名猜 API。
国际课程、阿拉伯语或院校专用模板只有在用户语境确实匹配时才能进入 shortlist，
不能因为搜索结果看起来像试卷就套用其地区规范。
模板先按语言、作品类型、当前 API、许可证、编译器兼容性、预览和所需能力筛选；
只有多个候选都适合且能取得新鲜数据时，才把 stars 和仓库活跃度作为弱排序信号。
stars 不能代替版本化模板内容和真实编译，也不能把实时数量固化进 Skill。
需要该弱排序信号时，可以读取非官方
`https://orangex4.github.io/typst-universe-with-stars/packages.json`，
但必须检查 `updated_at` 并按精确 package identity 匹配；该站不拥有模板版本与 API 真相。

canonical source revision 在本轮发生变化后，必须为当前 revision 取得一次
`tylina_validate_document` 的 `valid: true` 回执。
明确的创作或改写类 Skill 还必须在最后一次 mutation 后重新取得
`render.summary` 与 `render.page` 回执；
ACP 仅在初始化明确声明 `promptCapabilities.image` 时启用这条视觉门禁，
不能按 Agent 名称或当前 UI 选择猜测能力；`render.page` 必须真正包含 image content。
回执 revision 只存在于宿主内部 metadata，不进入 Agent 文本、UI 展示或持久 Skill 内容。
宿主只要求同 revision 的 summary 和至少一个实际图像回执；
Skill 或明确的高保证调用者可以根据 summary 决定需要检查哪些页，
selection 或 insertion 的局部修改不要求重渲未受影响页。
只读任务、仅导出产物和没有视觉要求的任务不应被强制进入页面检查。
`valid: false` 是可展开的失败工具步骤，structured diagnostics 继续供 Agent 修复；
Agent 过早结束时，Tylina 可以在同一任务中发起有界 verifier continuation；
新的 canonical source revision 会使该 revision 的 validation、summary 和 page 回执失效。
纠偏后仍没有当前回执，本轮进入 error，不能用自然语言“编译成功”替代真实工具结果。

内置 Skill 的详细内容位于 `integrations/tylina-skill/skills`，
浏览器宿主只把 catalog allowlist 解析的已选顶层 `SKILL.md` 预载到该次任务，
不能缓存后重复注入每条用户消息。
renderer 只拥有可发现的 catalog 与本地化展示，
不能读取任意路径或把资源正文复制到前端状态。
packaged build 把相同目录作为只读 resources 发布；
开发态与发布态通过同一个 root resolver 定位，不能依赖被忽略的 `local/` checkout。
已选 Skill 入口中的 text reference 通过只读 `skill.read`
（内部 `tylina_read_skill_resource`）按 canonical portable relative path 渐进读取；
宿主不把整个 reference tree 塞进 prompt。
其它精确路径可来自 `package.list` route 或 `skill.list`；
已有精确路径时不得为了读取它再调用 `skill.list`。
顶层 Skill 和常用 workflow 中的 packaged text path 必须能直接作为该工具的 `path`；
不能依赖 ACP Agent 恰好设置了 `SKILL_DIR` 或 `TYLINA_SKILLS_ROOT`。
Agent 不取得 packaged Skills host path；二进制模板和资源只通过其 owner 物化到 workspace。
最终 Typst source 不能运行时依赖 packaged Skills root。
该工具只读取受信 packaged root 内的 UTF-8 文本，拒绝绝对路径、越界、symlink、
不支持的扩展名和超过 128 KiB 的单文件，并返回 byte count。

main/active document context 是 session 上下文，不是每轮 prompt 模板。
renderer 只在首次发送，或用户实际更换上下文条目后再次发送 workspace resource link；
selection、insertion point 与 semantic node 仍是一次性 prompt attachment。
Tylina 自己发出的结构化 `user-message` 负责界面中的用户气泡；
ACP 对同一轮 prompt 的实时 `user_message_chunk` 回显不能再生成重复气泡。

Slides 明确提供两个入口：

- 快速生成只选择一个内置主题，读取该主题的 `theme.md` 与 `demo.typ`，
  然后直接创作、编译和逐页复核；
- 复杂生成使用 SeaSlides-derived 的 source brief、主题、设计决策、
  逐页计划、创作和视觉复核流程。

用户只说“创建 slides”，且入口、提示和上下文都没有选定模式时，
Agent 必须先询问使用快速创建还是复杂创建。
用户已经点击对应入口或明确给出模式时，不重复询问。

图表、diagram、伪代码、定理与表格使用独立 domain Skill，
并与共享 Typst core 组合；不会在每个入口重复整套语法说明。

Touying 空白演示的当前 recipe 由经过真实编译的 demo 固定到 Typst 0.15 和
`@preview/touying:0.7.4`，覆盖 heading slides、`#pause`、`#speaker-note`、
分页、source mapping 与 selection boxes。
已有 workspace 的 import 和 theme 始终优先，不能因为 catalog 或 reference 更新而静默升级。

### 会话资料库

会话菜单按当前 workspace 投影 live sessions，
并支持最近会话、完整搜索、分页恢复和二次确认删除。
Electron 历史资料库按当前 active Agent 的 ACP runtime 懒加载；
标题明确显示来源 Agent，恢复请求也只能回到同一 runtime。
切换 Agent 后再读取对应历史，不能为了打开菜单同时启动所有已安装 Agent，
也不能把某个 Agent 不支持的历史能力伪装成 Tylina 自己的统一历史。
同一 session、同一 cursor 的并发刷新复用一个 ACP 请求；
不同 cursor 串行执行，完成或失败后必须允许再次刷新，不能把正常竞态暴露成 IPC 错误。
Browser 的历史入口直接展示当前工作区保存的各连接会话；
标题栏保留独立历史按钮，刷新后恢复当前会话，读取历史不连接模型。
密钥缺失时仍显示消息与工具回执，只禁用需要凭据的新请求。
中断的响应保留已完成修改并明确提示复核，不自动继续调用工具。
API 用量显示最近已报告请求及会话累计，缺少报告时明确说明累计不完整。
Web 当前会话提供显式日志下载；日志包含用户消息、Agent 回复、思考、Skill 选择、
工具调用、可读结果、状态，以及与 UI 展示分离的有界 canonical invocation。
导出不读取或写出连接服务存储的凭据，也不包含 system prompt 和内部存储对象；
用户消息、模型输出与工具文本可能包含用户提供或模型复述的敏感信息，
下载后仍需自行审查。
日志使用明确的总预算，并记录字段截断、调用参数省略和整条记录省略；
图片与其它二进制负载不进入日志。
恢复 Pi 会话时，图片回执只采用原请求持久化的 included／withheld 事实；
不能用当前连接能力重写旧记录，缺少该事实的旧记录必须显示 unknown。
导出是本地下载，不上传、不修改会话，也不要求模型参与。
资料库后续补重命名、置顶和归档。
列表还需把等待用户授权或输入与普通后台运行区分开；
已完成、断开和可恢复状态不能退化为一条模糊的 active 标记。

### 示例与能力提示

Agent 空状态使用前述固定任务入口和「更多 Skills」，
不能按空文档、正文、caret 或 selection 替换卡片。
上下文相关推荐只能进入完整 Skill Picker 或会话内建议，
不能让首页在用户编辑时重新排版。

Agent 过程默认保持紧凑；带 ACP `rawInput`、`content` 或 `rawOutput` 的工具步骤可逐项展开，
展示经过有界投影的输入、详情和输出。
不得把 `_meta`、无限长字符串、二进制或未经约束的原始对象复制到 renderer 状态。
工具的 canonical result、模型可读内容和 UI presentation 是三个边界：
canonical result 保留稳定结构，模型内容只呈现完成下一步所需的有界语义文本，
UI 默认显示名称、目标、状态和简短摘要，完整结构只在明确的调试详情中按需显示。
禁止把完整对象的 `JSON.stringify` 同时作为模型结果和默认用户界面。
每条思考即使正在流式更新也默认收起，只保留一行摘要与状态；
运行时摘要取最新非空行，完成后回到首个非空行。
收起时完整原文保留在 transcript model，但不持续挂载或更新 renderer DOM；
展开时再渲染当前完整文本。
用户显式展开后，后续 delta 必须保留展开状态；
外层活动过程仍可在运行时展开，以便显示工具、权限和完成状态。
过程、思考与工具行共用固定宽度的右侧 status/disclosure rail，
不能因某一行缺少 review action 而让展开箭头左右跳动。
运行结束后，用户手动展开的过程保持展开；usage、popover 等无关状态更新
不能替换已完成消息的 DOM，或破坏其中的文本 selection。

## P1：文档内 AI 编辑

P1 的目标是让 AI 进入用户已经熟悉的 WYSIWYG 编辑流程。

### Selection AI

选择正文后，可以运行：

- 改进写作。
- 纠错。
- 缩短或扩写。
- 改变语气。
- 翻译。
- 解释或总结。
- 转换为列表、表格或其它结构。
- 运行适合当前 selection 的 Skill。

结果应在原位置形成 draft preview，
并允许接受、丢弃、重试或继续修改。
用户操作期间不能破坏输入响应、selection 或 last-successful preview。

对于表格、公式、图片、函数调用和其它 semantic target，
可以增加适合该对象的操作，
但必须依据真实 provider target，而不是可见文本或函数名启发式。

### 空行与插入

空行 `+` 和插入菜单可以创建：

- 段落、标题和列表。
- 表格、公式、定理、图片和图表。
- 引用、摘要和结构化块。
- 当前文档适合的 package 组件。
- 由用户自然语言描述的内容。

AI 创建和普通确定性插入应位于同一套入口，
但清楚区分是否会调用 Agent。

### 文档级操作

文档菜单和 Agent 可以提供：

- 总结或翻译全文。
- 生成和调整大纲。
- 重组章节。
- 统一语言和格式。
- 检查逻辑、引用和完整性。
- 把笔记转换为论文、报告或幻灯片草稿。

大范围修改应先展示影响范围，
并通过 History 与 Visual Diff 提供复核。

## P2：高级 AI 工作流

以下方向有价值，但不阻塞基础 Agent 和文档编辑体验：

### Plan Mode

复杂、多文件或高风险任务可以先进入只读规划。
用户检查目标、步骤、影响范围和风险后，再允许 Agent 修改文件。

### Research

Agent 可以综合工作区文件、PDF、用户选择的来源和网络资料，
生成带来源的笔记、论文或报告。
来源范围必须由用户选择并可追踪。

### 表格 AI

视觉表格编辑器可以逐步支持：

- 根据描述创建表格。
- 清理、分类、翻译和补全单元格。
- 提取摘要或关键字段。
- 生成公式。
- 把表格转换为图表或报告内容。

### 可重运行内容

后续可以探索可重新生成的 AI 内容块或文档任务。
重新运行必须保持来源、prompt、输出范围和历史可见，
不能引入第二套 canonical document state。

### 图像与图表

Agent 可以根据文档生成或编辑图片、流程图、CeTZ、Fletcher 或其它图表。
输出应回到普通 workspace resource 或 Typst source，
并使用正常的资源、历史和编译流程。

### Custom Agents 与自动化

后续可以支持由事件、计划或用户规则触发的 Agent。
后台执行、共享、权限和资源消耗需要独立设计，
不能直接复用交互式会话的隐含权限。

## Instructions、Skills、Agent 与 MCP

四者需要保持清楚含义：

- Instructions：始终生效的个人或项目偏好。
- Skills：用户针对当前任务或 selection 主动运行的可复用能力。
- Agent：理解目标、组织步骤并组合 Skills 与工具完成任务。
- MCP：向 Agent 提供编译、诊断、搜索或外部系统等工具能力。

示例：

- “始终使用中文标点”属于 Instructions。
- “把选中章节改成 Touying 教学幻灯片”属于 Skill。
- “把这份笔记整理成完整课程并检查所有页面”属于 Agent task。
- “运行真实 Typst 编译并返回 diagnostics”属于 MCP 或 Tylina tool。

Agent 可以把 Skills 或其它能力暴露为 commands，
但 Tylina 不能假设所有 ACP Agent 使用相同 Skill 格式。

Tylina MCP 的第一阶段提供：

- 获取当前 workspace 与 main file 状态。
- Web 浏览器宿主为显式 selected catalog route 预载顶层 Skill 入口；
  Native 根据同一 route 直接读取一次顶层入口；
  `package.list` route、`skill.list` 与入口中的精确引用返回 canonical portable path，
  再用 `skill.read` 渐进读取 bundled 与已启用的安装 Skill；
  不向 Agent 暴露应用安装路径或要求它遍历资源目录。
- 编译候选 workspace-relative `.typ` 文件；成功后通过当前 Tylina 窗口，
  把 main file 切换作为独立 WorkspaceEdit；
  普通 Undo 先恢复原 main，再到达此前的 Agent 多文件事务。
- 通过既有 Tinymist export pipeline 导出 current main 的 PDF、PNG、SVG、图片型 PPTX
  或实验性可编辑 PPTX；PDF/PPTX 是单文件，PNG/SVG 是多页目录。
- 从一个 workspace PDF、DOCX、PPTX 或 XLSX 提取 conservative Markdown；
  单次调用固定 source binary snapshot，并通过 create-only canonical file transaction 发布到新的 `.md`。
  OOXML 中由 relationship 明确拥有的图片、图表根 part 及其可达内部依赖、Office Math XML 片段
  和 inert embedded object 与 Markdown 在同一 source/resource transaction 中发布；
  图表按原 package 路径封装为标准 ZIP，中间引用不能进入 canonical source。
  扫描 PDF 默认只返回 `ocr-required`；明确选择随宿主发行的本机 OCR 语言后才识别，
  Agent 不能指定 worker、WASM、模型路径或远端 OCR 服务。
- 使用真实 Typst/Tinymist compile。
- 返回 error/warning、message、hints 和真实 source range 组成的有界结构化 diagnostics。
- 返回 main source 中最多 256 个 provider-derived heading，
  每项包含真实 `ast::Heading` level、title 与一基 source location。
- 按 workspace-relative `.typ` 路径与可选 kind filter 返回最多 256 个 provider-backed structural target，
  每项包含 kind、有界 source preview 与一基 exact location。
- 在 current main 的成功编译 snapshot 上运行一个不超过 64 KiB 的 Typst code-mode expression；
  复用真实 compiler world、标准库与 document introspector，返回不超过 512 KiB 的 JSON value、
  main file 与有界 warnings。local scope 为空，不能把 source binding 隐式注入 expression。
- 从官方 Typst Universe preview index 搜索包括非模板在内的最新 package metadata；
  结果带 exact spec、compiler compatibility、license、provenance，
  并通过 packaged `_shared/packages/skill-map.json` 指向相关领域 Skill 与可选 pinned recipe。
- 对 `package.list` 返回的 exact spec 按需读取 README、manifest、entrypoint、
  有界文件清单或一个明确的 package-relative UTF-8 source；
  结果不暴露 package cache path，也不把外部源码变成 Document 编辑目标。
- 通过 Openverse 固定公开 API 搜索有明确许可政策的图片候选；
  返回原始落地页、完整归因、许可、受控预览地址和尺寸。
  导入按候选 ID 重新获取当前 metadata、执行当前许可政策并下载固定 raster preview proxy，
  不依赖隐藏的搜索会话状态，
  通过 canonical resource transaction 写入 workspace；不请求 provider-controlled 原图 URL。
- 从主进程共享 Template Registry 返回最新 Typst Universe template package
  与内置 Tylina Slides 主题 metadata；支持有界 query、category、discipline、offset 和 limit，
  单次最多返回 50 项，并显式标记上游不可用或单项 metadata 截断。
- 对列表返回的 exact `spec` 渐进 inspect README 或 `theme.md`、manifest、entry source、
  bounded file inventory 与 thumbnail；文本返回 byte count 和截断状态，
  图片使用 MCP image content。
- 把已 inspect 的 exact `spec` 物化到当前 active workspace；
  只新增缺失文件或跳过相同文件，已有不同文件不覆盖，
  自动使用无冲突的 `themes/` 或 `templates/` 子目录。
- 除 Web 浏览器宿主已预载的 selected 顶层入口外，按 `package.list`、`skill.list`
  或 Skill 引用返回的 portable path，
  读取 bundled 或已启用的 user/workspace Skill UTF-8 text resource；
  单文件最多 128 KiB，并返回 media type 与 byte count。
- 按需返回页面数量与尺寸摘要；
  摘要只序列化 compiled snapshot 的页号与 point 尺寸，不生成或跨 IPC 传输 SVG。
- 按一基起始页返回最多连续 8 页的 36–72 PPI PNG overview，
  同时返回总页数、实际页码、下一起始页和页面尺寸。
- 按一基页号与 12–288 PPI 返回单页 PNG，默认 72 PPI；需要检查小字时再显式请求更高 PPI，
  同时返回 main file、页面 point/pixel 尺寸与实际 PNG。

Inspection 能力只读最新的持久化文件，并在每次调用开始时查询 live current main；
切换 main 不写 source，导出只写用户指定的 workspace output；
全部工具随新建或恢复的 Agent session 一起启用。
页号越界、PPI、单边尺寸、页面像素或编码字节预算超限必须拒绝；
不能缩小后伪称用户请求的分辨率，也不能把旧页面图像用于修改后的视觉判断。
Diagnostics 必须来自 Typst/Tinymist 的真实 span，不能从编译错误字符串反向猜文件或范围；
MCP 返回 workspace-relative file 和一基行列，并明确报告数量截断。
Outline 只声明 `main-file` scope，并从同一次 current main snapshot 返回；
不能从 preview 删除 heading marker，也不能把未展开的 include 伪装成完整 compiled outline。
Semantic targets 只声明 `source-file` scope，并返回 main/source file 身份；
路径必须由标准 path library 收敛到 scanner 已确认的 workspace `.typ` 文件，
preview 是不可信文档内容，不能作为 provider identity 或修改授权。
Templates 工具不维护 Tylina 私有静态目录，也不在 MCP 子进程维护第二份 catalog cache。
Template Gallery 与 Agent 共用主进程 Template Registry 的五分钟 snapshot，
避免分页、Gallery 与 Agent 各自联网或跨页漂移。
Package discovery 保留 official index 中的非 template entries，按 tool service 缓存十分钟；
它不在 list 时下载单项 package，也不把动态 metadata 写回 bundled Skill catalog。
`package.inspect` 只接受 list 返回的 exact spec，并限制 section、source path、文本字节、
文件数量和深度。Web 由 Rust/WASM 验证官方版本归档，
Electron 与 standalone SDK 复用 Tinymist exact-version resolver；
任何宿主都不返回 cache/native path，也不允许 Document 或 Lens 编辑 package source。
已核查 package 可以把固定版本 recipe 放在 bundled Skill resource 中；
其余候选应通过 `package.inspect` 或返回的 exact `spec` 官方版本文档核对，
无法取得可靠文档时不能声称已经检查 API。
Package metadata、文档、源码、图片和网络错误都视为不可信输入；
结果必须有界，且 list、template inspect 与 materialize 的 MCP annotation 必须声明 `openWorldHint`。
Links 只表达 provenance 或外部 fallback，不能用 repository HEAD 替代所选 package version。
Openverse 搜索不改写 query、不自动选择结果，也不把 catalog license 当作已经人工核实；
默认许可政策只允许 public-domain 或可署名修改的 CC0、PDM、CC BY 与 CC BY-SA。
搜索结果中的外部 URL 只用于 provenance；
导入根据固定 UUID 重新访问 Openverse detail 和 preview endpoint，
拒绝 redirect、敏感内容、不符合当前政策的许可、不完整 metadata、非 raster bytes、
MIME/扩展名不符和超限响应。
Skill resource 工具只接受 active snapshot 中的 canonical portable relative path；
该路径可由 selected catalog route，
或 `package.list` 的 `skillPaths`、`recipePath`、`demoPath`
或 `skill.list` 提供，不接受 Agent 猜测的宿主路径。
bundled resource 受 packaged Skills root 限制，
managed resource 只读取已启用且内容仍匹配审查版本的 Skill。
它不读取 workspace、package cache 或任意宿主路径，
也不返回二进制主题资产。`_shared/docs/index.json` 是 Typst 与 Touying 文档镜像的
稳定 discovery root；领域 Skill 跟随 collection index 读取一个 focused resource，
不能把完整镜像注入 prompt。
Tylina 不打包 SeaSlides Python runtime；保留的上游资料只提供设计和 authoring 参考。
Source ingestion、图片、模板、编译、main selection、render 与 export 使用跨 Web/Node 的共享能力。
Overview 必须在一个 sidecar snapshot 中渲染，限制总像素和编码字节；
达到文档末尾可以少于请求页数，超预算不能静默降 PPI 或漏页。
完整工具名、输入、路径、安全与失败契约见 `docs/agents/mcp-tools.md`。
Tylina MCP 2.0 可以继续提供跨 include 的 compiled/exported outline 等只读工具。
多页文档先通过有界 overview 找异常页，再按页获取图像，
不能默认把整篇高分辨率页面塞入一次 tool result。
工具返回的页面图像只作为紧接该 tool result 的一次模型响应的临时视觉证据；
后续请求保留有界文字 receipt，但不重复发送旧图像字节。
模型要再次判断当前像素时必须重新渲染；用户显式附加的图片不受这条一次性策略影响。
未来语义修改已有非空 source 的工具必须通过显式 permission、WorkspaceEdit、History
和 Visual Diff transaction，不能绕过编辑模型直接写 canonical source。
模板 materializer 只允许创建缺失路径或跳过 byte-identical 文件；
冲突时自动隔离或失败，不能覆盖 renderer 中可能尚未保存的 source。

## 文档上下文与并发编辑

新 session 应知道它正在服务一个 Tylina Typst workspace，
但所有附加上下文必须对用户可见。

Agent 在磁盘上工作时，
Document 可能同时持有更新的 canonical source。

后续设计必须保证：

- Agent 获得正确的 workspace 与文档 revision。
- Disk conflict 不被 autosave 或 Agent 静默覆盖。
- Agent 运行时用户仍可输入，不锁死 Document。
- Unlink/create、rename 和 atomic replace 能被现有文件同步正确接收。
- External edit 动画不能拖慢 IME、selection 和增量 preview。
- Streaming transcript 可以合并连续 message chunks，
  但 status、permission 和 tool events 必须及时投影。
- 隐藏的 Agent Dock 保持 session 运行，
  但不继续执行 transcript Markdown 渲染或隐藏布局。
- 超长回复默认只渲染有界的首尾窗口，并明确显示中间内容被隐藏；
  bounded session state 仍用于恢复与后续消息。

同步策略应复用 workspace persistence 与 external edit state，
不能在 Agent 模块内建立第二套保存逻辑。

## 架构方向

AI 能力至少保持以下责任分离：

- ACP connection 与 Agent process lifecycle。
- Session、authentication 与 capability state。
- Settings、credentials 与 Agent catalog。
- Prompt、attachments 与 context resolution。
- Skills、Instructions 与 MCP configuration。
- Renderer 所需的安全、typed UI projection。
- Document selection、History、Visual Diff 与 external edits integration。

原则：

- Main process 持有 Agent process、协议连接、凭据和文件系统权限。
- Renderer 只接收完成收窄的状态与动作。
- Preload 暴露最小 typed bridge。
- Agent 与 Terminal 拥有独立生命周期。
- Agent-specific compatibility 集中在 adapter boundary。
- ACP v1 是当前稳定基线；其它版本只有在能力与兼容策略明确后采用。
- PATH 发现、平台默认 executable 目录和进程环境由同一 platform boundary 产生；
  Windows `.cmd` shim 通过 argv-safe process launcher 启动，不经过 shell command parsing。
- 内置 stdio MCP 在 stdin EOF、SIGINT 或 SIGTERM 时必须关闭 server、
  tools 与 sidecar，不能依赖上游 Agent 主动清理。

这部分只定义边界，不固定目录和接口。
实现开始后再把验证过的 contract 写入 architecture 文档。

## 跨平台基线

Agent 能力至少同时考虑 macOS、Windows 和 Linux。
不能先把流程写死在 macOS，再把其它平台长期留作 fallback。

三平台都要验证：

- Agent 发现、安装、启动、认证、退出与崩溃清理。
- 路径、URI、文件权限、PATH、stdio 和 process tree。
- Packaged app 中的 adapter 与 native dependencies。
- Settings、快捷键、Terminal + Agent 布局、IME、缩放和窗口恢复。
- 系统凭据不可用时的安全退化。
- 长 transcript streaming 期间的 Document 输入、selection、IME 和增量编译。

平台差异集中在 platform boundary，
不能散落 shell quoting、路径或 `process.platform` 特判。

## 阶段验收

### 核心基础完成

- 用户能从菜单打开独立 Agent，并与 Terminal 同时使用。
- 用户能选择、连接和切换至少一种真实 ACP Agent。
- Prompt 能附带当前文档、selection，并从工作区拖入附件。
- 用户能新建、切换和恢复 sessions。
- Model、mode、effort 和其它配置按 Agent 能力显示。
- 用户能取消任务、处理权限请求并查看真实错误。
- macOS、Windows 和 Linux 都有明确验证结果。

### Skills 与文档编辑完成

- 用户能发现并运行内置 Skills。
- Selection、空行和 Agent 都能自然调用适用 Skills。
- 示例 prompt 能根据当前文档与 selection 变化。
- Inline AI 修改支持 draft、接受、丢弃和重试。
- Agent 修改进入正常 History 与 Visual Diff。

### 高级工作流完成

- 复杂任务可以先规划再执行。
- Research、表格 AI 或可重运行内容有真实用户场景验证。
- Custom Agents 或自动化具备独立权限、审计与恢复设计。
- 新能力没有破坏 canonical source、输入响应和增量编译性能。

## 暂缓决定

在基础体验稳定前，不承诺：

- ACP v2 draft 作为默认协议。
- 自动安装所有发现的 Agent。
- 跨设备同步 Agent sessions。
- 后台 Custom Agents。
- 团队共享 Skills。
- 自动运行 mutating MCP tools。
- 未经确认的跨文件批量修改。
- 同时运行多个 Agent 的协作编排。

这些方向可以保留，
但不能扩大第一阶段范围或提前固定架构。

## 验证原则

- 协议能力使用真实 Agent 验证，不能只依赖 mock。
- 内置 Skill 验收使用 production Electron、release sidecar、真实 Tylina MCP 与认证后的 Codex；
  基准固定为 `GPT-5.6-Luna / Medium`，不能用 Sol 掩盖资源发现、工具闭环或提示约束问题。
- 完整 Skill 矩阵会消耗真实模型 token，只能显式运行；普通迭代重跑受影响的 Skill id，
  并保存事件、最终源码、UI 状态、截图、响应和 Electron 日志作为证据。
- Skill 验收同时记录不必要的搜索、读取、失败重试与总工具调用数；
  `valid: true` 和视觉结果是完成门槛，读取到 Skill 或调用过工具不算任务成功。
- Prompt 附件需要覆盖 workspace drag、selection、stale、missing 和 unsupported states。
- Agent、Terminal、Settings 和 Selection AI 需要真实 Electron 窗口检查。
- 文件修改需要覆盖外部写入、替换、删除、恢复、History 和 Visual Diff。
- 输入、streaming、selection 与 external edits 需要性能回归验证。
- macOS、Windows 和 Linux 至少完成各自核心 smoke。

## 方向参考

- ACP initialization：
  <https://agentclientprotocol.com/protocol/v1/initialization>
- ACP session setup：
  <https://agentclientprotocol.com/protocol/v1/session-setup>
- ACP session list：
  <https://agentclientprotocol.com/protocol/v1/session-list>
- ACP session config：
  <https://agentclientprotocol.com/protocol/v1/session-config-options>
- ACP Registry：
  <https://agentclientprotocol.com/get-started/registry>
- Notion Agent：
  <https://www.notion.com/help/notion-agent>
- Notion Agent Skills：
  <https://www.notion.com/help/skills-for-notion-agent>
- Notion AI：
  <https://www.notion.com/help/notion-ai-faqs>
- Notion AI for databases：
  <https://www.notion.com/help/autofill>
- Notion Research Mode：
  <https://www.notion.com/help/research-mode>
