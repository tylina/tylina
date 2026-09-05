import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import { createWorkspacePathChild, createWorkspacePathKey, createWorkspacePathRelative,
  isWorkspacePathAtOrInside } from '@tylina/editor-host/workspace-path'

/** Preserve every template-relative path inside an unused directory. Never merge with user files. */
export function planTemplateInsertion({ prepared, rootPath, name, occupiedPaths }: {
  prepared: PersistedWorkspaceRecord
  rootPath: string
  name: string
  occupiedPaths: readonly string[]
}) {
  // The catalog owns the name, but it must still be exactly one portable path component.
  if (!name || name.includes('/') || name.includes('\\')) throw new Error('Invalid template name')
  createWorkspacePathChild({ rootPath, relativePath: name })
  const occupied = new Set(occupiedPaths.map(createWorkspacePathKey))
  let base = 'templates'
  for (let index = 2; occupied.has(createWorkspacePathKey(createWorkspacePathChild({ rootPath, relativePath: base }))); index++) {
    base = `templates-${index}`
  }
  let destination = createWorkspacePathChild({ rootPath, relativePath: `${base}/${name}` })
  for (let index = 2; occupiedPaths.some((path) => isWorkspacePathAtOrInside(path, destination)); index++) {
    destination = createWorkspacePathChild({ rootPath, relativePath: `${base}/${name}-${index}` })
  }
  const mapped = new Set<string>()
  const map = (path: string) => {
    const relativePath = createWorkspacePathRelative({ rootPath: prepared.rootPath, path })
    if (!relativePath) throw new Error('Template file is outside its prepared directory')
    return createWorkspacePathChild({ rootPath: destination, relativePath })
  }
  const unique = (path: string) => {
    const result = map(path)
    const key = createWorkspacePathKey(result)
    if (mapped.has(key)) throw new Error('Template contains conflicting file paths')
    mapped.add(key)
    return result
  }
  const files = Object.entries(prepared.files).map(([path, file]) => ({ path: unique(path), contents: file.contents }))
  const resources = Object.entries(prepared.resources).map(([path, resource]) => {
    if (resource.contentsBase64 === undefined) throw new Error('Template resource has no content')
    return { ...resource, path: unique(path) }
  })
  if (!prepared.mainFilePath || !prepared.files[prepared.mainFilePath]) throw new Error('Template entrypoint is missing')
  return { destination, entrypoint: map(prepared.mainFilePath), files, resources }
}
