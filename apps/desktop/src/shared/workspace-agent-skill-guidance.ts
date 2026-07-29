import type {
  WorkspaceAgentSkillTarget
} from './workspace-agent-skills'

export type WorkspaceAgentSkillReferenceId =
  | 'template-discovery'
  | 'typst-authoring'
  | 'notes'
  | 'report-writing'
  | 'academic-writing'
  | 'assignment-writing'
  | 'touying'
  | 'math-proof'
  | 'theorion'
  | 'tables'

const REFERENCE_GUIDANCE: Record<WorkspaceAgentSkillReferenceId, string> = {
  'template-discovery': [
    'For this blank document, use the read-only tylina_list_templates tool to discover',
    'relevant current Typst Universe templates by query, category, or discipline before',
    'proposing a starting point.',
    'Treat results as options: do not claim a template was initialized, and do not',
    'replace an existing workspace, template, or package choice without permission.'
  ].join(' '),
  'typst-authoring': [
    'Keep Typst markup, code, and math modes distinct.',
    'Prefer semantic headings, lists, equations, tables, figures, labels, and references;',
    'put repeated presentation in set/show rules or a local template instead of copying',
    'inline formatting throughout the document.',
    'Verify uncertain standard-library syntax against',
    'https://typst.app/docs/reference/syntax/.'
  ].join(' '),
  notes: [
    'For notes, make provenance and uncertainty visible, preserve important terminology,',
    'and use headings, lists, and terms according to meaning rather than indentation alone.',
    'Do not turn tentative notes into asserted facts.'
  ].join(' '),
  'report-writing': [
    'For reports, establish purpose, audience, scope, evidence, findings, limitations,',
    'and actions in an order that fits the material.',
    'Keep measurements, observations, interpretation, and recommendations distinguishable.'
  ].join(' '),
  'academic-writing': [
    'Reuse existing bibliography files and citation keys; never fabricate a reference',
    'record or imply that an uncited claim is supported.',
    'Typst bibliography accepts BibLaTeX or Hayagriva data and cites entries with @key.',
    'Keep figures, tables, equations, headings, and claims referenceable with stable labels.',
    'Verify bibliography behavior against',
    'https://typst.app/docs/reference/model/bibliography/.'
  ].join(' '),
  'assignment-writing': [
    'For assignments, keep learning objectives, prerequisites, instructions, deliverables,',
    'constraints, evaluation criteria, and due or submission details unambiguous.',
    'Keep solutions and instructor notes separate from the student-facing prompt.'
  ].join(' '),
  touying: [
    'The workspace’s existing Touying import, exact version, theme, and conventions are',
    'authoritative.',
    'For a truly blank hand-built deck, Tylina has compile-verified',
    '@preview/touying:0.7.4 with the current sidecar and the built-in simple theme.',
    'Use heading-driven slides for ordinary content and #slide only for special layouts;',
    'preserve #pause and #meanwhile reveal semantics, and attach #speaker-note after the',
    'content of the slide it describes.',
    'Verify new dependency choices and APIs against',
    'https://typst.app/universe/package/touying/.'
  ].join(' '),
  'math-proof': [
    'State the assumptions and goal before drafting the argument, keep notation and',
    'quantifiers consistent, and make each implication checkable from earlier facts.',
    'Do not invent a missing argument, silently strengthen an assumption, weaken the',
    'claim, or present an unverified derivation as a proof.',
    'Separate mathematical corrections from notation or typesetting improvements.'
  ].join(' '),
  theorion: [
    'Use native Typst structures unless the workspace already has a theorem package or',
    'the user explicitly wants reusable theorem styling.',
    'When Theorion is appropriate, reuse the workspace binding; otherwise Tylina’s',
    'compile-verified baseline is @preview/theorion:0.6.0 with forms such as',
    '#theorem[Title][Body] <label> and #proof[Body].',
    'Do not add the package for a review-only task.',
    'Verify APIs against https://typst.app/universe/package/theorion/.'
  ].join(' '),
  tables: [
    'Use table for related data and grid only for visual layout.',
    'Use table.header for repeating semantic headers; preserve source order, units,',
    'precision, missing-value meaning, and source attribution.',
    'Wrap a table in figure only when it needs a caption, label, or document reference.',
    'Do not invent, interpolate, or silently aggregate values.',
    'Verify table behavior against https://typst.app/docs/guides/tables/.'
  ].join(' ')
}

export function createWorkspaceAgentSkillReferenceGuidance({
  references,
  target
}: {
  references: readonly WorkspaceAgentSkillReferenceId[]
  target: WorkspaceAgentSkillTarget
}): string[] {
  return references.flatMap((reference) => (
    reference === 'template-discovery' && target !== 'blank'
      ? []
      : [REFERENCE_GUIDANCE[reference]]
  ))
}
