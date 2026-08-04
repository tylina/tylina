# Tylina MCP 工具契约

## 定位

Tylina 为每个新建或恢复的 Agent session 注入一个内置 stdio MCP server。
它读取该 session 对应 workspace 的最新持久化文件，
同时通过受认证的主进程通道查询当前窗口的 live main file。

MCP initialize instructions 同时加载一次 `typst-authoring/SKILL.md`，
作为整个 ACP session 的 Typst authoring contract。
普通用户 prompt 不重复携带该正文；显式选择领域 Skill 时，
Agent 再通过 `tylina_read_skill_resource` 渐进读取对应资源。

MCP 不直接修改 Typst source，也不建立第二份 workspace state。
切换 main 复用 renderer 的 workspace session transaction；
导出复用 renderer 的 Tinymist export pipeline 与 main process 文件写入边界。

## 工具目录

### Workspace 与控制

- `tylina_workspace_info`：返回 workspace root、live main file、main 是否可用，
  以及 source/resource 文件数量。
- `tylina_tool_runtime`：优先返回可执行的全局 `uv` 绝对路径；全局不可用时，
  立即返回后台安装状态，不阻塞当前 Agent 工作。结果同时提供 Tylina-managed cache、
  Python 与 tool directory 环境变量。失败后只有显式 `retry: true` 才会重试。
- `tylina_set_main_file`：接收 canonical workspace-relative `.typ` 路径；
  先用真实 Typst/Tinymist 编译候选文档，成功后才请求当前 Tylina 窗口切换 main。
  返回 previous main 与确认后的 current main。
- `tylina_export_document`：导出 live main，支持 `pdf`、`png` 与 `svg`。
  PDF destination 是 workspace-relative `.pdf` 文件；PNG/SVG destination 是目录。
  默认拒绝已有 destination；只有显式 `overwrite: true` 才允许替换。

### 文档结构与验证

- `tylina_validate_document`：真实编译 live main，返回有界 diagnostics、hints 与一基 source range；
  `valid: false` 同时标记为失败的 MCP tool result，不能显示为成功步骤。
- `tylina_document_outline`：返回 main source 中 provider-derived headings、level 与一基 source location。
- `tylina_semantic_targets`：返回指定 `.typ` source 中 provider-backed structural targets；
  可按 provider node kind 过滤。
- `tylina_render_summary`：返回 live main 的页面数量与 point 尺寸，不传输 SVG。
- `tylina_render_overview`：从一基起始页返回最多八张 36–72 PPI PNG；
  用于先定位页面，再请求细节。
- `tylina_render_page`：按一基页号返回一张 36–288 PPI PNG 与 source/image SHA-256。

### Catalog 与 Skills

- `tylina_list_templates`：读取官方 Typst Universe preview index 的有界分页结果；
  支持 query、category 与 discipline filter。用户明确要求查找、选择或使用模板，
  且 workspace 尚无已选 scaffold 时，
  它是 Web search、`typst init` 与手写样式之前的权威发现入口。
- `tylina_read_skill_resource`：读取 packaged Skills root 内一个有界 UTF-8 text resource；
  不读取 workspace、package cache、二进制主题资产或任意宿主路径。

## 路径与 workspace 身份

所有 Agent-facing file 参数与结果使用 `/` 分隔的 canonical workspace-relative path。
不接受 absolute path、`.`、`..`、反斜杠或空 segment。

真实 workspace 的 MCP root 是 canonical physical root。
Draft session 的 MCP root 是 Draft storage physical root，
renderer identity 仍保持 `/drafts/<id>` virtual root。
主进程分别保存这两种身份，不能用 feature-local path rewrite 相互猜测。

控制请求使用每个 Agent session 独立的高熵 bearer token，
只发送到随机端口的 `http://127.0.0.1` endpoint。
主进程验证 token、session workspace、realpath ownership、文件类型和 active renderer sender。

## 一致性与失败

Inspection tools 在每次调用时重新读取持久化 workspace，并在开始时固定一次 live main。
同一次调用不能在执行中途切换到另一个 main。

当前窗口已离开 session workspace、main 不存在、候选 main 编译失败、
destination 越界或已有输出未授权覆盖时，工具必须失败，
不能使用 launch-time main 或旧 preview 兜底。

Agent turn 中由 ACP 报告的 `.typ` file edit 会使先前 validation receipt 失效。
只有最后一次此类 edit 之后完成、且返回 `valid: true` 的
`tylina_validate_document` 调用，才是当前 source 的成功回执。
Agent 在没有当前回执时结束，main 最多发起两次同一任务内的 verifier continuation；
仍无回执则本轮进入 error，不能伪装成 ready 或已成功交付。

`tylina_set_main_file` 不写 source；其 mutation annotation 是 non-destructive。
`tylina_export_document` 会写 workspace output，annotation 标记为 destructive，
使 Agent permission surface 可以在调用前表达文件写入风险。

`tylina_tool_runtime` 是唯一的可选命令行 runtime discovery surface，
不为每个 packaged Python script 注册独立 MCP tool。
Agent 必须直接使用返回的 `uvExecutable` 与 `environment`；
不得再次自行安装 `uv` 或修改 shell profile。
`installing` 和 `failed` 都不影响普通 Typst 编辑、编译、验证与导出。

## 推荐工作流

创建或重构多文件 Typst 文档时：

1. 用 `tylina_workspace_info` 确认 workspace 与 current main。
2. Agent 通过自身受审计的文件编辑能力创建或修改 source/resources。
3. 用 `tylina_validate_document` 验证当前 main；
   如需切换入口，调用 `tylina_set_main_file`，由该工具再次验证候选 main。
   Source 后续再次变化时，旧回执立即失效，必须重新验证。
4. 用 summary → overview → page 的顺序做视觉检查。
5. 用户要求交付文件时，再调用 `tylina_export_document`。

这个顺序同样适用于 Slides Skills：模板 Draft 已有 `demo.typ` 与 `theme.md` 时，
Agent 可以生成 `main.typ`，验证成功后把它设为 current main，
而不是让用户手动到 file tree 切换入口。
