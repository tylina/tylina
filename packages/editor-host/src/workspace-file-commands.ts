/** Internal editor transaction transport. These operations are never Agent tools. */
export const WORKSPACE_FILE_OPERATIONS = [
  'list',
  'read',
  'write',
  'save',
  'edit',
  'remove',
  'write-resource',
  'write-import'
] as const
export interface WorkspaceFileCommand {
  kind: 'file-command'
  operation: (typeof WORKSPACE_FILE_OPERATIONS)[number]
  args: Record<string, unknown>
  /** Internal optimistic-concurrency guard captured from the canonical source owner. */
  expectedSourceRevision?: number
}
export type WorkspaceFileCommandHandler = (request: WorkspaceFileCommand, signal?: AbortSignal) => Promise<Record<string, unknown>>
export function normalizeWorkspaceFileCommand(value: unknown): WorkspaceFileCommand | null {
  if (!value || typeof value !== 'object') return null
  const c = value as Record<string, unknown>
  if (c.kind !== 'file-command' ||
    !WORKSPACE_FILE_OPERATIONS.includes(c.operation as WorkspaceFileCommand['operation']) ||
    !c.args || typeof c.args !== 'object' || Array.isArray(c.args)) return null
  const expectedSourceRevision = c.expectedSourceRevision
  if (expectedSourceRevision !== undefined &&
    (!Number.isSafeInteger(expectedSourceRevision) || (expectedSourceRevision as number) < 0)) return null
  return {
    kind: 'file-command',
    operation: c.operation as WorkspaceFileCommand['operation'],
    args: c.args as Record<string, unknown>,
    ...(expectedSourceRevision === undefined
      ? {}
      : { expectedSourceRevision: expectedSourceRevision as number })
  }
}
