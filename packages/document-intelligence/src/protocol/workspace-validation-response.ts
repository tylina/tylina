import type { WorkspaceDiagnostic, WorkspaceDiagnosticPosition, WorkspaceDiagnosticRange, WorkspaceState, WorkspaceValidation } from '../index'

export function expectWorkspaceValidation(
  workspace: WorkspaceState,
  response: unknown,
  ownsDiskPath?: (rootPath: string, filePath: string) => boolean
): WorkspaceValidation {
  if (
    !isRecord(response) ||
    !isRecord(response.workspaceValidation) ||
    typeof response.workspaceValidation.valid !== 'boolean' ||
    (response.workspaceValidation.error !== undefined &&
      typeof response.workspaceValidation.error !== 'string')
  ) {
    throw new Error('Tinymist sidecar response did not include workspace validation')
  }
  const validation = response.workspaceValidation
  const diagnostics = validation.diagnostics === undefined
    ? []
    : expectWorkspaceDiagnostics(workspace, validation.diagnostics, ownsDiskPath)
  const diagnosticCount = validation.diagnosticCount
  if (
    diagnosticCount !== undefined &&
    (typeof diagnosticCount !== 'number' ||
      !Number.isInteger(diagnosticCount) ||
      diagnosticCount < diagnostics.length)
  ) {
    throw new Error('Tinymist sidecar returned an invalid diagnostic count')
  }
  const diagnosticsTruncated = validation.diagnosticsTruncated
  if (
    diagnosticsTruncated !== undefined &&
    typeof diagnosticsTruncated !== 'boolean'
  ) {
    throw new Error('Tinymist sidecar returned invalid diagnostic truncation metadata')
  }
  const error = typeof validation.error === 'string'
    ? validation.error
    : undefined

  return {
    valid: validation.valid as boolean,
    ...(error ? { error } : {}),
    ...(diagnostics.length > 0 ? { diagnostics } : {}),
    ...(diagnosticCount !== undefined
      ? { diagnosticCount }
      : {}),
    ...(diagnosticsTruncated !== undefined
      ? { diagnosticsTruncated }
      : {})
  }
}

function expectWorkspaceDiagnostics(
  workspace: WorkspaceState,
  value: unknown,
  ownsDiskPath?: (rootPath: string, filePath: string) => boolean
): WorkspaceDiagnostic[] {
  if (!Array.isArray(value)) {
    throw new Error('Tinymist sidecar returned invalid workspace diagnostics')
  }
  return value.map((diagnostic) => {
    if (
      !isRecord(diagnostic) ||
      (diagnostic.severity !== 'error' && diagnostic.severity !== 'warning') ||
      typeof diagnostic.message !== 'string' ||
      (diagnostic.hints !== undefined &&
        (!Array.isArray(diagnostic.hints) ||
          diagnostic.hints.some((hint) => typeof hint !== 'string'))) ||
      (diagnostic.range !== undefined && !isRecord(diagnostic.range))
    ) {
      throw new Error('Tinymist sidecar returned an invalid workspace diagnostic')
    }
    return {
      severity: diagnostic.severity,
      message: diagnostic.message,
      ...(diagnostic.hints?.length ? { hints: [...diagnostic.hints] as string[] } : {}),
      ...(diagnostic.range
        ? { range: expectWorkspaceDiagnosticRange(workspace, diagnostic.range, ownsDiskPath) }
        : {})
    }
  })
}

function expectWorkspaceDiagnosticRange(
  workspace: WorkspaceState,
  value: Record<string, unknown>,
  ownsDiskPath?: (rootPath: string, filePath: string) => boolean
): WorkspaceDiagnosticRange {
  const filePath = value.filePath
  if (
    typeof filePath !== 'string' ||
    !isWorkspaceDiagnosticPath(workspace, filePath, ownsDiskPath) ||
    !isRecord(value.start) ||
    !isRecord(value.end)
  ) {
    throw new Error('Tinymist sidecar returned an invalid diagnostic source range')
  }
  const start = expectWorkspaceDiagnosticPosition(value.start)
  const end = expectWorkspaceDiagnosticPosition(value.end)
  if (end.offset < start.offset) {
    throw new Error('Tinymist sidecar returned an inverted diagnostic source range')
  }
  return { filePath, start, end }
}

function isWorkspaceDiagnosticPath(
  workspace: WorkspaceState,
  filePath: string,
  ownsDiskPath?: (rootPath: string, filePath: string) => boolean
): boolean {
  if (
    Object.hasOwn(workspace.files, filePath) ||
    workspace.filePaths?.includes(filePath)
  ) {
    return true
  }
  if (workspace.rootAccess !== 'filesystem') {
    return false
  }

  return ownsDiskPath?.(workspace.rootPath, filePath) ?? false
}

function expectWorkspaceDiagnosticPosition(
  value: Record<string, unknown>
): WorkspaceDiagnosticPosition {
  const { offset, line, column } = value
  if (
    typeof offset !== 'number' ||
    !Number.isInteger(offset) ||
    offset < 0 ||
    typeof line !== 'number' ||
    !Number.isInteger(line) ||
    line < 0 ||
    typeof column !== 'number' ||
    !Number.isInteger(column) ||
    column < 0
  ) {
    throw new Error('Tinymist sidecar returned an invalid diagnostic source position')
  }
  return { offset, line, column }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
