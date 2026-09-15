/** Internal editor transport; the public Agent entry remains the single `tylina` command gateway. */
export const WORKSPACE_FILE_TOOLS = ['tylina_list_files', 'tylina_read_file', 'tylina_write_file',
  'tylina_save_workspace', 'tylina_edit_file', 'tylina_delete_files', 'tylina_write_resource',
  'tylina_write_import'] as const
export interface WorkspaceFileCommand {
  kind: 'file-command'
  tool: (typeof WORKSPACE_FILE_TOOLS)[number]
  args: Record<string, unknown>
}
export type WorkspaceFileCommandHandler = (request: WorkspaceFileCommand, signal?: AbortSignal) => Promise<Record<string, unknown>>
export function normalizeWorkspaceFileCommand(value: unknown): WorkspaceFileCommand | null {
  if (!value || typeof value !== 'object') return null
  const c = value as Record<string, unknown>
  if (c.kind !== 'file-command' || !WORKSPACE_FILE_TOOLS.includes(c.tool as WorkspaceFileCommand['tool']) ||
    !c.args || typeof c.args !== 'object' || Array.isArray(c.args)) return null
  return { kind: 'file-command', tool: c.tool as WorkspaceFileCommand['tool'], args: c.args as Record<string, unknown> }
}
