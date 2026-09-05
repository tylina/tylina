export function createTylinaMcpSessionInstructions(
  coreSkillInstructions: string,
  storage: 'filesystem' | 'memory' = 'filesystem'
): string {
  return [
    [
      'This is Tylina session context, not a user message.',
      'Apply the following session-scoped Typst authoring contract throughout this Agent',
      'session; do not ask Tylina to repeat it in every prompt.'
    ].join(' '),
    [
      'Use Tylina tools to inspect and verify the current document, switch the active main',
      'file only after real compilation succeeds, export through Tylina, and progressively',
      'read selected domain Skill resources. Document tools query the live current main file.',
      storage === 'memory'
        ? 'Workspace tools read the latest canonical browser workspace bytes, including unsaved edits.'
        : 'Workspace tools read the latest persisted workspace files.'
    ].join(' '),
    [
      'For an explicit template request without an existing selected scaffold, call',
      '`tylina_list_templates` before Web search, a package CLI, or hand-written styling.',
      'Inspect shortlisted exact specs with `tylina_inspect_template` before choosing one.',
      'When the chosen template is not already present, copy its exact resolved files into',
      'the current workspace with `tylina_materialize_template`; do not stop merely because',
      'the inspection tool is read-only or transcribe a template by hand.',
      'After changing Typst source, do not finish until `tylina_validate_document` reports',
      '`valid: true` for the current source; structured compile failures are blocking.'
    ].join(' '),
    coreSkillInstructions.trim()
  ].join('\n\n')
}
