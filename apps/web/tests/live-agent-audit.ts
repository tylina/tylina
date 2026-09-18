import type {
  WebLiveAgentCase
} from '../../../benchmarks/agent/web-live-agent-cases.mjs'
import type { WebLiveAgentImageDelivery } from './live-agent-network-trace'

export {
  selectWebLiveAgentCases,
  WEB_LIVE_AGENT_CASES
} from '../../../benchmarks/agent/web-live-agent-cases.mjs'
export type {
  WebLiveAgentCase
} from '../../../benchmarks/agent/web-live-agent-cases.mjs'

type UnknownRecord = Record<string, unknown>

interface AuditedToolInvocation {
  entry: UnknownRecord
  entryIndex: number
  responseId: string | null
  name: string
  command: string
  args: UnknownRecord
  canonicalArgumentsJson: string
}

const DISCOVERY_COMMANDS = new Set([
  'help',
  'skill.list',
  'package.list',
  'package.inspect',
  'template.list',
  'template.inspect'
])

const WORKSPACE_MUTATION_COMMANDS = new Set([
  'write',
  'edit',
  'remove',
  'document.setMain',
  'document.import',
  'image.import',
  'template.create'
])

function record(value: unknown): UnknownRecord | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as UnknownRecord
    : null
}

export function selectDeepSeekFlashModel(value: unknown): string {
  const data = record(value)?.data
  if (!Array.isArray(data)) {
    throw new Error('DeepSeek /models returned an invalid model list.')
  }
  const model = data
    .map((item) => record(item)?.id)
    .find((id): id is string =>
      typeof id === 'string' && id.toLocaleLowerCase().includes('flash')
    )
  if (!model) {
    throw new Error(
      'DeepSeek /models returned no model id containing "flash"; ' +
      'the live audit refuses to substitute another model.'
    )
  }
  return model
}

export function isReadableToolCardSummary(value: string): boolean {
  const text = value.trim()
  if (!text) return false
  if (text.startsWith('{') || text.startsWith('[')) return false
  return !/["'](?:command|args|file_path)["']\s*:/u.test(text)
}

export function auditWebLiveAgentSessionLog({
  value,
  testCase,
  model,
  finalPageCount,
  forbiddenSecrets = []
}: {
  value: unknown
  testCase: WebLiveAgentCase
  model: string
  finalPageCount?: number
  forbiddenSecrets?: string[]
}): string[] {
  const issues: string[] = []
  const root = record(value)
  const session = record(root?.session)
  const entries = Array.isArray(root?.entries) ? root.entries.map(record) : []
  if (root?.format !== 'tylina-agent-session-log' || root.version !== 1) {
    issues.push('session log format is not the supported Tylina v1 format')
  }
  if (session?.model !== model) issues.push('session log records a different model')
  const outcome = record(session?.outcome)
  if (outcome?.status !== 'completed' || outcome.error !== null) {
    issues.push('session log does not record a successful completion')
  }
  const limits = record(root?.limits)
  if (!limits || limits.truncated !== false || limits.omittedEntries !== 0 ||
    limits.omittedInvocations !== 0 || limits.omittedInvocationValues !== 0) {
    issues.push('session log omitted or truncated canonical tool evidence')
  }
  const user = entries.find((entry) => entry?.kind === 'user')
  const skill = record(user?.skill)
  if (user?.text !== testCase.prompt || skill?.id !== testCase.skillId ||
    skill.target !== testCase.target) {
    issues.push('session log lost the exact prompt, target, or selected Skill')
  }
  const tools = entries.flatMap((entry, entryIndex) =>
    entry?.kind === 'tool' ? [{ entry, entryIndex }] : [])
  if (tools.length === 0) issues.push('session log contains no tool evidence')
  if (tools.length > testCase.maxToolCalls) {
    issues.push(
      `session used ${tools.length} tool calls; limit is ${testCase.maxToolCalls}`
    )
  }
  const failedTools = tools.filter(({ entry }) => entry.status === 'failed')
  if (failedTools.length > testCase.maxFailedToolCalls) {
    issues.push(
      `session had ${failedTools.length} failed tool calls; ` +
      `limit is ${testCase.maxFailedToolCalls}`
    )
  }
  const usage = record(session?.usage)
  const attempts = usage?.attempts
  if (typeof attempts !== 'number' || !Number.isInteger(attempts)) {
    issues.push('session log contains no model-attempt count')
  } else if (attempts > testCase.maxModelAttempts) {
    issues.push(
      `session used ${attempts} model attempts; limit is ${testCase.maxModelAttempts}`
    )
  }
  const totalTokens = usage?.total
  if (typeof totalTokens !== 'number' || !Number.isInteger(totalTokens)) {
    issues.push('session log contains no total-token count')
  } else if (totalTokens > testCase.maxTotalTokens) {
    issues.push(
      `session used ${totalTokens} tokens; limit is ${testCase.maxTotalTokens}`
    )
  }
  const invocations = tools.flatMap(({ entry, entryIndex }) => {
    const invocation = parseCanonicalInvocation(entry, entryIndex, issues)
    return invocation ? [invocation] : []
  })
  const completedInvocations = invocations.filter(({ entry }) =>
    entry.status === 'completed'
  )
  const completedMutations = completedInvocations.filter((invocation) =>
    invocationMutatesWorkspace(invocation)
  )
  if (testCase.mutationExpectation === 'required' &&
    completedMutations.length === 0) {
    issues.push('session log contains no completed workspace mutation')
  } else if (testCase.mutationExpectation === 'forbidden' &&
    completedMutations.length > 0) {
    issues.push('review-only session mutated the workspace')
  }
  const firstMutation = completedMutations[0]
  const firstAuthoringMutation = completedMutations.find((invocation) =>
    invocation.command !== 'template.create'
  )
  for (const invocation of completedInvocations) {
    if (WORKSPACE_MUTATION_COMMANDS.has(invocation.command) &&
      invocation.entry.mutatesWorkspace !== true) {
      issues.push(
        `workspace mutation was not marked as mutating: ${invocation.command}`
      )
    }
  }
  for (const invocation of invocations.filter(({ entry }) =>
    entry.status === 'completed' || entry.status === 'failed'
  )) {
    if (!hasReadableProjection(invocation.entry.arguments)) {
      issues.push(
        `tool entry ${invocation.entryIndex + 1} has no readable semantic arguments`
      )
    }
    if (!hasReadableToolResult(invocation)) {
      issues.push(
        `tool entry ${invocation.entryIndex + 1} has no readable semantic result`
      )
    }
  }
  auditRepeatedCanonicalFailures(invocations, issues)
  auditRepeatedPageRenders(invocations, issues)
  for (const invocation of invocations) {
    const path = invocation.name === 'read' || invocation.name === 'list'
      ? invocation.args.file_path ?? invocation.args.path
      : null
    if (typeof path === 'string' && (
      path.startsWith('_shared/') ||
      path.startsWith('user/') ||
      path.startsWith('workspace/') ||
      path.endsWith('/SKILL.md')
    )) {
      issues.push(
        `Skill resource was sent to workspace ${invocation.name}: ${path}`
      )
    }
  }
  for (const path of testCase.requiredResourcePaths) {
    const resourceInvocation = completedInvocations.find((invocation) =>
      invocation.command === 'skill.read' && invocation.args.path === path
    )
    if (!resourceInvocation) {
      issues.push(`missing Skill resource invocation: ${path}`)
    } else if (firstMutation &&
      !wasAvailableBefore(resourceInvocation, firstMutation)) {
      issues.push(
        `Skill resource was not available before the first workspace mutation: ${path}`
      )
    }
  }
  for (const path of testCase.requiredWorkspaceReadPaths) {
    const readInvocation = completedInvocations.find((invocation) =>
      invocation.name === 'read' && invocation.args.file_path === path
    )
    if (!readInvocation) {
      issues.push(`missing workspace read before authoring: ${path}`)
    } else if (firstAuthoringMutation &&
      !wasAvailableBefore(readInvocation, firstAuthoringMutation)) {
      issues.push(`workspace file was not read before authoring: ${path}`)
    }
  }
  const firstDiscovery = invocations.find((invocation) =>
    DISCOVERY_COMMANDS.has(invocation.command)
  )
  if (firstDiscovery) {
    const unavailableResource = testCase.requiredResourcePaths.find((path) => {
      const invocation = completedInvocations.find((item) =>
        item.command === 'skill.read' && item.args.path === path
      )
      return !invocation || !wasAvailableBefore(invocation, firstDiscovery)
    })
    if (unavailableResource) {
      issues.push(
        `${firstDiscovery.command} ran before required Skill resources were ` +
        `available to the model: ${unavailableResource}`
      )
    }
  }
  for (const command of testCase.requiredCommands) {
    if (!completedInvocations.some((invocation) => invocation.command === command)) {
      issues.push(`missing tool command invocation: ${command}`)
    }
  }
  let previousCommandIndex = -1
  let previousCommandInvocation: AuditedToolInvocation | null = null
  for (const command of testCase.requiredCommandSequence) {
    const invocation = completedInvocations.find((item) =>
      item.entryIndex > previousCommandIndex && item.command === command
    )
    if (!invocation) {
      issues.push(`tool command sequence is incomplete or out of order at: ${command}`)
      continue
    }
    if (previousCommandInvocation &&
      !wasAvailableBefore(previousCommandInvocation, invocation)) {
      issues.push(
        `${command} ran before the model received the ` +
        `${previousCommandInvocation.command} result`
      )
    }
    previousCommandIndex = invocation.entryIndex
    previousCommandInvocation = invocation
  }
  // Discovery is optional when an exact Skill recipe is already available,
  // but if the model elects to inspect the registry candidate, preserve the
  // real dependency boundary: template.inspect consumes template.list and its
  // result must be available before template.create. package.inspect is a
  // package-source read and is intentionally not forced into this sequence.
  const templateList = completedInvocations.find((item) =>
    item.command === 'template.list'
  )
  const templateInspect = completedInvocations.find((item) =>
    item.command === 'template.inspect'
  )
  const templateCreate = completedInvocations.find((item) =>
    item.command === 'template.create'
  )
  if (templateInspect && templateList &&
    !wasAvailableBefore(templateList, templateInspect)) {
    issues.push(
      'template.inspect ran before the model received the template.list result'
    )
  }
  if (templateInspect && templateCreate &&
    !wasAvailableBefore(templateInspect, templateCreate)) {
    issues.push(
      'template.create ran before the model received the template.inspect result'
    )
  }
  const lastMutation = completedMutations.at(-1) ?? null
  const finalInvocations = completedInvocations.filter((invocation) =>
    !lastMutation || wasAvailableBefore(lastMutation, invocation)
  )
  const requiredFinalCommands = new Set(testCase.requiredCommands)
  let finalSummary: AuditedToolInvocation | null = null
  for (const command of ['document.validate', 'render.summary']) {
    if (!requiredFinalCommands.has(command)) continue
    const invocation = finalInvocations.find((item) => item.command === command)
    if (!invocation) {
      issues.push(`missing final ${command} after the last workspace mutation`)
    } else if (!successfulCompileReceipt(invocation.entry.result, command)) {
      issues.push(`final ${command} did not record a successful compilation`)
    }
    if (command === 'render.summary') finalSummary = invocation ?? null
  }
  if (finalSummary) {
    const summaryPageCount = readSummaryPageCount(finalSummary.entry.result)
    if (summaryPageCount === null) {
      issues.push('final render.summary did not report a page count')
    } else if (typeof finalPageCount === 'number' &&
      summaryPageCount !== finalPageCount) {
      issues.push(
        `final render.summary reports ${summaryPageCount} pages; ` +
        `rendered document has ${finalPageCount}`
      )
    }
  }
  const renderedPages = finalInvocations.filter((invocation) =>
    invocation.command === 'render.page'
  )
  if (requiredFinalCommands.has('render.page') && renderedPages.length === 0) {
    issues.push('missing final render.page after the last workspace mutation')
  } else if (requiredFinalCommands.has('render.page') &&
    renderedPages.some(({ entry }) =>
      entry.imageDelivery !== 'included' ||
        typeof entry.result !== 'string' ||
        !entry.result.includes('Image delivery: included')
    )) {
    issues.push('final render.page has no image-delivery receipt')
  }
  if (requiredFinalCommands.has('render.page') &&
    typeof finalPageCount === 'number') {
    const renderedPageNumbers = new Set(renderedPages.map(({ args }) => args.page))
    for (let page = 1; page <= finalPageCount; page += 1) {
      if (!renderedPageNumbers.has(page)) {
        issues.push(`final render.page did not inspect page ${page}`)
      }
    }
  }
  if (testCase.expectedPageCount !== null) {
    if (typeof finalPageCount !== 'number') {
      issues.push('final page count was not observed')
    } else if (finalPageCount !== testCase.expectedPageCount) {
      issues.push(
        `final document has ${finalPageCount} pages; ` +
        `expected exactly ${testCase.expectedPageCount}`
      )
    }
  }
  if (renderedPages.some(({ entry }) =>
    typeof entry.result === 'string' && /(?:base64|data:image)/iu.test(entry.result)
  )) {
    issues.push('render.page session receipt exposes image bytes')
  }
  for (const command of testCase.forbiddenCommands ?? []) {
    if (invocations.some((invocation) => invocation.command === command)) {
      issues.push(`unexpected tool invocation: ${command}`)
    }
  }
  const serialized = JSON.stringify(value)
  for (const field of ['connectionId', 'modelCatalog', 'messages']) {
    if (session && field in session) {
      issues.push(`session log exposes private provider field: ${field}`)
    }
  }
  if (forbiddenSecrets.some((secret) => secret && serialized.includes(secret))) {
    issues.push('session log exposes a configured secret')
  }
  const finalAgentEntry = entries.reduce<{
    entry: UnknownRecord
    entryIndex: number
  } | null>((latest, entry, entryIndex) => entry?.kind === 'agent'
      ? { entry, entryIndex }
      : latest,
  null)
  const lastToolIndex = tools.at(-1)?.entryIndex ?? -1
  if (!finalAgentEntry || typeof finalAgentEntry.entry.text !== 'string' ||
    finalAgentEntry.entry.text.trim().length === 0) {
    issues.push('session log contains no final user-facing Agent response')
  } else if (finalAgentEntry.entryIndex < lastToolIndex) {
    issues.push('final user-facing Agent response predates the last tool result')
  } else {
    for (const fragment of testCase.expectedResponseFragments) {
      if (!finalAgentEntry.entry.text.includes(fragment)) {
        issues.push(`final Agent response is missing required text: ${fragment}`)
      }
    }
  }
  return issues
}

export function countWebLiveAgentImageDeliveries(value: unknown): number {
  return listWebLiveAgentImageDeliveries(value)
    .reduce((total, delivery) => total + delivery.imageCount, 0)
}

export function listWebLiveAgentImageDeliveryIds(value: unknown): string[] {
  return listWebLiveAgentImageDeliveries(value).map(({ toolCallId }) => toolCallId)
}

export function listWebLiveAgentImageDeliveries(value: unknown): WebLiveAgentImageDelivery[] {
  const root = record(value)
  const entries = Array.isArray(root?.entries) ? root.entries : []
  const deliveries: WebLiveAgentImageDelivery[] = []
  for (const value of entries) {
    const entry = record(value)
    if (entry?.kind !== 'tool' || entry.status !== 'completed') continue
    const canonical = record(entry.canonicalInvocation)
    if (canonical?.name !== 'tylina' || typeof canonical.argumentsJson !== 'string') {
      continue
    }
    if (entry.imageDelivery !== 'included') {
      continue
    }
    if (typeof entry.id !== 'string') continue
    const separator = entry.id.lastIndexOf(':')
    const toolCallId = separator >= 0 ? entry.id.slice(separator + 1) : entry.id
    const result = typeof entry.result === 'string' ? entry.result : ''
    const countMatch = /Image delivery: included (\d+) images?/u.exec(result)
    deliveries.push({
      toolCallId,
      imageCount: countMatch ? Number.parseInt(countMatch[1], 10) : 1
    })
  }
  return deliveries
}

function parseCanonicalInvocation(
  entry: UnknownRecord,
  entryIndex: number,
  issues: string[]
): AuditedToolInvocation | null {
  const canonical = record(entry.canonicalInvocation)
  if (!canonical) {
    issues.push(`tool entry ${entryIndex + 1} has no canonical invocation`)
    return null
  }
  const name = canonical.name
  const argumentsJson = canonical.argumentsJson
  const omissions = Array.isArray(canonical.omissions) ? canonical.omissions : []
  if (canonical.truncated !== false || omissions.length > 0 ||
    canonical.omittedOmissionRecords !== undefined) {
    issues.push(`tool entry ${entryIndex + 1} has incomplete canonical arguments`)
  }
  if (typeof name !== 'string' || typeof argumentsJson !== 'string') {
    issues.push(`tool entry ${entryIndex + 1} has an invalid canonical invocation`)
    return null
  }
  let input: UnknownRecord | null = null
  try {
    input = record(JSON.parse(argumentsJson))
  } catch { /* Report the shared invalid-invocation issue below. */ }
  if (!input) {
    issues.push(`tool entry ${entryIndex + 1} has invalid canonical arguments JSON`)
    return null
  }
  if (name === 'tylina') {
    if (typeof input.command !== 'string') {
      issues.push(`tool entry ${entryIndex + 1} has no canonical Tylina command`)
      return null
    }
    return {
      entry,
      entryIndex,
      responseId: responseId(entry),
      name,
      command: input.command,
      args: record(input.args) ?? {},
      canonicalArgumentsJson: argumentsJson
    }
  }
  return {
    entry,
    entryIndex,
    responseId: responseId(entry),
    name,
    command: name,
    args: input,
    canonicalArgumentsJson: argumentsJson
  }
}

function responseId(entry: UnknownRecord): string | null {
  if (typeof entry.id !== 'string') return null
  const separator = entry.id.indexOf(':')
  return separator < 0 ? entry.id : entry.id.slice(0, separator)
}

function wasAvailableBefore(
  evidence: AuditedToolInvocation,
  action: AuditedToolInvocation
): boolean {
  if (evidence.entryIndex >= action.entryIndex) return false
  return evidence.responseId === null || action.responseId === null ||
    evidence.responseId !== action.responseId
}

function invocationMutatesWorkspace(invocation: AuditedToolInvocation): boolean {
  return invocation.entry.mutatesWorkspace === true ||
    WORKSPACE_MUTATION_COMMANDS.has(invocation.command)
}

function hasReadableToolResult(invocation: AuditedToolInvocation): boolean {
  if (typeof invocation.entry.result !== 'string') return false
  const text = invocation.entry.result.trim()
  if (!text || text === '[object Object]') return false
  if (invocation.command === 'skill.read' &&
    typeof invocation.args.path === 'string' &&
    invocation.args.path.toLocaleLowerCase().endsWith('.json')) {
    return true
  }
  if (!text.startsWith('{') && !text.startsWith('[')) return true
  try {
    const parsed = JSON.parse(text)
    return parsed === null || typeof parsed !== 'object'
  } catch {
    return true
  }
}

function hasReadableProjection(value: unknown): boolean {
  if (typeof value !== 'string') return false
  const text = value.trim()
  if (!text || text === '[object Object]') return false
  if (!text.startsWith('{') && !text.startsWith('[')) return true
  try {
    const parsed = JSON.parse(text)
    return parsed === null || typeof parsed !== 'object'
  } catch {
    return true
  }
}

function auditRepeatedCanonicalFailures(
  invocations: AuditedToolInvocation[],
  issues: string[]
): void {
  const failures = new Map<string, { count: number; command: string }>()
  for (const invocation of invocations.filter(({ entry }) =>
    entry.status === 'failed'
  )) {
    const key = `${invocation.name}\u0000${invocation.canonicalArgumentsJson}`
    const failure = failures.get(key) ?? {
      count: 0,
      command: invocation.command
    }
    failure.count += 1
    failures.set(key, failure)
  }
  for (const { count, command } of failures.values()) {
    if (count > 1) {
      issues.push(
        `session repeatedly failed the same canonical tool call: ${command}`
      )
    }
  }
}

function auditRepeatedPageRenders(
  invocations: AuditedToolInvocation[],
  issues: string[]
): void {
  let workspaceGeneration = 0
  const observed = new Map<string, number>()
  for (const invocation of invocations) {
    if (invocation.entry.status === 'completed' &&
      invocationMutatesWorkspace(invocation)) {
      workspaceGeneration += 1
      continue
    }
    if (invocation.entry.status !== 'completed' ||
      invocation.command !== 'render.page' ||
      invocation.entry.imageDelivery !== 'included') {
      continue
    }
    const page = invocation.args.page
    const ppi = invocation.args.ppi ?? 'default'
    if (typeof page !== 'number' || !Number.isInteger(page) || page < 1) continue
    const key = `${page}\u0000${String(ppi)}`
    if (observed.get(key) === workspaceGeneration) {
      issues.push(
        `session repeated render.page for page ${page} at ${String(ppi)} PPI ` +
        'without a workspace mutation'
      )
      continue
    }
    observed.set(key, workspaceGeneration)
  }
}

function successfulCompileReceipt(value: unknown, command: string): boolean {
  if (typeof value !== 'string') return false
  return command === 'document.validate'
    ? value.includes('Compilation succeeded:')
    : value.includes('Document compiled:')
}

function readSummaryPageCount(value: unknown): number | null {
  if (typeof value !== 'string') return null
  const match = /Document compiled:[^\n]*;\s*(\d+)\s+page\(s\)\./iu.exec(value)
  if (!match) return null
  const count = Number(match[1])
  return Number.isInteger(count) && count > 0 ? count : null
}
