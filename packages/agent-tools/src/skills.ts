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
export type ReadTylinaMcpSkillResource = (request: { path: string }) => Promise<TylinaMcpSkillResourceResult>
export function skillResourceMediaType(path: string): string | undefined {
  return isCanonicalVirtualWorkspaceRelativePath(path) ? MEDIA_TYPES.get(createWorkspacePathExtension(path).toLowerCase()) : undefined
}
export async function loadCoreSkillInstructions(read: ReadTylinaMcpSkillResource): Promise<string> {
  const result = await read({ path: 'typst-authoring/SKILL.md' })
  if (!result.available) throw new Error(`Typst authoring core is unavailable: ${result.error}`)
  return result.content
}

/** The host owns trusted bytes; path, size, decoding and result semantics are shared. */
export function createSkillResourceReader(options: {
  read(path: string, limit: number): Promise<Uint8Array<ArrayBuffer>>
}): ReadTylinaMcpSkillResource {
  return async ({ path }) => {
    const unavailable = (error: string): TylinaMcpSkillResourceResult => ({ available: false, path, error })
    if (!isCanonicalVirtualWorkspaceRelativePath(path)) return unavailable('Skill resource path is invalid')
    const mediaType = skillResourceMediaType(path)
    if (!mediaType) return unavailable('Skill resource is not a supported text file')
    try {
      const bytes = await options.read(path, MAX_MCP_SKILL_RESOURCE_BYTES)
      if (bytes.length > MAX_MCP_SKILL_RESOURCE_BYTES) return unavailable('Skill resource exceeds the read limit')
      let content: string
      try { content = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes) }
      catch { return unavailable('Skill resource is not valid UTF-8 text') }
      return { available: true, path, mediaType, bytes: bytes.length, content }
    } catch { return unavailable('Skill resource is unavailable') }
  }
}

export interface SkillResourceAsset { path: string; asset: string; bytes: number; sha256: string }
export interface SkillResourceManifest {
  version: 1
  collection: CoreSkillCollectionDescriptor
  resources: SkillResourceAsset[]
}
