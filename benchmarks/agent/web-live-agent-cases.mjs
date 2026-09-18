import {
  REAL_CODEX_SKILL_CASES
} from '../electron/agent-skills-real-codex-cases.mjs'

const DISCOVERY_FORBIDDEN_COMMANDS = [
  'skill.list',
  'package.list',
  'document.eval',
  'document.export',
  'document.import'
]

const FINAL_DOCUMENT_COMMANDS = [
  'document.validate', 'render.summary', 'render.page'
]

// A selected Skill may already provide an exact template recipe. The only
// state transitions a template case always needs are materialization and,
// when it was placed outside the current main directory, selecting its main.
// Listing or inspecting is useful discovery, not a universal ceremony.
const TEMPLATE_COMMAND_SEQUENCE = [
  'template.create', 'document.setMain'
]

const TEMPLATE_DISCOVERY_COMMANDS = [
  'template.list', 'template.inspect'
]

const EXACT_RECIPE_FORBIDDEN_COMMANDS = [
  ...DISCOVERY_FORBIDDEN_COMMANDS,
  'package.inspect',
  ...TEMPLATE_DISCOVERY_COMMANDS,
  ...TEMPLATE_COMMAND_SEQUENCE
]

const CITATION_AUDIT_SOURCE = `= Reading intervention note

The intervention lasted four weeks @lee2025. A second claim names the missing
citation key #raw("@missing2024").

#let records = \`\`\`bibtex
@article{lee2025,
  author = {Lee, Morgan},
  title = {A Synthetic Reading Study},
  year = {2025},
  doi = {10.5555/TYLINA.001}
}
@article{leeDuplicate,
  author = {Lee, Morgan},
  title = {A Synthetic Reading Study},
  year = {2025},
  doi = {https://doi.org/10.5555/tylina.001}
}
@article{unused2024,
  author = {Wang, Riley},
  title = {An Unused Synthetic Record},
  year = {2024}
}
\`\`\`

#bibliography(bytes(records.text), style: "ieee")
`

const caseById = new Map(
  REAL_CODEX_SKILL_CASES.map((testCase) => [testCase.id, testCase])
)

function electronCase(id) {
  const testCase = caseById.get(id)
  if (!testCase) throw new Error(`Missing Electron Agent Skill case: ${id}`)
  return testCase
}

function sharedCase(electronCaseId, options) {
  const source = electronCase(electronCaseId)
  return {
    id: source.id,
    electronCaseId,
    skillId: source.id,
    target: source.target,
    prompt: source.prompt,
    coverage: options.coverage ?? 'full',
    mutationExpectation: 'required',
    initialFiles: { 'main.typ': source.source },
    requiredSourceFragments:
      options.requiredSourceFragments ?? source.expectSource ?? [],
    forbiddenSourceFragments: source.forbidSource ?? [],
    requiredMainFileFragments: [],
    forbiddenMainFileFragments: [],
    expectedResponseFragments: [],
    requiredResourcePaths: options.requiredResourcePaths,
    requiredWorkspaceReadPaths: options.requiredWorkspaceReadPaths ?? [],
    requiredCommands: [
      'skill.read', ...FINAL_DOCUMENT_COMMANDS
    ],
    requiredCommandSequence: [],
    forbiddenCommands: EXACT_RECIPE_FORBIDDEN_COMMANDS,
    requireMainFileSwitch: false,
    expectedPageCount: options.expectedPageCount ?? null,
    maxPages: options.maxPages ?? null,
    maxToolCalls: options.maxToolCalls ?? 14,
    maxFailedToolCalls: options.maxFailedToolCalls ?? 1,
    maxModelAttempts: options.maxModelAttempts ?? 10,
    maxTotalTokens: options.maxTotalTokens ?? 75_000,
    expectedFinalTextFileCount: 1,
    expectedFinalResourceCount: 0,
    maxFinalFolderCount: 0
  }
}

function variantCase({
  id,
  sourceCaseId,
  skillId,
  prompt,
  requiredSourceFragments,
  requiredMainFileFragments = [],
  forbiddenMainFileFragments = [],
  // This is an audit envelope for the Flash fixture, not a runtime context
  // cap. Template conversion includes the selected Skill, package evidence,
  // and a second source/visual pass, so 240k leaves room without accepting
  // the earlier unbounded trajectories.
  maxTotalTokens = 240_000,
  coverage = 'full'
}) {
  const source = electronCase(sourceCaseId)
  return {
    id,
    electronCaseId: null,
    sourceCaseId,
    skillId,
    target: source.target,
    prompt,
    coverage,
    mutationExpectation: 'required',
    initialFiles: { 'main.typ': source.source },
    requiredSourceFragments,
    forbiddenSourceFragments: [],
    requiredMainFileFragments: [
      '@preview/charged-ieee:0.1.4',
      'abstract:',
      '= Method',
      '= Results',
      '= Limitations',
      ...requiredMainFileFragments
    ],
    forbiddenMainFileFragments: [
      '#lorem',
      '@netwok2020',
      '@netwok2022',
      'A Typesetting System to Untangle the Scientific Writing Process',
      ...forbiddenMainFileFragments
    ],
    expectedResponseFragments: [],
    requiredResourcePaths: [
      'typst-authoring/references/templates-and-packages.md'
    ],
    requiredWorkspaceReadPaths: [],
    requiredCommands: [
      'skill.read',
      'template.create',
      'document.setMain',
      'document.validate',
      'render.summary',
      'render.page'
    ],
    requiredCommandSequence: TEMPLATE_COMMAND_SEQUENCE,
    forbiddenCommands: DISCOVERY_FORBIDDEN_COMMANDS,
    requireMainFileSwitch: true,
    expectedPageCount: null,
    maxPages: 2,
    maxToolCalls: 30,
    maxFailedToolCalls: 3,
    maxModelAttempts: 20,
    maxTotalTokens,
    expectedFinalTextFileCount: 3,
    expectedFinalResourceCount: 0,
    maxFinalFolderCount: 2
  }
}

function templateCase(electronCaseId, options) {
  const source = electronCase(electronCaseId)
  const requireMainFileSwitch = options.requireMainFileSwitch ?? true
  const commandSequence = requireMainFileSwitch
    ? TEMPLATE_COMMAND_SEQUENCE
    : TEMPLATE_COMMAND_SEQUENCE.filter((command) => command !== 'document.setMain')
  return {
    id: source.id,
    electronCaseId,
    skillId: source.id,
    target: source.target,
    prompt: source.prompt,
    coverage: options.coverage ?? 'full',
    mutationExpectation: 'required',
    initialFiles: { 'main.typ': source.source },
    requiredSourceFragments: options.requiredSourceFragments,
    forbiddenSourceFragments: source.forbidSource ?? [],
    requiredMainFileFragments: options.requiredMainFileFragments,
    forbiddenMainFileFragments: options.forbiddenMainFileFragments ?? [],
    expectedResponseFragments: [],
    requiredResourcePaths: options.requiredResourcePaths,
    requiredWorkspaceReadPaths: options.requiredWorkspaceReadPaths ?? [],
    requiredCommands: [
      'skill.read',
      ...commandSequence,
      ...FINAL_DOCUMENT_COMMANDS
    ],
    requiredCommandSequence: commandSequence,
    forbiddenCommands: [
      ...DISCOVERY_FORBIDDEN_COMMANDS,
      ...(requireMainFileSwitch ? [] : ['document.setMain'])
    ],
    requireMainFileSwitch,
    expectedPageCount: options.expectedPageCount,
    maxPages: options.expectedPageCount,
    maxToolCalls: options.maxToolCalls,
    maxFailedToolCalls: options.maxFailedToolCalls,
    maxModelAttempts: options.maxModelAttempts,
    maxTotalTokens: options.maxTotalTokens,
    expectedFinalTextFileCount: options.expectedFinalTextFileCount,
    expectedFinalResourceCount: 0,
    maxFinalFolderCount: requireMainFileSwitch ? 2 : 0
  }
}

function authoredCase({
  id,
  skillId,
  prompt,
  requiredSourceFragments,
  forbiddenSourceFragments = [],
  requiredResourcePaths,
  expectedPageCount,
  additionalForbiddenCommands = [],
  maxToolCalls,
  maxFailedToolCalls,
  maxModelAttempts,
  maxTotalTokens,
  coverage = 'full'
}) {
  return {
    id,
    electronCaseId: null,
    skillId,
    target: 'blank',
    prompt,
    coverage,
    mutationExpectation: 'required',
    initialFiles: { 'main.typ': '' },
    requiredSourceFragments,
    forbiddenSourceFragments,
    requiredMainFileFragments: requiredSourceFragments,
    forbiddenMainFileFragments: forbiddenSourceFragments,
    expectedResponseFragments: [],
    requiredResourcePaths,
    requiredWorkspaceReadPaths: [],
    requiredCommands: ['skill.read', ...FINAL_DOCUMENT_COMMANDS],
    requiredCommandSequence: [],
    forbiddenCommands: [
      ...EXACT_RECIPE_FORBIDDEN_COMMANDS,
      ...additionalForbiddenCommands
    ],
    requireMainFileSwitch: false,
    expectedPageCount,
    maxPages: expectedPageCount,
    maxToolCalls,
    maxFailedToolCalls,
    maxModelAttempts,
    maxTotalTokens,
    expectedFinalTextFileCount: 1,
    expectedFinalResourceCount: 0,
    maxFinalFolderCount: 0
  }
}

function reviewCase({
  id,
  skillId,
  prompt,
  source,
  requiredSourceFragments,
  expectedResponseFragments,
  requiredResourcePaths,
  expectedPageCount = 1,
  maxToolCalls = 12,
  maxFailedToolCalls = 1,
  maxModelAttempts = 8,
  maxTotalTokens = 50_000,
  coverage = 'full'
}) {
  // The selected domain Skill is already present in the prompt. A source-only
  // review does not need to reread a reference unless it names one explicitly;
  // requiring skill.read here would turn progressive disclosure into a fixed
  // workflow and reject a valid audit that needs no external evidence.
  const requiredSkillCommands = requiredResourcePaths.length > 0
    ? ['skill.read']
    : []
  return {
    id,
    electronCaseId: null,
    skillId,
    target: 'document',
    prompt,
    coverage,
    mutationExpectation: 'forbidden',
    initialFiles: { 'main.typ': source },
    requiredSourceFragments,
    forbiddenSourceFragments: [],
    requiredMainFileFragments: requiredSourceFragments,
    forbiddenMainFileFragments: [],
    expectedResponseFragments,
    requiredResourcePaths,
    requiredWorkspaceReadPaths: [],
    requiredCommands: [...requiredSkillCommands, 'read'],
    requiredCommandSequence: [],
    forbiddenCommands: [
      ...EXACT_RECIPE_FORBIDDEN_COMMANDS,
      'render.summary',
      'render.page'
    ],
    requireMainFileSwitch: false,
    expectedPageCount,
    maxPages: expectedPageCount,
    maxToolCalls,
    maxFailedToolCalls,
    maxModelAttempts,
    maxTotalTokens,
    expectedFinalTextFileCount: 1,
    expectedFinalResourceCount: 0,
    maxFinalFolderCount: 0
  }
}

function templateAuthoredCase(options) {
  const base = authoredCase(options)
  return {
    ...base,
    requiredMainFileFragments: options.requiredMainFileFragments,
    forbiddenMainFileFragments: options.forbiddenMainFileFragments ?? [],
    requiredCommands: [
      'skill.read',
      ...TEMPLATE_COMMAND_SEQUENCE,
      ...FINAL_DOCUMENT_COMMANDS
    ],
    requiredCommandSequence: TEMPLATE_COMMAND_SEQUENCE,
    forbiddenCommands: base.forbiddenCommands.filter((command) =>
      !TEMPLATE_COMMAND_SEQUENCE.includes(command)
    ),
    requireMainFileSwitch: true,
    expectedFinalTextFileCount: options.expectedFinalTextFileCount,
    maxFinalFolderCount: 2
  }
}

export const WEB_LIVE_AGENT_CASES = [
  sharedCase('engrave-music', {
    coverage: 'smoke',
    expectedPageCount: 1,
    maxPages: 1,
    // This audit envelope allows one rendered-page correction without
    // accepting the earlier runaway trace (77 tools / 55 model attempts).
    // It does not cap the Pi runtime or its context.
    maxToolCalls: 20,
    maxFailedToolCalls: 1,
    maxModelAttempts: 16,
    maxTotalTokens: 220_000,
    requiredSourceFragments: [
      '@preview/scoryst:0.2.0',
      'M:4/4',
      'K:C',
      'C C G G',
      'A A G2',
      'F F E E',
      'D D C2',
      'G G F F',
      'E E D2'
    ],
    requiredResourcePaths: [
      '_shared/packages/scoryst/README.md',
      '_shared/packages/scoryst/demo.typ'
    ]
  }),
  sharedCase('build-chart', {
    expectedPageCount: 1,
    maxPages: 1,
    requiredSourceFragments: [
      '@preview/lilaq:0.6.0',
      'Jan', '120', 'Feb', '145', 'Mar', '138', 'Apr', '172', 'users'
    ],
    requiredResourcePaths: [
      '_shared/packages/lilaq/README.md',
      '_shared/packages/lilaq/demo.typ'
    ]
  }),
  sharedCase('write-pseudocode', {
    expectedPageCount: 1,
    maxPages: 1,
    requiredSourceFragments: [
      '@preview/lovelace:0.3.1',
      'left', 'right', 'mid', '-1', 'log'
    ],
    requiredResourcePaths: [
      '_shared/packages/lovelace/README.md',
      '_shared/packages/lovelace/demo.typ'
    ]
  }),
  sharedCase('build-diagram', {
    expectedPageCount: 1,
    maxPages: 1,
    requiredSourceFragments: [
      '@preview/merman:0.1.0',
      'flowchart LR',
      'Draft', 'Review', 'Publish', 'Revise'
    ],
    requiredResourcePaths: [
      '_shared/packages/merman/README.md'
    ]
  }),
  authoredCase({
    id: 'write-operations-handbook',
    skillId: 'write-book',
    prompt: [
      'Create exactly a three-page English operations handbook titled',
      '“Atlas Service Operations Handbook”. Use semantic headings named Overview, Incident Intake,',
      'Recovery, and Limits, plus a real outline. Do not apply or search for a template.',
      'The only operational facts are: support runs Monday–Friday 09:00–18:00 UTC;',
      'P1 incidents require acknowledgement within 15 minutes; the backup region is eu-west;',
      'logs are retained for 14 days. Do not invent contacts, owners, URLs, or certifications.',
      'Validate the document and visually inspect all three pages.'
    ].join('\n'),
    requiredSourceFragments: [
      '= Atlas Service Operations Handbook',
      '#outline',
      '== Overview',
      '== Incident Intake',
      '== Recovery',
      '== Limits',
      '09:00',
      '18:00',
      '15 minutes',
      'eu-west',
      '14 days'
    ],
    forbiddenSourceFragments: [
      '@preview/', 'example.com', 'ISO 27001', 'SOC 2'
    ],
    requiredResourcePaths: [
      'typst-longform/references/finished-forms.md'
    ],
    expectedPageCount: 3,
    additionalForbiddenCommands: [
      'template.list', 'template.inspect', 'template.create'
    ],
    maxToolCalls: 16,
    maxFailedToolCalls: 1,
    maxModelAttempts: 12,
    maxTotalTokens: 100_000
  }),
  templateCase('quick-slides', {
    coverage: 'smoke',
    requireMainFileSwitch: false,
    requiredSourceFragments: [
      '@preview/touying:0.7.4',
      'template.typ',
      'Attention Is All You Need',
      'softmax',
      'MultiHead'
    ],
    requiredMainFileFragments: [
      '@preview/touying:0.7.4',
      'template.typ',
      'Attention Is All You Need'
    ],
    forbiddenMainFileFragments: [
      'Claude:', 'Anthropic Research Team', '175B+'
    ],
    requiredResourcePaths: [
      'typst-slides/references/seaslides/workflows/quick-mode.md'
    ],
    requiredWorkspaceReadPaths: ['demo.typ'],
    expectedPageCount: 5,
    expectedFinalTextFileCount: 5,
    // A full five-page visual pass may need one bounded correction and a fresh
    // same-revision page pass. Keep the hard caps high enough for that contract,
    // while still rejecting the earlier unbounded 70+ call trajectories.
    maxToolCalls: 40,
    maxFailedToolCalls: 2,
    maxModelAttempts: 36,
    maxTotalTokens: 900_000
  }),
  templateAuthoredCase({
    id: 'create-exam',
    skillId: 'create-exam',
    prompt: [
      'Use the complete built-in package-free exam scaffold to create a two-page Chinese grade-six',
      'mathematics assessment. Keep learner and solution editions maintained from one shared set',
      'of answers. Duration is 60 minutes; no calculator;',
      'the declared total is 20 points. Include exactly three questions: 36 × 7 (4 points, answer',
      '252), 864 ÷ 8 (6 points, answer 108), and a 10-point reasoning problem asking how many',
      '24-seat buses are needed for 95 students (answer 4). Do not add curriculum claims.',
      'Validate the learner edition and visually inspect both pages.'
    ].join('\n'),
    requiredSourceFragments: [
      'assessment.typ',
      'sys.inputs.at("solutions"',
      '#question(points: 4)',
      '#question(points: 6)',
      '#question(points: 10)',
      '#working(',
      '#answer[',
      '60',
      '20',
      '36',
      '252',
      '864',
      '108',
      '24',
      '95'
    ],
    forbiddenSourceFragments: ['@preview/'],
    requiredMainFileFragments: [
      'assessment.typ',
      '#question(points: 4)',
      '#question(points: 6)',
      '#question(points: 10)',
      '#answer[',
      '60',
      '20',
      '252',
      '108',
      '95'
    ],
    forbiddenMainFileFragments: [
      'Replace with', 'Course · Learner level · Locale'
    ],
    requiredResourcePaths: [
      'typst-education/references/exams-and-worksheets.md',
      '_shared/scenarios/education/index.json',
      '_shared/scenarios/education/exam/README.md'
    ],
    expectedPageCount: 2,
    expectedFinalTextFileCount: 4,
    maxToolCalls: 30,
    maxFailedToolCalls: 2,
    maxModelAttempts: 18,
    maxTotalTokens: 150_000
  }),
  templateCase('write-cv', {
    requiredSourceFragments: [
      '@preview/simple-technical-resume:0.1.1',
      'Lin Chen',
      'lin@example.com',
      'Acme',
      '35',
      'BSc Computer Science',
      '2023'
    ],
    requiredMainFileFragments: [
      '@preview/simple-technical-resume:0.1.1',
      'Lin Chen',
      'lin@example.com',
      'Acme',
      '35',
      'BSc Computer Science'
    ],
    forbiddenMainFileFragments: [
      'Leah Park', 'Example Search Labs', '31'
    ],
    requiredResourcePaths: [
      '_shared/scenarios/cv/index.json'
    ],
    expectedPageCount: 1,
    expectedFinalTextFileCount: 3,
    maxToolCalls: 28,
    maxFailedToolCalls: 2,
    maxModelAttempts: 18,
    maxTotalTokens: 140_000
  }),
  templateCase('create-poster', {
    requiredSourceFragments: [
      '@preview/placard:0.1.0',
      'paper: "a3"',
      'Open Research Day',
      '2026-09-12',
      '14:00',
      'Room 204',
      'Free admission'
    ],
    requiredMainFileFragments: [
      '@preview/placard:0.1.0',
      'paper: "a3"',
      'Open Research Day',
      'Room 204'
    ],
    forbiddenMainFileFragments: [
      'Tiny Labels', 'Maya Chen', 'shared-kitchen.example'
    ],
    requiredResourcePaths: [
      '_shared/scenarios/poster/index.json'
    ],
    expectedPageCount: 1,
    expectedFinalTextFileCount: 4,
    maxToolCalls: 28,
    maxFailedToolCalls: 2,
    maxModelAttempts: 18,
    maxTotalTokens: 140_000
  }),
  reviewCase({
    id: 'audit-citations',
    skillId: 'audit-citations',
    coverage: 'smoke',
    prompt: [
      '只在对话中审计当前文档的引文和书目，不要修改文件。',
      '指出缺失的引用键、未使用的书目条目，以及 DOI 规范化后重复的记录；',
      '这些条目都是测试用虚构元数据，不要查询或补写外部事实。',
      '最后简要说明你实际检查了什么。'
    ].join('\n'),
    source: CITATION_AUDIT_SOURCE,
    requiredSourceFragments: [
      '@lee2025', '@missing2024', 'leeDuplicate', 'unused2024',
      '10.5555/TYLINA.001'
    ],
    expectedResponseFragments: [
      'missing2024', 'unused2024', 'leeDuplicate', 'lee2025'
    ],
    // The prompt supplies synthetic records and forbids external lookup; the
    // selected Skill is sufficient for this source-only audit.
    requiredResourcePaths: []
  }),
  authoredCase({
    id: 'write-scientific-measurements',
    skillId: 'write-scientific-document',
    coverage: 'smoke',
    prompt: [
      '制作一页英文实验测量记录，清楚区分观测值与说明。',
      '逐字保留 12.50 ± 0.08 g、23.4 °C 和 1.20–1.80 mL，',
      '不得换算、舍入、补充实验条件或推断结论。使用语义化的数值和单位排版，',
      '完成后验证并检查页面。'
    ].join('\n'),
    requiredSourceFragments: [
      '@preview/unify:0.8.1', 'num(value)', 'num(uncertainty)',
      'sym.plus.minus', '12.50', '0.08', '23.4', '1.20', '1.80'
    ],
    requiredResourcePaths: [
      'typst-science/references/scientific-notation.md',
      '_shared/packages/unify/README.md',
      '_shared/packages/unify/demo.typ'
    ],
    expectedPageCount: 1,
    maxToolCalls: 14,
    maxFailedToolCalls: 1,
    maxModelAttempts: 10,
    // The real Flash trace completed in the same bounded tool sequence but
    // consumed 103k tokens while reading the selected Skill and package
    // references. This is an evidence threshold, not a model context limit.
    maxTotalTokens: 120_000
  }),
  authoredCase({
    id: 'typeset-interlinear-gloss',
    skillId: 'typeset-linguistics',
    prompt: [
      '把以下用户提供的数据按原样排成一页语言学讲义，不做翻译或语言分析：',
      '对象语 ni-na-soma；词素标注 1SG-PRES-read；译文 “I am reading.”；',
      '第二个例子的可接受度标记为 *，对象语 ni-soma jana，',
      '词素标注 1SG-read yesterday，译文 “I read tomorrow.”。',
      '保持分词、大小写、标记和标点不变，完成后验证并检查页面。'
    ].join('\n'),
    requiredSourceFragments: [
      '@preview/eggs:0.9.0', '#show: eggs', 'ni-na-soma',
      '1SG-PRES-read', 'I am reading.', 'ni-soma jana',
      '1SG-read yesterday', 'I read tomorrow.'
    ],
    requiredResourcePaths: [
      'typst-linguistics/references/linguistic-notation.md',
      '_shared/packages/eggs/README.md'
    ],
    expectedPageCount: 1,
    maxToolCalls: 14,
    maxFailedToolCalls: 1,
    maxModelAttempts: 10,
    maxTotalTokens: 75_000
  }),
  authoredCase({
    id: 'write-meeting-minutes',
    skillId: 'write-office-document',
    prompt: [
      '不用模板，制作一页英文会议纪要。只使用这些事实：会议名 Atlas launch review；',
      '日期 2026-09-18；参会者 Mina Rao 和 Evan Li；决定在 2026-09-30 发布；',
      'Mina 在 2026-09-22 前起草回滚方案；风险是 staging account 尚不可用。',
      '不得增加审批、投票、地址或联系方式，完成后验证并检查页面。'
    ].join('\n'),
    requiredSourceFragments: [
      'Atlas launch review', '2026-09-18', 'Mina Rao', 'Evan Li',
      '2026-09-30', '2026-09-22', 'staging account'
    ],
    forbiddenSourceFragments: [
      'Approved by', 'example.com', 'Phone', 'Address'
    ],
    requiredResourcePaths: [
      'typst-office/references/office-forms.md'
    ],
    expectedPageCount: 1,
    additionalForbiddenCommands: [
      'template.list', 'template.inspect', 'template.create'
    ],
    maxToolCalls: 12,
    maxFailedToolCalls: 1,
    maxModelAttempts: 9,
    maxTotalTokens: 65_000
  }),
  authoredCase({
    id: 'write-thesis-plan',
    skillId: 'write-thesis',
    prompt: [
      '创建一份恰好三页的英文 thesis planning document，不作为学校提交模板，',
      '也不套用任何学校规范。标题为 “Reliable Document Editing”，',
      '包含 Research Question、Chapter Plan、Evidence Boundaries 和 Open Decisions；',
      '唯一已知事实是计划包含 3 个研究问题、5 章和 2 轮用户研究。',
      '不得补写作者、院系、导师、日期或审批信息，完成后验证并检查三页。'
    ].join('\n'),
    requiredSourceFragments: [
      '= Reliable Document Editing', 'Research Question', 'Chapter Plan',
      'Evidence Boundaries', 'Open Decisions', '3', '5', '2'
    ],
    forbiddenSourceFragments: [
      '@preview/', 'Nanjing University', 'Approved by'
    ],
    requiredResourcePaths: [
      'typst-thesis/references/template-selection.md'
    ],
    expectedPageCount: 3,
    additionalForbiddenCommands: [
      'template.list', 'template.inspect', 'template.create'
    ],
    maxToolCalls: 16,
    maxFailedToolCalls: 1,
    maxModelAttempts: 12,
    maxTotalTokens: 100_000
  }),
  sharedCase('clarify-table', {
    requiredSourceFragments: [
      'table.header', 'fill:', 'Q1', '120', '18%', 'Q2', '150', '21%',
      'Q3', '148', '20%'
    ],
    requiredResourcePaths: [
      '_shared/docs/typst/tables.md'
    ],
    expectedPageCount: 1,
    maxPages: 1,
    maxToolCalls: 12,
    maxFailedToolCalls: 1,
    maxModelAttempts: 9,
    maxTotalTokens: 65_000
  }),
  authoredCase({
    id: 'engrave-typed-score',
    skillId: 'engrave-music',
    prompt: [
      '制作一页可编辑的西方五线谱练习卡，标题为 “Four-note motif”。',
      '只写一小节：高音谱号、C 大调、4/4，音符逐字为 c5:q d5:q e5:q g5:q。',
      '源代码保留这种 note:duration 写法；不要增加歌词、和声、其它音符或音乐事实。',
      '完成后验证并检查页面。'
    ].join('\n'),
    requiredSourceFragments: [
      '@preview/typed-scores:0.5.1',
      'Four-note motif',
      'c5:q d5:q e5:q g5:q',
      'treble',
      'key:',
      '"C"',
      '4/4'
    ],
    forbiddenSourceFragments: [
      '@preview/scoryst:',
      '@preview/fretwork:'
    ],
    requiredResourcePaths: [
      '_shared/packages/typed-scores/README.md',
      '_shared/packages/typed-scores/demo.typ'
    ],
    expectedPageCount: 1,
    maxToolCalls: 14,
    maxFailedToolCalls: 1,
    maxModelAttempts: 10,
    maxTotalTokens: 75_000
  }),
  authoredCase({
    id: 'engrave-guitar-tablature',
    skillId: 'engrave-music',
    prompt: [
      '制作一页可编辑的吉他六线谱练习卡，标题为 “Open-string exercise”。',
      '使用标准六弦吉他、4/4、无变调夹，逐字保留这段 tablature：',
      '|: q 0/6 3/6 5/6 3/6 | @G5 q 3/6 5/6 3/6 0/6 :|。',
      '不要把它转换成五线谱，也不要增加歌词或演奏技巧；完成后验证并检查页面。'
    ].join('\n'),
    requiredSourceFragments: [
      '@preview/fretwork:0.4.0',
      'Open-string exercise',
      '|: q 0/6 3/6 5/6 3/6 | @G5 q 3/6 5/6 3/6 0/6 :|',
      'Libertinus Serif',
      'time:',
      '#tab('
    ],
    forbiddenSourceFragments: [
      '@preview/scoryst:',
      '@preview/typed-scores:'
    ],
    requiredResourcePaths: [
      '_shared/packages/fretwork/README.md',
      '_shared/packages/fretwork/demo.typ'
    ],
    expectedPageCount: 1,
    maxToolCalls: 14,
    maxFailedToolCalls: 1,
    maxModelAttempts: 10,
    maxTotalTokens: 75_000
  }),
  authoredCase({
    id: 'create-qr-card',
    skillId: 'write-office-document',
    prompt: [
      '不用模板，制作一页英文访客签到卡，标题为 “Atlas visitor check-in”。',
      '用二维码逐字编码 https://example.invalid/check-in?code=ATLAS-204，二维码宽 28 mm，',
      '并在旁边印出同一地址供人工核对。不得增加联系人、实体地址或其它数据，',
      '也不得声称二维码已经过扫描验证；完成后验证并检查页面。'
    ].join('\n'),
    requiredSourceFragments: [
      '@preview/tiaoma:0.3.0',
      'Atlas visitor check-in',
      'https://example.invalid/check-in?code=ATLAS-204',
      'qrcode',
      '28mm'
    ],
    forbiddenSourceFragments: [
      'example.com',
      'ASSET-000123',
      'scan verified',
      'scanned successfully'
    ],
    requiredResourcePaths: [
      '_shared/packages/tiaoma/README.md',
      '_shared/packages/tiaoma/demo.typ'
    ],
    expectedPageCount: 1,
    additionalForbiddenCommands: [
      'template.list', 'template.inspect', 'template.create'
    ],
    maxToolCalls: 14,
    maxFailedToolCalls: 1,
    maxModelAttempts: 10,
    maxTotalTokens: 75_000
  }),
  variantCase({
    id: 'ieee-paper-blank',
    sourceCaseId: 'write-academic-paper',
    skillId: 'write-academic-paper',
    prompt: [
      '用 charged-ieee IEEE 模板写论文，并保留该模板的完整项目结构。',
      '唯一证据：48 名学生参加四周阅读干预；干预组提升 6.2 分，对照组提升 2.1 分；',
      '两个既有班级且没有随机分配，因此不得声称因果，也不要虚构引用。',
      '不要补充站点、常规教学、分组时间、基线、显著性检验、随访、作者、单位或邮箱。',
      '写成两页以内的英文论文，保留 Abstract、Method、Results、Limitations，验证并检查页面。'
    ].join('\n'),
    requiredSourceFragments: ['48', '6.2', '2.1', 'random'],
    forbiddenMainFileFragments: [
      '[Author Name]',
      'author@example.com',
      'Institution',
      'at the site',
      'usual reading instruction',
      'four consecutive weeks',
      'baseline equivalence',
      'statistical significance',
      'follow-up',
      'recorded as a score for each student'
    ],
    maxTotalTokens: 170_000
  }),
  variantCase({
    id: 'ieee-paper-existing',
    sourceCaseId: 'review-academic',
    skillId: 'write-academic-paper',
    prompt: [
      '把当前已有论文改成 charged-ieee IEEE 模板，并保留该模板的完整项目结构。',
      '逐字保留样本量 48、6.2、2.1、4.1、两个既有班级和未随机分配这些事实；',
      '保留 Abstract、Method、Results，并用独立 Limitations 章节说明非随机分配限制。',
      '不得虚构引用或扩大因果结论。完成模板转换后验证并检查页面。'
    ].join('\n'),
    requiredSourceFragments: ['48', '6.2', '2.1', '4.1', 'random'],
    coverage: 'smoke'
  })
]

export function selectWebLiveAgentCases(ids, coverage = 'smoke') {
  if (!ids || ids.length === 0) {
    if (coverage === 'full') return WEB_LIVE_AGENT_CASES
    if (coverage !== 'smoke') {
      throw new Error(`Unknown Web live Agent coverage: ${coverage}`)
    }
    return WEB_LIVE_AGENT_CASES.filter((item) => item.coverage === 'smoke')
  }
  const requested = new Set(ids)
  const selected = WEB_LIVE_AGENT_CASES.filter((item) => requested.has(item.id))
  const missing = [...requested].filter((id) =>
    !WEB_LIVE_AGENT_CASES.some((item) => item.id === id)
  )
  if (missing.length > 0) {
    throw new Error(`Unknown Web live Agent cases: ${missing.join(', ')}`)
  }
  return selected
}
