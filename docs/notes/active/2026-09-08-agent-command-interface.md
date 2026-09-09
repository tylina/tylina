# Agent 命令架构

状态：进行中，部分实现已在本地验收，尚未完成发布和全部宿主能力验收。
范围：Web、Electron、DSH 与外部 Agent 的共享命令和 Skills 接入。
当前行为见 [MCP 契约](../../agents/mcp-tools.md)，未完成工作见 [任务清单](../../agents/todos.md)。
下文包含目标设计，不能将其视为已发布能力。

## 目标

Tylina 同时服务人类编辑与 Agent 操作。用户可用的产品能力应有相同语义的程序入口，
包括文档、选区、工作区、模板、编译、导出、视图、侧栏、设置和放映。
Agent 不是一组旁路文件操作；它与人类使用同一 canonical source、编辑事务、History 和 provider。

## 分层

- 产品命令层拥有参数校验、实际操作、权限要求、取消与结构化结果。
- SDK 提供异步命令调用，可用普通 JavaScript 的变量、条件、循环和函数组合操作。
- MCP/function calling 只暴露一个 `tylina` 入口，输入为 `{command, args}`。
- CLI 使用相同命令与 JSON 输入输出；不重新实现编译器或编辑状态。
- Skills 补充必要领域知识。Native 提供可读取路径，Web 使用宿主资源 reader；不强制反复发现命令。
- Web、Electron、DSH 和外部 Agent adapter 只负责身份、连接、宿主权限与生命周期。

独立 Web 使用浏览器内命令服务和 WASM，不需要 Bash、Node 或 Tylina 服务端。
Node/Electron 可提供文件系统与进程能力，但这些不能成为共同命令的隐含前置条件。
外部 Codex/Claude Code 通过 MCP 或 CLI 接入；DSH 是同一 SDK 的一个宿主实例。

## 发现与组合

常用命令直接调用。`help` 返回简短能力索引，`help {command}` 返回陌生命令的完整 schema，
不把帮助查询设为每项任务的必经步骤。
命令结果保留结构化数据、真实诊断与图像，不把图像 base64 塞进普通 JSON 文本。
SDK 脚本直接消费结果，筛选后只向模型返回相关信息。
MCP 入口精简不意味着所有命令正文与 Skills 都进入初始化 prompt。

实现中的共享 registry 仍保留每个操作的 schema 与 ownership。
内部 `tylina_*` 标识不等于对外工具；新增能力只扩展命令目录。
帮助与实际执行使用同一来源，缺失能力明确返回 unavailable，不伪造成功。
聚合入口的 MCP annotations 采用可写的保守声明，逐命令 metadata 保留实际副作用属性。

不在浏览器主线程执行任意模型代码，也不把 shell 字符串作为命令参数协议。
若后续加入单次调用内的脚本执行，必须使用独立、有时间和内存预算的隔离执行环境；
仅注入允许的命令接口，不能默认开放网络、credentials、DOM 或任意宿主文件。
在该执行环境完成前，SDK 的普通脚本组合与逐条 MCP 调用已能共用协议。

## 编辑上下文

`editor.state` 读取真实应用状态，不启动编译，也不从 SVG/DOM 推断源码。
必须区分 canonical source、临时 Lens/Preamble 草稿、无选择和不可用选择。
返回 active file、main file、source revision、选择文字与定位范围；内部保留版本校验，
不要求模型携带 canonical 文件 hash 或计算编辑偏移。
移到聊天框后仍可查询选择；更换工作区或文件后不能返回旧 workspace 的内容。
读取选择不自动发送 prompt，不授权修改整个文档，也不强行提交 IME 或 Lens 草稿。

Native Agent 使用已有 read/edit/write 与进程工具，Tylina 补充宿主没有的编辑器和文档能力。
Web harness 提供普通文本读取、唯一文字替换、写入和删除；版本校验由宿主内部执行。
内部 SDK 文件事务仍复用同一 canonical mutation boundary、History 与冲突策略，
不能把 transient editor 的草稿 offset 用于 canonical source。
DSH 在文档工具调用前接收宿主文件变化，不靠 Agent 等待下一轮后台刷新。
源文件和资源仍按需读取，查询 UI 状态不扫描整个 workspace；目录分页属于 FS 能力，
不作为单独的 Tylina 模型命令重复暴露。

## 应用操作的接入标准

已实现的视图命令以 [MCP 契约](../../agents/mcp-tools.md) 为准。
共享 renderer 观察 React 已提交的状态；Agent、Terminal、侧栏、历史和缩放注册各自控制器，
沿用原有焦点生命周期，外层不能直接修改仅用于显示按钮高亮的状态镜像。
`view.set` 等待状态确认，取消、工作区更换和相反设置结束旧等待，不重放已经应用的 UI 操作。
侧栏与历史的子视图仍由具体宿主能力限制；Electron 尚未提供 Git adapter，必须明确拒绝。
输入法保护读取 Document 输入层与 Monaco composition gate 的同步状态，
不能只看稍后才由 provider 或 source transaction 建立的 composition。

应用操作按以下边界继续扩展；已接入范围以当前契约为准，不能将整项视为待实现。
命令直接复用现有 controller/action，不能模拟点击或另写一套 React 状态：

- 视图：Document/Split、Slides、页码、缩放与 reset。
- 侧栏：工作区、大纲、文献、Git、Agent、History 的显式打开/关闭及状态。
- 交互：source-backed 选择、插入、粘贴、Undo/Redo，保留 IME 与焦点契约。
- 设置：只读当前值与受支持 schema；写入限定可用设置，密钥不进入普通返回值。
- 放映与窗口：通过 presenter/window host port 打开、停止或定位。
- 文件与工作区：通过通用 FS 与既有生命周期选择文件、main 和 workspace。

设置采用 `set(value)`，优先提供幂等命令，避免重试 toggle 导致状态反转。
每次命令带 workspace/window scope；切换后取消旧请求，修改结果不明时不自动重放。
返回 observed state 或 accepted/pending 状态，不能把发出事件当作操作完成。
原生放映全屏回执已改为等待窗口事件，连续请求按该窗口排序，翻页保持独立。
取舍是全屏回执需要等待系统动画；十秒无确认则拒绝，不能继续叠加结果不明的请求。
放映使用单独的 `presenter` 子命令与 `operationId`，避免把持续准备流程塞进视图布尔值。
它复用原有控制器；浏览器开始请求显示需要点击的入口，Electron 开始返回准备状态。
取舍是 Agent 要区分准备、用户操作和活动会话；它可以读取实际状态并安全停止，不能假定请求后已全屏。
准备取消现在传至所属编译和备注准备请求；以请求 id 穿过宿主边界，避免跨 contextBridge 传递 signal。
共享初始化保留其它调用的需求，只有最后一个调用取消才中止；重试不能重新依附已取消的初始化。
这保留了共用语言服务的成本优势，但停止引擎时同一引擎的其它在途查询也会结束，需重建镜像。
备注查询用空数组表达缺失，不再以捕获全部异常维持普通文档的放映能力。
完整元素查询保留无效标签的证据；只取 `value` 字段会把没有该字段的匹配元素静默过滤掉。
真实失败进入可重试错误，取消返回空闲；取舍是损坏备注必须修正，不能假装备注已成功加载。
系统剪贴板读取、全屏、文件选择和弹窗可能要求浏览器用户手势；
返回明确的 user-action-required 与现有 UI 入口，不绕过浏览器限制。
提供文本作为粘贴内容与读取系统剪贴板是两个权限不同的操作。

## Skills 与外部安装包

`typst-authoring` 保留短核心约束，其余领域包、README、demo 与脚本按任务加载。
同一能力只维护一份指导；包名、描述与资源索引帮助 Agent 自己选择 Skill。
精确编辑、真实 validation 和受影响页面检查组成最小闭环。

独立仓库 `tylina/tylina-skill` 对应 `integrations/tylina-skill` submodule。
已建立入口 Skill、中英文安装说明和按需连接/文档工作流，领域正文继续由编辑器提供。
Skill 内容无需编译或克隆核心仓库；运行时依赖匹配的公开 npm SDK，当前命令版本尚未发布。
仓库不能要求克隆 Tylina 主仓库或读取未公开核心源码。
已安装 Skill 应能发现连接、检查能力、选择工作区、读取选区并完成编辑/验证/导出闭环。
CLI、外部 Skill、应用操作和字体覆盖仍须各自实现与真实验收，不能仅凭接口设计声明完成。

CLI 的 `tylina mcp` 已接入官方 stdio transport，仅桥接显式授予的编辑器端点。
与直接配置 HTTP 相比，它适用于只启动本地 MCP 子进程的客户端，并保留同一协议的图像和取消。
不在 adapter 中重建命令目录、加载第二份领域指导或启动另一个模型。
真实协议测试覆盖新旧客户端、取消、端点过期、stdin EOF 与 SIGTERM；
真实 DSH/WASM 窗口覆盖 stdio 移焦后的选区读取、精确编辑、编译、页面图像、
PDF/PNG/SVG 落盘、领域 Skill 和模板发现。
传输与窗口验收分别见 `integrations/dsh-tylina/tests/dsh-mcp.mjs` 和 `tests/dsh-mcp-installed.mjs`；
SDK tarball 独立安装与类型检查、Skill 的 Skills CLI 安装均已本地验证。
独立磁盘连接也已复用相同命令协议，通过 SDK、CLI 与 stdio 执行编辑、真实 native 编译、
页面图像和 PDF/PNG/SVG 导出。选择独立磁盘 owner 必须显式指定工作区，不能作为失联编辑器的隐式回退。
它不拥有窗口内的未保存内容和 History；当前未接入视图命令，不把这些能力加入 help。
模板目录和精确包解析从 Electron 移入共享包；独立创建复用文件事务，避免维护第二套磁盘发布逻辑。
本地真实 Tinymist 验证 Aurora rich 主题；独立 npm 安装的 stdio 流程验证 charged-ieee 模板到 PDF。
独立脚本运行时复用现有 uv owner，但等待安装完成，避免一次性 CLI 退出即取消后台安装。
`standalone-tool-runtime.test.ts` 验证真实 uv 调用随包脚本与现有工作区；安装器回归验证取消和临时文件清理。
与仅支持现有编辑器端点相比，这条路径允许外部 Agent 在没有窗口的环境创建产物；
取舍是调用者必须选择正确 owner，主文件选择只保留在当前进程中。
独立 npm tarball 安装与 stdio 验收见 `apps/desktop/tests/integrations/standalone-sdk.mjs`，
取消、无 main 和按需读取见 `local-commands.smoke.test.ts` 与共享 Node 文件事务回归。
外部 Codex 的独立报告任务已通过单一 stdio 入口完成局部编辑、页面图像检查及三种格式导出；
`apps/desktop/tests/integrations/external-codex-sdk.mjs` 保留真实调用与产物，并独立重编译验收。
简单润色已收到初始化中的核心 Skill，无需强制再加载领域资源；领域任务单独检查渐进发现。
表格任务已实际读取 `typst-tables/SKILL.md` 和共享表格参考，保留数据后通过编译、页面检查和三格式导出。
外部 Codex 也已在真实 Electron Document 中读取移焦后的选区，按选区偏移精确修改，
完成真实编译、页面图像检查与落盘；用户 Undo/Redo 保留此前输入。
`apps/desktop/tests/integrations/external-codex-live.mjs` 使用界面创建会话，
受控 ACP 握手只负责取得应用生成的 MCP 授权，文档服务和外部模型均使用真实实现。
独立安装的 SDK tarball 通过 `tylina mcp --connection` 读取标准 MCP JSON，
HTTP 配置复用 DSH 授权，stdio 配置复用 Electron 授权；其它配置项中的服务器不会启动。
SDK 的 `connectTylinaFromConfigFile` 与直接连接共用协议和关闭机制，不产生第二个文档 owner。
Electron 的 Agent 侧栏已提供直接导出／撤销连接入口，不要求创建内置 AI 会话。
`electron-external-connection.mjs` 验证真实按钮、IPC、配置及 MCP 的编辑、保存、拒绝已撤销连接与 Undo；
测试仅替代系统文件对话框的选择结果，使用真实文档服务，并在结束后删除凭据文件。
其它宿主和客户端、跨平台与发布继续保留在任务清单中。

## 验收

当前视图覆盖由下列检查分别承担；它们不能替代尚未实现的全应用能力验收：

- `apps/desktop/tests/renderer/workspace-agent/view-control.test.ts`：观察回执、作用域、取消及替代请求。
- `apps/desktop/tests/main/workspace-agent/tylina-mcp-view-control.test.ts`：认证通道和独立于文档操作的视图请求。
- `apps/desktop/tests/browser/agent-context.pw.ts`：真实 WASM、选区、精确修改，以及 Document/Source 原生 IME。
- `apps/desktop/tests/browser/agent-views.pw.ts`：浏览器 Agent 循环切换侧栏、历史与缩放，源码不变。
- `apps/desktop/tests/renderer/export/cancellation.test.ts`：初始化、资源同步、main 绑定和备注查询取消；共享需求和立即重试。
- `apps/desktop/tests/main/source-editor/real-tinymist-lsp/presenter-notes.smoke.test.ts`：真实普通文档、Touying 备注和无效记录的分类。
- `apps/desktop/tests/browser/presenter.pw.ts`：真实放映、备注和双窗口；页面或备注 Worker 静默失联后的取消、重启与编辑。
- `apps/desktop/tests/integrations/electron-presenter-cancellation.mjs`：暂停测试实例的真实 LSP 后，通过 Presenter 取消并恢复放映和编辑。
- `apps/desktop/tests/integrations/electron-view-control.mjs`：真实 Electron 侧栏、缩放、编辑历史与焦点恢复；拒绝缺失的 Git adapter。

完整目标仍包括：

- 三宿主对模型只公开一个 Tylina 工具，help 与执行能力一致。
- 真实 MCP 往返保留图片、错误、取消和 scope isolation。
- 真实编辑窗口覆盖选择后移焦聊天、中文/emoji、跨文件、工作区切换和临时草稿。
- 实际 Agent 通过发现、选择、局部修改、验证、渲染和导出完成任务。
- 单独安装外部 Skill/SDK/CLI，验证不依赖主仓库、不泄漏敏感配置。
- 性能声明另走 benchmark；工具数减少不等同于已测得模型质量或延迟提升。

## 参考

- MCP 渐进发现与代码组合：https://www.anthropic.com/engineering/code-execution-with-mcp
- Skills 三级渐进加载：https://agentskills.io/specification
- Pi Agent/SDK：https://github.com/earendil-works/pi
