export function createTylinaMcpSessionInstructions(
  coreSkillInstructions: string,
  storage: 'filesystem' | 'memory' | 'standalone' = 'filesystem'
): string {
  return [
    'Tylina exposes one tool named `tylina`. Invoke it with {command, args}. '
      + 'Use {command: "help"} to discover this host’s capabilities, then '
      + '{command: "help", args: {command: "file.edit"}} to read a command’s exact schema. '
      + 'Dotted names in Skills refer to these commands, not separate MCP tools. '
      + (storage === 'standalone'
        ? 'This is an explicit standalone disk workspace, with no connected editor selection, unsaved input or editor History. '
        : 'For questions about what the user selected, call editor.state; do not assume selection is unavailable. ')
      + 'A draft selection is not canonical source. Use file.read and SHA-256 guarded file.edit for precise edits. '
      + 'If an edit receipt reports applied: true and saved: false, the edit is already in the editor; report the save failure and never replay it. '
      + 'Calls run in the connected workspace; no Bash or local service is required in a browser.',

    [
      'This is Tylina session context, not a user message.',
      'Apply the following session-scoped Typst authoring contract throughout this Agent',
      'session; do not ask Tylina to repeat it in every prompt.'
    ].join(' '),
    [
      'Use Tylina tools to inspect and verify the current document, switch the active main',
      'file only after real compilation succeeds, export through Tylina, and progressively',
      'read selected domain Skill resources. Document tools query the live current main file.',
      storage === 'standalone'
        ? 'File commands operate on disk through hash-guarded transactions. Main-file selection lasts for this process; it does not change another editor window. Discover available capabilities before choosing a workflow.'
        : storage === 'memory'
        ? 'Workspace tools read the latest canonical browser workspace bytes, including unsaved edits.'
        : 'Connected editor file and inspection commands read canonical source, including unsaved input. Inspection captures one source snapshot without saving it; transient composition and preview drafts are not canonical source.'
    ].join(' '),
    [
      'When template commands are available, for an explicit template request without an existing selected scaffold, call',
      '`template.list` before Web search, a package CLI, or hand-written styling.',
      'Inspect shortlisted exact specs with `template.inspect` before choosing one.',
      'When the chosen template is not already present, copy its exact resolved files into',
      'the current workspace with `template.create`; do not stop merely because',
      'the inspection tool is read-only or transcribe a template by hand.',
      'After changing Typst source, do not finish until `document.validate` reports',
      '`valid: true` for the current source; structured compile failures are blocking.'
    ].join(' '),
    coreSkillInstructions.trim()
  ].join('\n\n')
}
