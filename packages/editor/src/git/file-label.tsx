import { createWorkspacePathBasename, createWorkspacePathParent } from '@tylina/editor-host/workspace-path'

export function GitFileLabel({ path }: { path: string }) {
  const name = createWorkspacePathBasename(path), parent = createWorkspacePathParent(path)
  return <span className="gitFileLabel"><span>{name}</span>{parent && parent !== '.' ? <small>{parent}</small> : null}</span>
}
