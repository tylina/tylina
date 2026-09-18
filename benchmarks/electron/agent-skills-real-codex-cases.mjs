const PROJECT_UPDATE = `= 项目周报

== 已完成

- 完成登录页重构。
- 首屏加载从 2.4 秒降到 1.6 秒。

== 风险

- 支付沙箱周五才开放。

== 下一步

- 接入支付沙箱。
`

const ACADEMIC_DRAFT = `= Study of a Reading Intervention

== Abstract

We evaluated a four-week reading intervention in 48 students. The intervention group
improved by 6.2 points and the control group by 2.1 points. This draft does not establish
causality because allocation was not randomized.

== Method

Two existing classes participated. One class received the intervention and one continued
the usual curriculum.

== Results

The observed between-group difference in improvement was 4.1 points.
`

const TABLE_SOURCE = `= Quarterly performance

#figure(
  table(
    columns: (1.3fr, 1fr, 1fr),
    align: (left, right, right),
    table.header([Quarter], [Revenue / k CNY], [Margin]),
    [Q1], [120], [18%],
    [Q2], [150], [21%],
    [Q3], [148], [20%],
  ),
  caption: [Revenue and gross margin.],
)
`

const FLAWED_PROOF = `= Claim

For every real number $x$, if $x^2 > 1$, then $x > 1$.

= Proposed proof

Taking square roots on both sides gives $x > 1$. Therefore the claim holds.
`

export const REAL_CODEX_SKILL_CASES = [
  {
    id: 'continue-writing',
    source: PROJECT_UPDATE,
    target: 'document',
    mutation: 'required',
    prompt: [
      '续写“下一步”，保留已有内容与数字。新增两项：',
      '1. 周一完成支付沙箱联调；2. 周三做一次回归测试。',
      '只修改 main.typ，完成后用 Tylina 验证。'
    ].join('\n'),
    expectSource: ['周一', '周三', '2.4 秒', '1.6 秒']
  },
  {
    id: 'improve-writing',
    source: `= 项目说明

这个系统速度是快了，原先首屏要 2.4 秒，现在要 1.6 秒，而且错误率从 3.0% 降到 1.2%，
所以用户用起来会更顺利一些。
`,
    target: 'document',
    mutation: 'required',
    prompt: [
      '改进正文的清晰度、句式和语气，但不得改动 2.4 秒、1.6 秒、3.0% 和 1.2% 这四个事实。',
      '保留标题，只修改 main.typ，并用 Tylina 验证。'
    ].join('\n'),
    expectSource: ['2.4 秒', '1.6 秒', '3.0%', '1.2%']
  },
  {
    id: 'summarize-content',
    source: PROJECT_UPDATE,
    target: 'document',
    mutation: 'forbidden',
    prompt: [
      '只在对话中总结这份周报，列出进展、量化结果、风险和下一步。',
      '不要修改任何工作区文件。'
    ].join('\n'),
    expectResponse: ['2.4', '1.6', '支付']
  },
  {
    id: 'organize-notes',
    source: `= 会议速记

- 王琳：周三前给出接口文档
- 风险：测试环境尚未开通
- 决定：发布日期仍为 8 月 20 日
- 李明：周五前完成回归用例
- 背景：本次只改登录与支付
`,
    target: 'document',
    mutation: 'required',
    prompt: [
      '把速记整理成“背景、决定、行动项、风险”四个部分。',
      '不得遗漏负责人、日期或范围，不得新增事实。只修改 main.typ，并用 Tylina 验证。'
    ].join('\n'),
    expectSource: ['王琳', '周三', '李明', '周五', '8 月 20 日', '登录与支付']
  },
  {
    id: 'typst-authoring',
    source: '',
    target: 'blank',
    mutation: 'required',
    prompt: [
      '在这个空白草稿中创建一页中文项目简报。标题“北极星计划”，',
      '包含目标、当前进展和下一步；事实仅使用：完成率 68%，下次评审 8 月 12 日。',
      '版式简洁，使用真实 Typst 结构，完成后验证并检查页面。'
    ].join('\n'),
    expectSource: ['北极星计划', '68%', '8 月 12 日'],
    requireRender: true
  },
  {
    id: 'write-report',
    source: '',
    target: 'blank',
    mutation: 'required',
    prompt: [
      '撰写一页事故复盘报告。事实：8 月 3 日 10:05 服务不可用，10:23 恢复；',
      '影响 18 分钟、约 240 次请求；原因是过期证书；措施是提前 30 天告警和双人复核。',
      '必须区分事实、原因和行动项，不得编造，完成后验证并检查页面。'
    ].join('\n'),
    expectSource: ['10:05', '10:23', '18', '240', '证书', '过期', '30 天'],
    requireRender: true
  },
  {
    id: 'write-academic-paper',
    source: '',
    target: 'blank',
    mutation: 'required',
    prompt: [
      '根据以下唯一证据写一篇两页以内的英文 mini paper，包含 Abstract、Method、Results、',
      'Limitations。48 名学生，干预四周；干预组提升 6.2 分，对照组 2.1 分；两个既有班级，',
      '没有随机分配，因此不得声称因果。不要虚构引用。完成后验证并检查页面。'
    ].join('\n'),
    expectSource: ['48', '6.2', '2.1', 'random'],
    requireRender: true
  },
  {
    id: 'write-assignment',
    source: '',
    target: 'blank',
    mutation: 'required',
    prompt: [
      '制作一份小学三年级“用乘法解决实际问题”的一页作业。',
      '包含姓名栏、两个学习目标、1 道示例、4 道练习和独立答案区；数字应适合三年级。',
      '使用清晰的教育版式，完成后验证并检查页面。'
    ].join('\n'),
    expectSource: ['三年级', '乘法', '答案'],
    requireRender: true
  },
  {
    id: 'engrave-music',
    source: '',
    target: 'blank',
    mutation: 'required',
    prompt: '写一个小星星乐谱',
    expectSource: [
      '@preview/scoryst:0.2.0',
      '#score(',
      'M:4/4',
      'K:C',
      'C C G G',
      'A A G2',
      'F F E E',
      'D D C2',
      'G G F F',
      'E E D2'
    ],
    requireRender: true,
    requireSkillResources: [
      'typst-music/SKILL.md',
      '_shared/packages/scoryst/README.md',
      '_shared/packages/scoryst/demo.typ'
    ],
    maxToolCalls: {
      'package.list': 0,
      'package.inspect': 0
    }
  },
  {
    id: 'quick-slides',
    source: '',
    target: 'blank',
    mutation: 'required',
    prompt: [
      '快速制作一个总共 5 页的中文论文速览（封面计入页数），主题为 Attention Is All You Need，',
      '第 1 页为封面，第 2 页讲问题，第 3 页讲 Scaled Dot-Product Attention，',
      '第 4 页讲 Multi-Head Attention，第 5 页合并结果与局限；使用内置 anthropic 主题。',
      '保留该主题的完整项目结构，并基于主题提供的版式创作。',
      '逐页验证并进行视觉检查。'
    ].join('\n'),
    expectSource: ['Attention', 'softmax', 'MultiHead'],
    expectSourceMatch: [/\$[^$]*softmax[^$]*\$/s],
    requireTemplate: true,
    requireRender: true
  },
  {
    id: 'complex-slides',
    source: '',
    target: 'blank',
    mutation: 'required',
    prompt: [
      '制作 6 页中文研究汇报，使用内置 aurora-prism 主题和 full 模式。',
      '保留该主题的完整项目结构，并基于主题提供的版式创作。',
      '主题：扩散模型；页面为封面、问题、前向过程公式、反向过程、实验表格、局限与结论。',
      '实验只用给定数据：FID 12.4、基线 18.7。',
      '逐页验证和视觉检查，不得虚构论文引用。'
    ].join('\n'),
    expectSource: ['扩散模型', '12.4', '18.7'],
    expectSourceMatch: [/\$[^$]*q[^$]*\$/s],
    requireTemplate: true,
    requireRender: true
  },
  {
    id: 'write-cv',
    source: '',
    target: 'blank',
    mutation: 'required',
    prompt: [
      '使用内置 simple-technical-resume CV 模板制作一页英文简历。',
      '仅使用这些事实：Lin Chen；lin@example.com；',
      'Software Engineer at Acme, 2023–present；built a cache reducing p95 latency by 35%；',
      'BSc Computer Science, 2023。不得补充地址、电话或技能。验证并检查页面。'
    ].join('\n'),
    expectSource: ['Lin Chen', 'lin@example.com', '2023'],
    expectSourceMatch: [/35\\?%/],
    forbidSource: [
      'datetime(year: 2023',
      'month:',
      'work-heading(',
      'education-heading('
    ],
    requireTemplate: true,
    requireRender: true
  },
  {
    id: 'create-poster',
    source: '',
    target: 'blank',
    mutation: 'required',
    prompt: [
      '使用内置 placard 海报模板制作一张 A3 纵向活动海报。',
      '文案仅为：Open Research Day；2026-09-12 14:00；Room 204；Free admission。',
      '保持单页、信息层级清楚，完成后验证尺寸并检查页面。'
    ].join('\n'),
    expectSource: ['Open Research Day', '2026-09-12', 'Room 204'],
    requireTemplate: true,
    requireRender: true,
    maxToolCalls: {
      tylina_list_templates: 1,
      tylina_inspect_template: 1,
      tylina_materialize_template: 1
    },
    forbidDuplicateRenderVariants: true
  },
  {
    id: 'create-social-cover',
    source: '',
    target: 'blank',
    mutation: 'required',
    prompt: [
      '使用内置 editorial-grid 社交封面模板制作 1080×1350 的 4:5 纵向封面。',
      '文案仅为：Design Systems；A Practical Field Guide；Issue 07。',
      '保持单页并检查小尺寸可读性，完成后验证和视觉检查。'
    ].join('\n'),
    expectSource: ['Design', 'Systems', 'Practical Field Guide', 'Issue 07'],
    requireTemplate: true,
    requireRender: true,
    maxToolCalls: {
      tylina_list_templates: 1,
      tylina_inspect_template: 1,
      tylina_materialize_template: 1
    },
    forbidDuplicateRenderVariants: true,
    expectRenderPixels: [
      { width: 1080, height: 1350 },
      { width: 360, height: 450 }
    ]
  },
  {
    id: 'typst-diagnostics',
    source: `= Broken document

#rect(width: 100%, fill: rgb("3366ff")[Missing delimiter]
`,
    target: 'document',
    mutation: 'required',
    initialCompile: 'error',
    prompt: [
      '诊断并修复 main.typ 的真实 Typst 编译错误。只做最小修复，不改标题和文本，',
      '最后必须调用 Tylina 验证直到 valid: true。'
    ].join('\n'),
    expectSource: ['Broken document', 'Missing delimiter']
  },
  {
    id: 'review-academic',
    source: ACADEMIC_DRAFT,
    target: 'document',
    mutation: 'forbidden',
    prompt: [
      '只在对话中审阅这篇 mini paper。检查 claim-evidence alignment、方法限制和措辞，',
      '指出最重要的三项问题；不要修改任何文件。'
    ].join('\n'),
    expectResponse: ['4.1', '班级']
  },
  {
    id: 'write-math-proof',
    source: '',
    target: 'blank',
    mutation: 'required',
    prompt: [
      '写一页严谨证明：前 n 个正奇数之和等于 n^2，其中 n 为正整数。',
      '使用数学归纳法，明确基例和归纳步。完成后验证。'
    ].join('\n'),
    expectSource: ['归纳'],
    expectSourceMatch: [/\$[^$]*n[^$]*\$/s]
  },
  {
    id: 'review-math-proof',
    source: FLAWED_PROOF,
    target: 'document',
    mutation: 'forbidden',
    prompt: [
      '只在对话中审阅该证明，给出反例并说明错误推理；不要修改工作区文件。'
    ].join('\n'),
    expectResponse: ['-2', '反例']
  },
  {
    id: 'write-theorem',
    source: '',
    target: 'blank',
    mutation: 'required',
    prompt: [
      '创建一页语义化定理内容：定义单调递增数列，给出定理“有上界的单调递增实数列收敛”，',
      '并附一段只引用实数完备性的简短证明。保持定义、定理、证明结构清晰，验证文档。'
    ].join('\n'),
    expectSource: ['单调递增', '有上界', '完备']
  },
  {
    id: 'build-table',
    source: '',
    target: 'blank',
    mutation: 'required',
    prompt: [
      '创建一页带 caption 的语义表格，数据必须逐字保留：',
      'Q1 / 120 k CNY / 18%；Q2 / 150 k CNY / 21%；Q3 / 148 k CNY / 20%。',
      '使用 table.header，数值右对齐，不得改值或添加 Q4，完成后验证并检查页面。'
    ].join('\n'),
    expectSource: ['Q1', '120', '18%', 'Q2', '150', '21%', 'Q3', '148', '20%'],
    forbidSource: ['Q4'],
    requireRender: true
  },
  {
    id: 'clarify-table',
    source: TABLE_SOURCE,
    target: 'document',
    mutation: 'required',
    prompt: [
      '改善现有表格的层级和可读性：保留全部值、顺序、caption 和三列含义，',
      '增加清晰的表头样式与交替行底色，但不得增加或删除数据。完成后验证并检查页面。'
    ].join('\n'),
    expectSource: ['Q1', '120', '18%', 'Q2', '150', '21%', 'Q3', '148', '20%'],
    requireRender: true
  },
  {
    id: 'build-chart',
    source: '',
    target: 'blank',
    mutation: 'required',
    prompt: [
      '创建一页折线图回答“每月活跃用户如何变化”。数据：Jan 120、Feb 145、Mar 138、',
      'Apr 172，单位为 users。图表保持可编辑，不得平滑或改值，',
      '清楚标注月份和单位，完成后验证并检查图表。'
    ].join('\n'),
    expectSource: ['Jan', '120', 'Feb', '145', 'Mar', '138', 'Apr', '172'],
    requireRender: true
  },
  {
    id: 'build-diagram',
    source: '',
    target: 'blank',
    mutation: 'required',
    prompt: [
      '创建一页可编辑 Mermaid 流程图，方向从左到右，节点和边严格为：',
      'Draft -> Review，Review -> Publish，Review -> Revise，Revise -> Review。',
      '保留普通 Mermaid 源码，完成后验证并检查页面。'
    ].join('\n'),
    expectSource: ['Draft', 'Review', 'Publish', 'Revise', 'flowchart'] ,
    requireRender: true
  },
  {
    id: 'write-pseudocode',
    source: '',
    target: 'blank',
    mutation: 'required',
    prompt: [
      '创建一页二分查找伪代码。输入是升序数组 A 和目标 x，输出命中的索引，未命中返回 -1；',
      '必须明确 left、right、mid 的更新和终止条件，并标注时间复杂度 O(log n)。',
      '不要写成某种语言的可执行代码，完成后验证并检查页面。'
    ].join('\n'),
    expectSource: ['left', 'right', 'mid', 'log'],
    requireRender: true
  }
]

export function selectRealCodexSkillCases(ids) {
  if (!ids || ids.length === 0) return REAL_CODEX_SKILL_CASES
  const requested = new Set(ids)
  const selected = REAL_CODEX_SKILL_CASES.filter((item) => requested.has(item.id))
  const missing = [...requested].filter(
    (id) => !REAL_CODEX_SKILL_CASES.some((item) => item.id === id)
  )
  if (missing.length > 0) {
    throw new Error(`Unknown real Codex Skill cases: ${missing.join(', ')}`)
  }
  return selected
}
