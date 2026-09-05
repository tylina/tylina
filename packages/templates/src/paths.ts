import { URI, Utils } from 'vscode-uri'

const templateRoot = URI.from({ scheme: 'file', path: '/__tylina_template__/' })

/** Package paths are portable file paths. Percent signs and hashes are literal filename data. */
export function normalizePortableRelativePath(value: string, label: string,
  { allowRoot = false }: { allowRoot?: boolean } = {}): string {
  let absolute: URL | null = null
  try { absolute = new URL(value) } catch { /* A relative file path has no URL scheme. */ }
  if (!value || absolute || value.startsWith('/') || value.includes('\\') || value.includes('\0')) {
    throw new Error(`${label} must be a portable relative path: ${value}`)
  }
  const resolved = Utils.resolvePath(templateRoot, value).path
  const path = resolved.endsWith('/') ? resolved.slice(0, -1) : resolved
  if (path === templateRoot.path.slice(0, -1)) {
    if (allowRoot) return '.'
    throw new Error(`${label} must name a file: ${value}`)
  }
  if (!path.startsWith(templateRoot.path)) throw new Error(`${label} is outside the template directory: ${value}`)
  return path.slice(templateRoot.path.length)
}

export function joinTemplatePath(directory: string, path: string): string {
  return normalizePortableRelativePath(directory === '.' ? path : `${directory}/${path}`, 'Template path')
}
