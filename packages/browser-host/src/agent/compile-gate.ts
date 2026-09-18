import type { TylinaMcpIntelligence } from '@tylina/agent-tools/ports'
import { createMemoryMcpWorkspaceSnapshot } from '@tylina/agent-tools/memory-snapshot'
import { createTylinaMcpDisplayRelativePath } from '@tylina/agent-tools/workspace-paths'
import { createWorkspacePathChild } from '@tylina/editor-host/workspace-path'
import type { WorkspaceValidation } from '@tylina/document-intelligence'

import type { createAgentWorkspace } from './workspace'

interface CompileGateOptions {
  rootPath: string
  workspace: ReturnType<typeof createAgentWorkspace>
  intelligence: TylinaMcpIntelligence
}

export interface BrowserAgentCompileAdmission {
  compileCheck: 'passed' | 'unavailable-no-main'
  expectedSourceRevision?: number
}

/** Validate candidate bytes before the canonical workspace transaction. */
export function createBrowserAgentCompileGate({
  rootPath,
  workspace,
  intelligence
}: CompileGateOptions) {
  return async (request: {
    filePath: string
    content: string | null
  }, signal?: AbortSignal): Promise<BrowserAgentCompileAdmission> => {
    signal?.throwIfAborted()
    const current = workspace.snapshot()
    const identity = workspace.sourceIdentity()
    if (!identity || identity.rootPath !== rootPath) {
      throw new Error('The Agent workspace is no longer open')
    }
    const mainFilePath = current.mainFilePath
    if (!mainFilePath || !current.files[mainFilePath]) {
      return {
        compileCheck: 'unavailable-no-main',
        expectedSourceRevision: identity.sourceRevision
      }
    }
    const path = createWorkspacePathChild({
      rootPath,
      relativePath: request.filePath
    })
    const candidate = {
      ...current,
      files: { ...current.files },
      resources: { ...current.resources },
      filePaths: current.filePaths ? [...current.filePaths] : undefined
    }
    delete candidate.files[path]
    delete candidate.resources[path]
    if (request.content !== null) {
      candidate.files[path] = { path, contents: request.content }
    }
    const entries = new Set(candidate.filePaths ?? [])
    if (request.content === null) entries.delete(path)
    else entries.add(path)
    candidate.filePaths = [
      ...new Set([...entries, ...Object.keys(candidate.files), ...Object.keys(candidate.resources)])
    ].sort()

    const candidateValidation = await validate(candidate, mainFilePath, signal)
    ensureUnchanged(workspace, identity)
    if (candidateValidation.valid) {
      return {
        compileCheck: 'passed',
        expectedSourceRevision: identity.sourceRevision
      }
    }

    const baselineValidation = await validate(current, mainFilePath, signal)
    ensureUnchanged(workspace, identity)
    const detail = formatCandidateFailure(rootPath, candidateValidation)
    if (!baselineValidation.valid) {
      throw new Error(
        `The change was not applied because the current main document already fails to compile ` +
        `and the candidate still fails: ${bounded(detail)}. Complete the repair in one change, ` +
        `or set allow_compile_errors=true only for an intentional intermediate step.`
      )
    }
    throw new Error(
      `The change was not applied because it would make the current main document fail to compile: ${
        bounded(detail)
      }. Fix the candidate, or set allow_compile_errors=true only for an intentional intermediate step.`
    )
  }

  async function validate(
    snapshot: ReturnType<typeof workspace.snapshot>,
    mainFilePath: string,
    signal?: AbortSignal
  ) {
    const materialized = await createMemoryMcpWorkspaceSnapshot(snapshot, {
      rootPath,
      mainFilePath,
      signal
    })
    if (!materialized.workspace) {
      return { valid: false, error: 'the current main file would be unavailable' }
    }
    return intelligence.validateWorkspace({ workspace: materialized.workspace }, signal)
  }
}

function ensureUnchanged(
  workspace: ReturnType<typeof createAgentWorkspace>,
  expected: { rootPath: string; sourceRevision: number }
): void {
  const current = workspace.sourceIdentity()
  if (!current || current.rootPath !== expected.rootPath ||
    current.sourceRevision !== expected.sourceRevision) {
    throw new Error('The workspace changed while the edit candidate was compiling. Read it again before editing.')
  }
}

function bounded(value: string): string {
  return value.length <= 2_000 ? value : `${value.slice(0, 2_000)}…`
}

function formatCandidateFailure(rootPath: string, validation: WorkspaceValidation): string {
  const diagnostics = validation.diagnostics?.slice(0, 8) ?? []
  if (!diagnostics.length) {
    return bounded(validation.error || 'the candidate did not compile')
  }
  const lines = diagnostics.map((diagnostic) => {
    let location = ''
    if (diagnostic.range) {
      try {
        const file = createTylinaMcpDisplayRelativePath(
          rootPath,
          diagnostic.range.filePath
        )
        location = `${file}:${diagnostic.range.start.line + 1}:${diagnostic.range.start.column + 1}: `
      } catch {
        // An out-of-workspace diagnostic is still useful without exposing its provider path.
      }
    }
    const hints = diagnostic.hints?.slice(0, 3).map((hint) => bounded(hint)).join('; ')
    return `${location}${bounded(diagnostic.message)}${hints ? ` (${hints})` : ''}`
  })
  if ((validation.diagnostics?.length ?? 0) > diagnostics.length) {
    lines.push(`${validation.diagnostics!.length - diagnostics.length} additional diagnostic(s) omitted`)
  }
  return bounded(lines.join('\n'))
}
