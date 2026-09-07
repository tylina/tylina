/** Paths whose canonical bytes are already admitted, including resources kept for edit/Undo. */
export function materializedWorkspaceFilePaths(workspace: {
  files: Record<string, unknown>
  resources: Record<string, { contentsBase64?: string }>
}): string[] {
  return [...new Set([...Object.keys(workspace.files), ...Object.entries(workspace.resources)
    .filter(([, resource]) => resource.contentsBase64 !== undefined).map(([path]) => path)])]
}
