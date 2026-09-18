import bundledSkillsCatalog from '../../../integrations/tylina-skill/skills/catalog.json'

export const WORKSPACE_AGENT_SKILL_IDS = [
  'continue-writing',
  'improve-writing',
  'summarize-content',
  'organize-notes',
  'write-notes',
  'typst-authoring',
  'write-report',
  'write-academic-paper',
  'write-thesis',
  'research-literature',
  'audit-citations',
  'write-scientific-document',
  'review-scientific-notation',
  'typeset-linguistics',
  'review-linguistics',
  'write-office-document',
  'review-office-document',
  'write-assignment',
  'create-exam',
  'review-exam',
  'engrave-music',
  'review-music',
  'write-book',
  'quick-slides',
  'complex-slides',
  'write-cv',
  'create-poster',
  'create-social-cover',
  'typst-diagnostics',
  'review-academic',
  'write-math-proof',
  'review-math-proof',
  'write-theorem',
  'build-table',
  'clarify-table',
  'build-chart',
  'build-diagram',
  'write-pseudocode'
] as const

export const WORKSPACE_AGENT_SKILL_RESOURCE_IDS = [
  'typst-authoring',
  'typst-academic',
  'typst-thesis',
  'typst-research',
  'typst-science',
  'typst-linguistics',
  'typst-office',
  'typst-education',
  'typst-music',
  'typst-longform',
  'typst-slides',
  'typst-cv',
  'typst-poster',
  'typst-social-cover',
  'typst-theorems',
  'typst-tables',
  'typst-charts',
  'typst-diagrams',
  'typst-pseudocode'
] as const

export type WorkspaceAgentSkillId =
  (typeof WORKSPACE_AGENT_SKILL_IDS)[number]

export type WorkspaceAgentSkillResourceId =
  (typeof WORKSPACE_AGENT_SKILL_RESOURCE_IDS)[number]

export const WORKSPACE_AGENT_SKILL_INTENTS = [
  'create-or-edit',
  'transform-existing',
  'review',
  'diagnose'
] as const

export type WorkspaceAgentSkillIntent =
  (typeof WORKSPACE_AGENT_SKILL_INTENTS)[number]

export type WorkspaceAgentSkillTarget =
  | 'selection'
  | 'insertion'
  | 'document'
  | 'blank'

export interface WorkspaceAgentSkillInvocation {
  id: WorkspaceAgentSkillId
  target: WorkspaceAgentSkillTarget
}

const SKILL_IDS = new Set<string>(WORKSPACE_AGENT_SKILL_IDS)
const SKILL_TARGETS = new Set<string>([
  'selection',
  'insertion',
  'document',
  'blank'
])

interface BuiltInSkillCatalogEntry {
  id: string
  dependencies: string[]
}

interface BuiltInSkillCatalogEntrypoint {
  id: string
  skill: string
  mode: string
  intent: WorkspaceAgentSkillIntent
}

const CATALOG_SKILLS = new Map(
  (bundledSkillsCatalog.skills as BuiltInSkillCatalogEntry[])
    .map((skill) => [skill.id, skill] as const)
)

const CATALOG_ENTRYPOINTS = new Map(
  (bundledSkillsCatalog.entrypoints as BuiltInSkillCatalogEntrypoint[])
    .map((entrypoint) => [entrypoint.id, entrypoint] as const)
)

const LEGACY_SKILL_ID_ALIASES = new Map<string, WorkspaceAgentSkillId>([
  ['touying-slides', 'complex-slides']
])

const TARGET_GUIDANCE: Record<WorkspaceAgentSkillTarget, string> = {
  selection: [
    'The visible target is the source-backed selection attached to this message.',
    'Use it as the primary scope, but inspect the current file before editing because',
    'the captured source may be older than the workspace.',
    'A selection does not authorize replacing the surrounding document.'
  ].join(' '),
  insertion: [
    'The visible target is the source-backed insertion point attached to this message.',
    'Use its file, line, column, and bounded source anchors to locate the intended position,',
    'but inspect the current file before editing because the captured context may be older.',
    'Insert at that position unless the user explicitly requests a wider rewrite.'
  ].join(' '),
  document: [
    'The visible target is the current document context attached to this message.',
    'Continue in the current document and preserve its existing structure and style.',
    'A populated document is not a reason to create a separate artifact.',
    'Inspect the relevant source before editing and keep unrelated content intact.',
    'Document scope does not authorize whole-file replacement.'
  ].join(' '),
  blank: [
    'The current main document is blank, but that does not prove that the workspace is empty',
    'or that no template scaffold was already selected.',
    'Reuse an existing scaffold before choosing a new template.'
  ].join(' ')
}

const INTENT_GUIDANCE: Record<WorkspaceAgentSkillIntent, string> = {
  'create-or-edit': [
    'This mode may create content when the brief is sufficient or edit the current target.',
    'Preserve existing authored content by default; replacing a populated document requires',
    'explicit user intent. Creating a component inside the selected target is an in-place edit.',
    'Create a separate document or switch main only when the user asks for a separate artifact.'
  ].join(' '),
  'transform-existing': [
    'This mode requires existing target content or source material supplied by the user.',
    'If neither exists, ask for the missing source instead of inventing a replacement.',
    'Transforming a target does not authorize a whole-document overwrite.'
  ].join(' '),
  review: [
    'This mode reports on existing or supplied source and does not modify workspace files',
    'unless the user explicitly requests changes.'
  ].join(' '),
  diagnose: [
    'This mode diagnoses with real Tylina validation evidence, applies the smallest safe fix,',
    'and validates it unless the user explicitly requests diagnosis only.'
  ].join(' ')
}

export function normalizeWorkspaceAgentSkillInvocation(
  value: unknown
): WorkspaceAgentSkillInvocation | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Partial<WorkspaceAgentSkillInvocation>
  const normalizedId = typeof candidate.id === 'string'
    ? LEGACY_SKILL_ID_ALIASES.get(candidate.id) ?? candidate.id
    : null
  if (
    typeof normalizedId !== 'string' ||
    !SKILL_IDS.has(normalizedId) ||
    typeof candidate.target !== 'string' ||
    !SKILL_TARGETS.has(candidate.target)
  ) {
    return null
  }
  return {
    id: normalizedId as WorkspaceAgentSkillId,
    target: candidate.target as WorkspaceAgentSkillTarget
  }
}

export function getWorkspaceAgentSkillResourceIds(
  id: WorkspaceAgentSkillId
): readonly WorkspaceAgentSkillResourceId[] {
  const entrypoint = getWorkspaceAgentSkillEntrypoint(id)
  const ordered: string[] = []
  const visited = new Set<string>()
  const visiting = new Set<string>()

  const visit = (skillId: string): void => {
    if (visited.has(skillId)) return
    if (visiting.has(skillId)) {
      throw new Error(`Built-in Skill dependency cycle: ${skillId}`)
    }
    const skill = CATALOG_SKILLS.get(skillId)
    if (!skill) {
      throw new Error(`Built-in Skill is missing from catalog: ${skillId}`)
    }
    visiting.add(skillId)
    for (const dependency of skill.dependencies) visit(dependency)
    visiting.delete(skillId)
    visited.add(skillId)
    ordered.push(skillId)
  }

  visit(entrypoint.skill)
  return ordered as WorkspaceAgentSkillResourceId[]
}

export function getWorkspaceAgentSkillEntrypoint(
  id: WorkspaceAgentSkillId
): Readonly<BuiltInSkillCatalogEntrypoint> {
  const entrypoint = CATALOG_ENTRYPOINTS.get(id)
  if (!entrypoint) {
    throw new Error(`Built-in Skill entrypoint is missing from catalog: ${id}`)
  }
  return entrypoint
}

export function createWorkspaceAgentSkillInstruction(
  invocation: WorkspaceAgentSkillInvocation
): string {
  const entrypoint = getWorkspaceAgentSkillEntrypoint(invocation.id)
  const resourcePaths = getWorkspaceAgentSkillResourceIds(invocation.id)
    .filter((resourceId) => resourceId !== 'typst-authoring')
    .map((resourceId) => `${resourceId}/SKILL.md`)
  const domainResourceInstruction = resourcePaths.length === 0
    ? 'Tylina session instructions contain the shared document context.'
    : [
        `The selected Skill entrypoints are already loaded in this prompt: ${resourcePaths.join(', ')}.`,
        'Use their guidance directly; call skill.read only for an exact reference they point to when that detail is needed.',
        'Do not substitute a similarly named host or global Skill.'
      ].join(' ')
  return [
    `Tylina built-in Skill explicitly selected by the user: ${invocation.id}.`,
    `Apply mode ${entrypoint.mode} from the bundled ${entrypoint.skill} Skill.`,
    INTENT_GUIDANCE[entrypoint.intent],
    domainResourceInstruction,
    'When a template or package decision is unfamiliar, consult ' +
      '`typst-authoring/references/templates-and-packages.md` with skill.read. ' +
      'If the selected Skill already provides an exact recipe or demo, use it directly; otherwise ' +
      'use template.list or package.list to discover candidates, then inspect the returned spec before applying it. ' +
      'Do not repeat discovery for an exact candidate already present in the workspace or selected Skill. ' +
      'After template.create, use the returned entrypoint and destination: when materialization was relocated, ' +
      'continue editing that scaffold and call document.setMain for its entrypoint rather than leaving a duplicate ' +
      'unselected template tree beside the current document.',
    'Tylina capabilities use the `tylina` tool: {"command":"document.validate"} validates; ' +
      '{"command":"render.page","args":{"page":1}} returns a layout-readable 72 PPI page image. ' +
      'Request an explicit higher ppi only when fine detail needs it. Use native file tools for source.',
    TARGET_GUIDANCE[invocation.target],
    [
      'The user-visible prompt remains authoritative.',
      'Do not broaden the edit beyond the stated target without explaining why,',
      'and keep changes reviewable through the normal workspace files and history.'
    ].join(' ')
  ].join('\n')
}
