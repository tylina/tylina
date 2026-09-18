import { createWorkspacePathExtension } from '@tylina/editor-host/workspace-path'
import { isCanonicalVirtualWorkspaceRelativePath } from '@tylina/editor-host/virtual-workspace-path'
import type { CoreSkillCollectionDescriptor } from './core-skill-collection'

export const MAX_MCP_SKILL_RESOURCE_BYTES = 128 * 1024
const MEDIA_TYPES = new Map([
  ['.bib', 'application/x-bibtex'], ['.json', 'application/json'], ['.md', 'text/markdown'],
  ['.toml', 'application/toml'], ['.txt', 'text/plain'], ['.typ', 'text/x-typst'],
  ['.yaml', 'application/yaml'], ['.yml', 'application/yaml']
])
export type TylinaMcpSkillResourceResult = {
  available: true; path: string; mediaType: string; bytes: number; content: string
} | { available: false; path: string; error: string }
export type ReadTylinaMcpSkillResource = (
  request: { path: string },
  signal?: AbortSignal
) => Promise<TylinaMcpSkillResourceResult>
export function skillResourceMediaType(path: string): string | undefined {
  return isCanonicalVirtualWorkspaceRelativePath(path) ? MEDIA_TYPES.get(createWorkspacePathExtension(path).toLowerCase()) : undefined
}
export async function loadCoreSkillInstructions(
  read: ReadTylinaMcpSkillResource,
  signal?: AbortSignal
): Promise<string> {
  const request = { path: 'typst-authoring/SKILL.md' }
  const result = await (signal ? read(request, signal) : read(request))
  signal?.throwIfAborted()
  if (!result.available) throw new Error(`Typst authoring core is unavailable: ${result.error}`)
  return result.content
}

/** The host owns trusted bytes; path, size, decoding and result semantics are shared. */
export function createSkillResourceReader(options: {
  read(path: string, limit: number, signal?: AbortSignal): Promise<Uint8Array<ArrayBuffer>>
}): ReadTylinaMcpSkillResource {
  return async ({ path }, signal) => {
    const unavailable = (error: string): TylinaMcpSkillResourceResult => ({ available: false, path, error })
    signal?.throwIfAborted()
    if (!isCanonicalVirtualWorkspaceRelativePath(path)) return unavailable('Skill resource path is invalid')
    const mediaType = skillResourceMediaType(path)
    if (!mediaType) return unavailable('Skill resource is not a supported text file')
    try {
      const operation = signal
        ? options.read(path, MAX_MCP_SKILL_RESOURCE_BYTES, signal)
        : options.read(path, MAX_MCP_SKILL_RESOURCE_BYTES)
      const bytes = await waitForSkillResource(operation, signal)
      signal?.throwIfAborted()
      if (bytes.length > MAX_MCP_SKILL_RESOURCE_BYTES) return unavailable('Skill resource exceeds the read limit')
      let content: string
      try { content = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes) }
      catch { return unavailable('Skill resource is not valid UTF-8 text') }
      return { available: true, path, mediaType, bytes: bytes.length, content }
    } catch {
      signal?.throwIfAborted()
      return unavailable('Skill resource is unavailable')
    }
  }
}

function waitForSkillResource<T>(operation: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return operation
  signal.throwIfAborted()
  return new Promise<T>((resolve, reject) => {
    const aborted = () => reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
    signal.addEventListener('abort', aborted, { once: true })
    operation.then(
      (value) => { signal.removeEventListener('abort', aborted); resolve(value) },
      (error) => { signal.removeEventListener('abort', aborted); reject(error) }
    )
  })
}

export interface SkillResourceAsset { path: string; asset: string; bytes: number; sha256: string }
export interface SkillResourceManifest {
  version: 1
  collection: CoreSkillCollectionDescriptor
  resources: SkillResourceAsset[]
}
