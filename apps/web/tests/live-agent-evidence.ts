import { posix } from 'node:path'

import type {
  PersistedWorkspaceRecord
} from '@tylina/editor-host/workspace-persistence'
import type {
  WebLiveAgentCase
} from '../../../benchmarks/agent/web-live-agent-cases.mjs'

type UnknownRecord = Record<string, unknown>

function record(value: unknown): UnknownRecord | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as UnknownRecord
    : null
}

function evidenceSegment(value: string): string {
  const segment = value.normalize('NFKC').trim()
    .replace(/[^a-z0-9._-]+/giu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, 96)
  return segment && segment !== '.' && segment !== '..' ? segment : 'unknown'
}

export function createWebLiveAgentRunName({
  startedAt,
  model,
  browser,
  profile,
  run
}: {
  startedAt: string
  model: string
  browser: string
  profile: string
  run: string
}): string {
  const timestamp = new Date(startedAt)
  if (!Number.isFinite(timestamp.valueOf())) {
    throw new Error('The Web live Agent evidence start time is invalid')
  }
  const utc = timestamp.toISOString().replaceAll(':', '-').replaceAll('.', '-')
  return [utc, model, browser, profile, run].map(evidenceSegment).join('--')
}

function relativeWorkspacePath(workspace: PersistedWorkspaceRecord, path: string): string {
  const relative = posix.relative(workspace.rootPath, path)
  const normalized = posix.normalize(relative)
  if (!relative || normalized !== relative || posix.isAbsolute(relative) ||
    relative === '..' || relative.startsWith('../')) {
    throw new Error(`Workspace evidence path escapes its root: ${path}`)
  }
  return relative
}

export function collectWebLiveAgentTextFiles(workspace: PersistedWorkspaceRecord) {
  return Object.values(workspace.files).map((file) => ({
    path: relativeWorkspacePath(workspace, file.path),
    contents: file.contents
  })).sort((left, right) => left.path.localeCompare(right.path))
}

export function summarizeWebLiveAgentWorkspace(workspace: PersistedWorkspaceRecord) {
  const encoder = new TextEncoder()
  const relative = (path: string | null) => path
    ? relativeWorkspacePath(workspace, path)
    : null
  return {
    mainFile: relative(workspace.mainFilePath),
    activeFile: relative(workspace.activeSourceFilePath),
    files: collectWebLiveAgentTextFiles(workspace).map((file) => ({
      path: file.path,
      characters: file.contents.length,
      bytes: encoder.encode(file.contents).byteLength
    })),
    folders: (workspace.folders ?? []).map((path) =>
      relativeWorkspacePath(workspace, path)
    ).sort(),
    resources: Object.values(workspace.resources).map((resource) => ({
      path: relativeWorkspacePath(workspace, resource.path),
      kind: resource.kind,
      bytes: resource.contentsBase64
        ? Buffer.from(resource.contentsBase64, 'base64').byteLength
        : 0
    })).sort((left, right) => left.path.localeCompare(right.path))
  }
}

interface WebLiveAgentWorkspaceSummary {
  mainFile: string | null
  files: Array<{ path: string }>
  folders: string[]
  resources: Array<{ path: string }>
}

export function auditWebLiveAgentWorkspace({
  testCase,
  initialWorkspace,
  finalWorkspace
}: {
  testCase: WebLiveAgentCase
  initialWorkspace: WebLiveAgentWorkspaceSummary
  finalWorkspace: WebLiveAgentWorkspaceSummary
}): string[] {
  const issues: string[] = []
  if (finalWorkspace.files.length !== testCase.expectedFinalTextFileCount) {
    issues.push(
      `final workspace has ${finalWorkspace.files.length} text file(s); ` +
      `expected ${testCase.expectedFinalTextFileCount}`
    )
  }
  if (finalWorkspace.resources.length !== testCase.expectedFinalResourceCount) {
    issues.push(
      `final workspace has ${finalWorkspace.resources.length} resource file(s); ` +
      `expected ${testCase.expectedFinalResourceCount}`
    )
  }
  if (finalWorkspace.folders.length > testCase.maxFinalFolderCount) {
    issues.push(
      `final workspace has ${finalWorkspace.folders.length} folder(s); ` +
      `limit is ${testCase.maxFinalFolderCount}`
    )
  }
  const initialFiles = new Set(initialWorkspace.files.map(({ path }) => path))
  const initialResources = new Set(
    initialWorkspace.resources.map(({ path }) => path)
  )
  const initialFolders = new Set(initialWorkspace.folders)
  for (const path of initialFiles) {
    if (!finalWorkspace.files.some((file) => file.path === path)) {
      issues.push(`final workspace removed initial text file: ${path}`)
    }
  }
  if (!finalWorkspace.mainFile) return issues
  const mainDirectory = posix.dirname(finalWorkspace.mainFile)
  for (const { path } of finalWorkspace.files) {
    if (!initialFiles.has(path) && posix.dirname(path) !== mainDirectory) {
      issues.push(`new text file is outside the final main directory: ${path}`)
    }
  }
  for (const { path } of finalWorkspace.resources) {
    if (!initialResources.has(path) && posix.dirname(path) !== mainDirectory) {
      issues.push(`new resource is outside the final main directory: ${path}`)
    }
  }
  for (const path of finalWorkspace.folders) {
    if (initialFolders.has(path) || isWorkspaceAncestor(path, mainDirectory)) {
      continue
    }
    issues.push(`final workspace retains an unrelated folder: ${path}`)
  }
  return issues
}

function isWorkspaceAncestor(path: string, descendant: string): boolean {
  const relative = posix.relative(path, descendant)
  return relative === '' || (!posix.isAbsolute(relative) &&
    relative !== '..' && !relative.startsWith('../'))
}

export function readWebLiveAgentMetrics(value: unknown, durationMs: number) {
  const root = record(value)
  const session = record(root?.session)
  const usage = record(session?.usage)
  const entries = Array.isArray(root?.entries) ? root.entries.map(record) : []
  const tools = entries.filter((entry) => entry?.kind === 'tool')
  const responseTrace = readResponseTrace(entries)
  const reasoningCharacters = responseTrace.reduce(
    (total, response) => total + response.reasoningCharacters,
    0
  )
  const visibleCharacters = responseTrace.reduce(
    (total, response) => total + response.visibleCharacters,
    0
  )
  return {
    durationMs: Math.round(durationMs),
    modelAttempts: number(usage?.attempts),
    inputTokens: number(usage?.input),
    outputTokens: number(usage?.output),
    totalTokens: number(usage?.total),
    toolCalls: tools.length,
    failedToolCalls: tools.filter((entry) => entry?.status === 'failed').length,
    completedToolCalls: tools.filter((entry) => entry?.status === 'completed').length,
    reasoningCharacters,
    visibleCharacters,
    reasoningCharacterShare: reasoningCharacters + visibleCharacters > 0
      ? reasoningCharacters / (reasoningCharacters + visibleCharacters)
      : null,
    responseTrace
  }
}

function readResponseTrace(entries: Array<UnknownRecord | null>) {
  const responses = new Map<string, {
    index: number
    reasoningCharacters: number
    visibleCharacters: number
    toolCalls: number
    failedToolCalls: number
    workspaceMutations: number
  }>()
  for (const entry of entries) {
    if (!entry || !['thought', 'agent', 'tool'].includes(String(entry.kind))) {
      continue
    }
    const id = typeof entry.id === 'string' ? entry.id.split(':', 1)[0] : null
    if (!id) continue
    let response = responses.get(id)
    if (!response) {
      response = {
        index: responses.size + 1,
        reasoningCharacters: 0,
        visibleCharacters: 0,
        toolCalls: 0,
        failedToolCalls: 0,
        workspaceMutations: 0
      }
      responses.set(id, response)
    }
    const text = typeof entry.text === 'string' ? entry.text.length : 0
    if (entry.kind === 'thought') response.reasoningCharacters += text
    else if (entry.kind === 'agent') response.visibleCharacters += text
    else if (entry.kind === 'tool') {
      response.toolCalls += 1
      if (entry.status === 'failed') response.failedToolCalls += 1
      if (entry.mutatesWorkspace === true) response.workspaceMutations += 1
    }
  }
  return [...responses.values()]
}

export function auditWebLiveAgentEvidence(value: unknown, secrets: string[] = []): string[] {
  const serialized = JSON.stringify(value)
  const issues: string[] = []
  if (/(?:data:image\/|;base64,)/iu.test(serialized)) {
    issues.push('evidence contains inline image bytes')
  }
  if (containsPrivateProviderState(value)) {
    issues.push('evidence contains private provider state')
  }
  if (secrets.some((secret) => secret && serialized.includes(secret))) {
    issues.push('evidence contains a configured secret')
  }
  return issues
}

const privateProviderFields = new Set([
  'apikey', 'authorization', 'modelcatalog', 'messages'
])
const providerStateOwners = new Set(['provider', 'session', 'sessionlog'])

function containsPrivateProviderState(value: unknown): boolean {
  const root = record(value)
  const rootOwnsProviderState = root?.format === 'tylina-agent-session-log'
  const pending: Array<{ value: unknown; owned: boolean }> = [{
    value,
    owned: rootOwnsProviderState
  }]
  while (pending.length > 0) {
    const current = pending.pop()!
    if (Array.isArray(current.value)) {
      for (const item of current.value) {
        pending.push({ value: item, owned: current.owned })
      }
      continue
    }
    const item = record(current.value)
    if (!item) continue
    for (const [key, nested] of Object.entries(item)) {
      const normalizedKey = key.toLocaleLowerCase('en-US')
      if (current.owned && privateProviderFields.has(normalizedKey)) return true
      pending.push({
        value: nested,
        owned: current.owned || providerStateOwners.has(normalizedKey)
      })
    }
  }
  return false
}

function number(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}
