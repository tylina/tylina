export function readWorkspaceMainSource(workspace: {
  mainFilePath: string
  files: Readonly<Record<string, { contents: string }>>
}): string {
  const source = workspace.files[workspace.mainFilePath]?.contents
  if (source === undefined) {
    throw new Error(`Workspace main source does not exist: ${workspace.mainFilePath}`)
  }
  return source
}
