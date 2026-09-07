# 已完成任务的历史快照

状态：历史快照，非当前契约。
整理日期：2026-09-08；这是迁出清单的日期，不代表各项完成日期。
来源：主仓库提交 `567a9cfe` 的 `docs/agents/todos.md` 中原有已勾选条目。

## 归档原因与范围

任务清单声明只保留未完成事项，却长期混放完成项，影响当前进度判断。
这里原样保留当时勾选的条目，便于回顾；没有在整理时重新验收，也不据此宣称已发布。
实际发生时间和验证变更从 Git 历史追溯，不为旧条目补写推测日期。
未完成的 Native 发布、性能与交互矩阵仍留在 [当前任务](../../agents/todos.md)。
当前行为以 [架构契约](../../agents/architecture.md)、
[Document 契约](../../agents/document-editing-model.md) 和 [MCP 契约](../../agents/mcp-tools.md) 为准。

## 取舍

也考虑过仅删除完成项并依赖 Git 查阅；本次整理保留一份快照，便于核对迁出范围。
继续将完成项留在当前清单会使该文件同时承担任务与历史两种职责，因此将两者分开。
后续常规任务完成后直接移除；只有值得保留的设计取舍才另写记录，不持续追加本快照。

## P1: 文件、Draft 与 Workspace

- [x] 原生 embedding transport 按真实缺失文件请求调用宿主 FS；验证与 PDF、PNG、SVG 导出通过真实浏览器验收。
- [x] SDK、共享浏览器文件树与 Node partial store 按目录读取 metadata，取消自动递归扫描；
      文件内容、目录项和已访问目录分别设预算，保存使用独立的明确删除集合。
- [x] DSH 接入新版目录与保存接口，发布匹配的 SDK、Web assets 和 WASM bundle；
      普通侧栏与 Better Sidebar 通过实际安装验收。
- [x] Node workspace pool 以视图 lease 释放旧工作集，共享视图保留同一队列，关闭等待已接纳的操作。
- [x] Node lazy pool 共用跨项目字节预算，读取预留容量，保存前检查合并后的工作集。

## P1: Agent、Skills 与 MCP

- [x] 把内置 Skill 正文迁移到 packaged `resources/skills`，
      领域能力使用统一命名的真实 Skill 包，界面入口通过 catalog 映射到 `skill + mode`，
      由 main process 渐进加载共享 Typst core 与单一 domain resource；
      提供快速/复杂 Slides、图表、diagram、伪代码、定理和表格模式，
      并由 Tylina MCP 的只读 Skill resource tool 按 portable path 有界读取所需 packaged reference。
- [x] 把 SeaSlides Canvas、Plain 与 Rich 主题接入 Template Gallery；
      使用真实 Typst 预生成可复现的惰性本地预览，并支持离线 Draft/Folder 初始化。
- [x] 让 Agent 与 Gallery 共用 exact-version Template Registry；
      Agent 可以把已 inspect 的模板冲突安全地物化到当前 active workspace，
      自动隔离已有不同文件，并获得真实 destination、entrypoint 与文件结果。
- [x] 为 Skill Picker 全部入口声明 create/edit、transform、review 或 diagnose intent；
      顶层 workflow 对 blank、续写、选区、明确覆写、新 main 与多文件场景，
      使用同一 intent gate。
- [x] 打包有精确 revision 的 Typst/Touying 文档与 SeaSlides helper scripts；
      通过单一 MCP runtime surface 优先复用全局 `uv`，缺失时非阻塞准备私有副本，
      并把所有脚本约束在当前 workspace。
- [x] 用 production Electron、release sidecar 与 `GPT-5.6-Luna / Medium` 逐项运行 23 个内置 Skill；
      保存真实会话证据，并回归 domain resource、模板物化、main-file 切换、编译、渲染、
      权限与工具边界。

## P3: 产品化

- [x] 完成 Slides Mode 的 provider-backed drag reorder、候选编译与 Undo 真实 Electron 验收。
- [x] 完成 Slides Mode 的 custom constructor compile probe、compiled section 分隔、
      完整 filmstrip 键盘操作与草稿 note 切页保留。
- [x] 完成 Slides Mode 的 Outline 工具面 filmstrip、按页惰性 raster 缩略图、跟手菜单、
      滚动末尾追加入口、provider-backed 双向 pointer/keyboard 重排、
      constructor 预分析与底部 speaker-note 控制；
      25 页真实 Electron deck 的三轮开关保持 heap、DOM nodes 与 listeners 有界。
- [x] 用 Touying notes/overlay、大型 section、title/implicit/explicit/focus/callback
      与 Polylux overlay fixtures，
      对每个 provider-owned logical slide 验证逐字复制、重新编译、标题、subslide、physical pages、
      overlay identity 与 speaker notes 保持。
- [x] 区分 logical slide、subslide 与 physical page；用 Touying 自然溢出、callback repeat、
      缺失 PDFPC 和 Polylux overlay fixture 验证降级分组，显示独立 overflow 序号，
      并完成 compile-validated 新增动画步骤。
- [x] Slides 结构重排保留 active logical/physical page identity；唯一 speaker-note owner 覆盖组内
      subslides/overflow pages；外部 AI transition 跨页时逐个跟随 mapped focus。
- [x] 完成 Outline 大纲/缩略图的分 mode nullable 偏好、provider `entryCaret`、
      native heading/continuation/call source slots，以及由实际 planner 产生的结构操作 capability；
      Document 缩略图使用独立居中 page reveal，不再借 caret 导航滚页；
      Slides 缩略图入口先经 provider target 确认并采用 latest-wins；
      导航 anchor 在写入 DOM 前保持 physical page 数，拒绝后恢复或跳过 unsafe range；
      结构焦点跨安全 anchor frame 保持，视图重挂载也不复用已撤销图片 URL。
