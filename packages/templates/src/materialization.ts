import type { TemplateCatalogPackage } from '@tylina/editor-host/template-gallery'
import { normalizePortableRelativePath, joinTemplatePath } from '@tylina/templates/paths'

export const MAX_MATERIALIZED_TEMPLATE_FILES = 2_048
export const MAX_MATERIALIZED_TEMPLATE_FILE_BYTES = 64 * 1_024 * 1_024
export const MAX_MATERIALIZED_TEMPLATE_TOTAL_BYTES = 256 * 1_024 * 1_024
export class TemplateMaterializationConflict extends Error {
  constructor(readonly conflicts: string[]) {
    super('Template conflicts with existing different workspace files.')
  }
}

/** Placement policy is shared; hosts classify their own filesystem or canonical snapshot. */
export async function chooseTemplateMaterializationPlan<P extends { destination: string; conflicts: string[] }>({
  template, destination, planAt
}: {
  template: TemplateCatalogPackage
  destination?: string
  planAt(destination: string): Promise<P>
}): Promise<{ plan: P; relocated: boolean; avoidedConflicts: string[] }> {
  const requested = destination === undefined ? null
    : normalizePortableRelativePath(destination, 'Template destination', { allowRoot: true })
  const root = await planAt(requested ?? '.')
  if (!root.conflicts.length) return { plan: root, relocated: false, avoidedConflicts: [] }
  if (requested !== null) throw new TemplateMaterializationConflict(root.conflicts)
  const parent = template.source === 'tylina-slides' ? 'themes' : 'templates'
  const templatePath = normalizePortableRelativePath(template.template.path, 'Template path', { allowRoot: true })
  const name = template.source === 'typst-universe' || templatePath === '.' ? template.name : templatePath.split('/').at(-1)!
  const normalized = normalizePortableRelativePath(name, 'Template directory name')
  if (normalized !== name || normalized.includes('/')) throw new Error('Template directory name must be one portable path segment')
  for (let attempt = 1; attempt <= 100; attempt++) {
    const plan = await planAt(joinTemplatePath(parent, attempt === 1 ? name : `${name}-${attempt}`))
    if (!plan.conflicts.length) return { plan, relocated: true, avoidedConflicts: root.conflicts }
  }
  throw new Error('Unable to find a conflict-free template destination')
}
