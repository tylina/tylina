import { createWorkspacePathBasename, createWorkspacePathExtension } from './workspace-path'

export function createOutputBaseName(path: string): string {
  const name = createWorkspacePathBasename(path)
  const extension = createWorkspacePathExtension(path)
  return (extension ? name.slice(0, -extension.length) : name) || 'document'
}

export function createPageFileStem({ template, outputBaseName, page, totalPages }: {
  template?: string; outputBaseName: string; page: number; totalPages: number
}): string {
  const width = Math.max(1, String(Math.max(1, totalPages)).length)
  const source = template?.trim() || `${outputBaseName}-{0p}`
  const formatted = source
    .replaceAll('{0p}', String(page).padStart(width, '0'))
    .replaceAll('{p}', String(page))
    .replaceAll('{n}', String(page).padStart(width, '0'))
    .replaceAll('{t}', String(totalPages))
  const name = createWorkspacePathBasename(formatted)
  // A page template is a filename stem; dots in titles are not extensions.
  const safeName = createSafeFileStem(name)
  return safeName || `${outputBaseName}-${String(page).padStart(width, '0')}`
}

export function createSafeFileStem(name: string): string {
  return name.replace(/[<>:"/\\|?*\u0000-\u001f]/gu, '-').trim()
}

export function normalizeExportExtension(extension: string): string {
  const value = extension.trim().replace(/^\.+/u, '').replace(/[^a-zA-Z0-9]+/gu, '')
  if (!value) throw new Error('Export file extension is missing')
  return value
}
