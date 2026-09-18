import { readFile, readdir } from 'node:fs/promises'
import { join, relative } from 'node:path'

const DOMAIN_SKILL_RESOURCES = {
  'write-academic-paper': 'typst-academic',
  'review-academic': 'typst-academic',
  'engrave-music': 'typst-music',
  'quick-slides': 'typst-slides',
  'complex-slides': 'typst-slides',
  'write-cv': 'typst-cv',
  'create-poster': 'typst-poster',
  'create-social-cover': 'typst-social-cover',
  'write-math-proof': 'typst-theorems',
  'review-math-proof': 'typst-theorems',
  'write-theorem': 'typst-theorems',
  'build-table': 'typst-tables',
  'clarify-table': 'typst-tables',
  'build-chart': 'typst-charts',
  'build-diagram': 'typst-diagrams',
  'write-pseudocode': 'typst-pseudocode'
}

const TYLINA_COMMAND_TOOL_NAMES = {
  'document.validate': 'tylina_validate_document',
  'render.page': 'tylina_render_page',
  'render.summary': 'tylina_render_summary',
  'document.setMain': 'tylina_set_main_file',
  'template.list': 'tylina_list_templates',
  'template.inspect': 'tylina_inspect_template',
  'template.create': 'tylina_materialize_template',
  'document.export': 'tylina_export_document',
  'skill.read': 'tylina_read_skill_resource'
}

export function assertRealCodexSkillCase({
  testCase,
  beforeWorkspace,
  afterWorkspace,
  activeMainFile,
  response,
  toolNames,
  events,
  ui
}) {
  const changed = workspaceSnapshotsDiffer(beforeWorkspace, afterWorkspace)
  const workspaceSource = Object.values(afterWorkspace)
    .map((item) => item.source)
    .join('\n')
  if (testCase.mutation === 'required' && !changed) {
    throw new Error(`${testCase.id} completed without changing Typst source`)
  }
  if (testCase.mutation === 'forbidden' && changed) {
    throw new Error(`${testCase.id} changed source during a review-only task`)
  }
  if (ui.compileStatus !== 'success') {
    throw new Error(`${testCase.id} did not leave the real document compilable`)
  }
  if (!ui.selectedSkillIds.includes(testCase.id)) {
    throw new Error(`${testCase.id} was not preserved in the visible user message`)
  }
  if (testCase.retainMain && (activeMainFile !== 'main.typ' || Object.keys(afterWorkspace).length !== 1)) {
    throw new Error('A current-document component task must retain main.typ and not create another document')
  }
  assertExpectedText(testCase, workspaceSource, response)
  assertRequiredTools(testCase, toolNames, events)
  assertRetainedMainFileSwitch({
    caseId: testCase.id,
    activeMainFile,
    events,
    required: testCase.requireTemplate === true
  })
  assertToolBoundaries(testCase, toolNames, events)
  assertRenderEvidence(testCase, events)
  assertDomainSkillRead(testCase, events)
  assertRequiredSkillResources(testCase, events)
  if (ui.unresolvedPermissions !== 0) {
    throw new Error(`${testCase.id} left an unresolved permission card in the UI`)
  }
  const userEvent = events.find(
    (event) => event.type === 'user-message' && event.skill?.id === testCase.id
  )
  if (!userEvent || userEvent.skill.target !== testCase.target) {
    throw new Error(
      `${testCase.id} expected target ${testCase.target}, got ` +
      `${userEvent?.skill?.target ?? 'none'}`
    )
  }
}

function assertExpectedText(testCase, workspaceSource, response) {
  for (const text of testCase.expectSource ?? []) {
    if (!workspaceSource.toLocaleLowerCase().includes(text.toLocaleLowerCase())) {
      throw new Error(`${testCase.id} Typst sources are missing ${JSON.stringify(text)}`)
    }
  }
  for (const pattern of testCase.expectSourceMatch ?? []) {
    if (!pattern.test(workspaceSource)) {
      throw new Error(`${testCase.id} Typst sources do not match ${String(pattern)}`)
    }
  }
  for (const text of testCase.forbidSource ?? []) {
    if (workspaceSource.toLocaleLowerCase().includes(text.toLocaleLowerCase())) {
      throw new Error(
        `${testCase.id} Typst sources unexpectedly contain ${JSON.stringify(text)}`
      )
    }
  }
  for (const text of testCase.expectResponse ?? []) {
    if (!response.toLocaleLowerCase().includes(text.toLocaleLowerCase())) {
      throw new Error(`${testCase.id} response is missing ${JSON.stringify(text)}`)
    }
  }
}

function assertRequiredTools(testCase, toolNames, events) {
  const observed = observedToolNames(toolNames, events)
  if (testCase.mutation === 'required') {
    assertTool(observed, 'tylina_validate_document', testCase.id)
  }
  if (testCase.requireTemplate) {
    for (const tool of [
      'tylina_list_templates',
      'tylina_inspect_template',
      'tylina_materialize_template'
    ]) assertTool(observed, tool, testCase.id)
    assertTool(observed, 'tylina_set_main_file', testCase.id)
  }
  if (testCase.requireRender) {
    assertTool(observed, 'tylina_render_page', testCase.id)
  }
}

function assertToolBoundaries(testCase, toolNames, events) {
  const observed = observedToolNames(toolNames, events)
  if (
    testCase.allowExport !== true &&
    observed.some((name) => name.includes('tylina_export_document'))
  ) {
    throw new Error(`${testCase.id} exported an artifact that the user did not request`)
  }
  if (toolNames.some((name) => /\btypst\s+compile\b/i.test(name))) {
    throw new Error(`${testCase.id} bypassed Tylina validation with a shell compile`)
  }
  for (const [tool, maximum] of Object.entries(testCase.maxToolCalls ?? {})) {
    const count = startedToolNames(events).filter((name) => name.includes(tool)).length
    if (count > maximum) {
      throw new Error(
        `${testCase.id} called ${tool} ${count} times; expected at most ${maximum}`
      )
    }
  }
}

function assertRenderEvidence(testCase, events) {
  const renderCalls = readCompletedToolCalls(events)
    .filter((call) => call.title.includes('tylina_render_page'))
  const renderResults = renderCalls
    .map((call) => call.structuredContent)
    .filter(Boolean)
  if (testCase.forbidDuplicateRenderVariants) {
    const observed = new Map()
    for (const call of renderCalls) {
      const result = call.structuredContent
      if (!result) continue
      const key = [result.page, result.ppi].join(':')
      const previous = observed.get(key)
      const changed = previous && events.slice(
        previous.completedIndex + 1,
        call.startedIndex
      ).some((event) =>
        event.type === 'tool-call' &&
        event.status === 'completed' &&
        event.kind === 'edit'
      )
      if (previous && !changed) {
        throw new Error(
          `${testCase.id} rendered an unchanged page/PPI variant more than once: ${key}`
        )
      }
      observed.set(key, call)
    }
  }
  for (const expected of testCase.expectRenderPixels ?? []) {
    const found = renderResults.some((result) =>
      result.imageSizePixels?.width === expected.width &&
      result.imageSizePixels?.height === expected.height
    )
    if (!found) {
      throw new Error(
        `${testCase.id} did not render ${expected.width}×${expected.height} pixels`
      )
    }
  }
}

function assertDomainSkillRead(testCase, events) {
  const skillResource = DOMAIN_SKILL_RESOURCES[testCase.id]
  if (!skillResource) return
  if (!hasCompletedSkillRead(events, `${skillResource}/SKILL.md`)) {
    throw new Error(
      `${testCase.id} did not read ${skillResource}/SKILL.md in its real session`
    )
  }
}

function assertRequiredSkillResources(testCase, events) {
  for (const path of testCase.requireSkillResources ?? []) {
    if (!hasCompletedSkillRead(events, path)) {
      throw new Error(`${testCase.id} did not read required Skill resource ${path}`)
    }
  }
}

function hasCompletedSkillRead(events, path) {
  return readCompletedToolCalls(events).some((call) =>
    call.command === 'skill.read' &&
    call.args?.path === path &&
    call.structuredContent !== null
  )
}

function assertRetainedMainFileSwitch({ caseId, activeMainFile, events, required }) {
  const lastSwitch = readCompletedToolCalls(events)
    .filter((call) => call.title.includes('tylina_set_main_file'))
    .at(-1)
  if (!lastSwitch) {
    if (required) {
      throw new Error(`${caseId} did not complete a successful main-file switch`)
    }
    return
  }
  const expectedMain = lastSwitch.structuredContent?.mainFile
  if (typeof expectedMain !== 'string') {
    throw new Error(`${caseId} set_main_file did not return a main file`)
  }
  if (normalizeRelativePath(activeMainFile) !== normalizeRelativePath(expectedMain)) {
    throw new Error(
      `${caseId} set main to ${JSON.stringify(expectedMain)} but Tylina retained ` +
      JSON.stringify(activeMainFile)
    )
  }
}

export function readCompletedToolCalls(events) {
  const titles = new Map()
  const invocations = new Map()
  const structuredResults = new Map()
  const started = new Map()
  const calls = []
  for (const [eventIndex, event] of events.entries()) {
    if (event.type !== 'tool-call' || typeof event.toolCallId !== 'string') continue
    if (typeof event.title === 'string') titles.set(event.toolCallId, event.title)
    const receipt = record(event.receipt)
    if (typeof receipt?.command === 'string') {
      invocations.set(event.toolCallId, {
        command: receipt.command,
        args: record(receipt.args) ?? {}
      })
    }
    const structuredContent = record(receipt?.structuredContent)
    if (structuredContent) structuredResults.set(event.toolCallId, structuredContent)
    if (event.status === 'in_progress' && !started.has(event.toolCallId)) {
      started.set(event.toolCallId, eventIndex)
    }
    if (event.status !== 'completed') continue
    const invocation = invocations.get(event.toolCallId)
    calls.push({
      title: invocation
        ? TYLINA_COMMAND_TOOL_NAMES[invocation.command] ?? invocation.command
        : titles.get(event.toolCallId) ?? event.title ?? '',
      command: invocation?.command ?? null,
      args: invocation?.args ?? null,
      structuredContent: structuredResults.get(event.toolCallId) ?? null,
      startedIndex: started.get(event.toolCallId) ?? eventIndex,
      completedIndex: eventIndex
    })
  }
  return calls
}

function observedToolNames(toolNames, events) {
  return unique([...toolNames, ...startedToolNames(events)])
}

function startedToolNames(events) {
  return events
    .filter((event) => event.type === 'tool-call' && event.status === 'in_progress')
    .map((event) => {
      const receipt = record(event.receipt)
      if (typeof receipt?.command === 'string') {
        return TYLINA_COMMAND_TOOL_NAMES[receipt.command] ?? receipt.command
      }
      return event.title ?? ''
    })
}

function normalizeRelativePath(path) {
  return path.replaceAll('\\', '/').replace(/^\.\//, '')
}

function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value
    : null
}

function assertTool(toolNames, expected, caseId) {
  if (!toolNames.some((name) => name.includes(expected))) {
    throw new Error(`${caseId} did not call required tool ${expected}`)
  }
}

export async function snapshotTypstWorkspace(rootPath) {
  const files = {}
  for (const path of await collectTypstFiles(rootPath)) {
    const source = await readFile(path, 'utf8')
    files[relative(rootPath, path)] = {
      bytes: Buffer.byteLength(source),
      source
    }
  }
  return files
}

async function collectTypstFiles(rootPath) {
  const paths = []
  const queue = [rootPath]
  while (queue.length > 0) {
    const directory = queue.pop()
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name)
      if (entry.isDirectory()) queue.push(path)
      else if (entry.isFile() && entry.name.endsWith('.typ')) paths.push(path)
    }
  }
  return paths.sort()
}

function workspaceSnapshotsDiffer(left, right) {
  return JSON.stringify(left) !== JSON.stringify(right)
}

export function summarizeWorkspaceSnapshot(snapshot) {
  return {
    fileCount: Object.keys(snapshot).length,
    totalBytes: Object.values(snapshot).reduce((sum, item) => sum + item.bytes, 0),
    files: Object.keys(snapshot)
  }
}

export function readLatestUsage(events) {
  return events.filter((event) => event.type === 'usage').at(-1)?.usage ?? null
}

export function unique(items) {
  return [...new Set(items)]
}
