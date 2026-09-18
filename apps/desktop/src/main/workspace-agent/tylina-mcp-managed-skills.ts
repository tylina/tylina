import { isCanonicalVirtualWorkspaceRelativePath } from '@tylina/editor-host/virtual-workspace-path'
import type { TylinaMcpSkillResourceResult } from '@tylina/agent-tools/skills'
import { skillResourceMediaType } from '@tylina/agent-tools/skills'

export type TylinaMcpManagedSkillControlRequest =
  | { kind: 'list-managed-skills' }
  | { kind: 'read-managed-skill-resource'; path: string }

export interface TylinaMcpManagedSkillCatalogEntry {
  id: string
  scope: 'user' | 'workspace'
  path: string
  description: string
}

export type TylinaMcpManagedSkillControlResult =
  | { kind: 'list-managed-skills'; skills: TylinaMcpManagedSkillCatalogEntry[] }
  | { kind: 'read-managed-skill-resource'; result: TylinaMcpSkillResourceResult }

export function normalizeManagedSkillControlRequest(
  value: Record<string, unknown>
): TylinaMcpManagedSkillControlRequest | null {
  if (value.kind === 'list-managed-skills') return { kind: 'list-managed-skills' }
  if (
    value.kind === 'read-managed-skill-resource' &&
    typeof value.path === 'string' &&
    isManagedSkillResourcePath(value.path)
  ) {
    return { kind: 'read-managed-skill-resource', path: value.path }
  }
  return null
}

export function normalizeManagedSkillControlResult(
  value: unknown
): TylinaMcpManagedSkillControlResult | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Record<string, unknown>
  if (candidate.kind === 'list-managed-skills' && Array.isArray(candidate.skills) &&
    candidate.skills.length <= 64) {
    const skills = candidate.skills.filter(isManagedSkillCatalogEntry)
    return skills.length === candidate.skills.length &&
      new Set(skills.map((skill) => skill.path)).size === skills.length
      ? { kind: 'list-managed-skills', skills }
      : null
  }
  if (candidate.kind !== 'read-managed-skill-resource' ||
    !candidate.result || typeof candidate.result !== 'object') return null
  const result = candidate.result as Record<string, unknown>
  if (result.available === false && typeof result.path === 'string' &&
    isManagedSkillResourcePath(result.path) &&
    typeof result.error === 'string' && result.error.length > 0 && result.error.length <= 8_192) {
    return { kind: 'read-managed-skill-resource', result: {
      available: false,
      path: result.path,
      error: result.error
    } }
  }
  if (result.available === true && typeof result.path === 'string' &&
    isManagedSkillResourcePath(result.path) &&
    typeof result.mediaType === 'string' && Number.isSafeInteger(result.bytes) &&
    (result.bytes as number) >= 0 && (result.bytes as number) <= 128 * 1024 &&
    typeof result.content === 'string' && result.content.length <= 128 * 1024 &&
    result.mediaType === skillResourceMediaType(result.path)) {
    return { kind: 'read-managed-skill-resource', result: {
      available: true,
      path: result.path,
      mediaType: result.mediaType,
      bytes: result.bytes as number,
      content: result.content
    } }
  }
  return null
}

function isManagedSkillCatalogEntry(value: unknown): value is TylinaMcpManagedSkillCatalogEntry {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Record<string, unknown>
  return typeof candidate.id === 'string' &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(candidate.id) && candidate.id.length <= 64 &&
    (candidate.scope === 'user' || candidate.scope === 'workspace') &&
    typeof candidate.path === 'string' && isCanonicalVirtualWorkspaceRelativePath(candidate.path) &&
    candidate.path === `${candidate.scope}/${candidate.id}/SKILL.md` &&
    typeof candidate.description === 'string' &&
    candidate.description.trim() === candidate.description &&
    candidate.description.length > 0 && candidate.description.length <= 1024
}

function isManagedSkillResourcePath(path: string): boolean {
  return isCanonicalVirtualWorkspaceRelativePath(path) &&
    (path.startsWith('user/') || path.startsWith('workspace/'))
}
