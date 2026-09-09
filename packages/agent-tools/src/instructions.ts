export function createTylinaMcpSessionInstructions(
  coreSkillInstructions: string,
  storage: 'filesystem' | 'memory' | 'standalone' = 'filesystem'
): string {
  return [
    'Tylina exposes one tool named `tylina` for editor context, compilation, preview, templates and export. '
      + 'Invoke it with {command, args}; no args are needed for editor.state, workspace.info or document.validate. '
      + 'To see a page, use {command:"render.page",args:{page:1}}. The response contains the actual image. '
      + 'Use help only when an operation is unfamiliar; do not repeatedly discover known schemas.',
    storage === 'memory'
      ? 'Use the browser host read/edit/write tools for workspace files and its resource reader for bundled Skills. No shell is required.'
      : 'Use your own harness tools to read, edit and write files and to run scripts. workspace.info provides the actual workspace, main file and skillsRoot; read bundled Skills at those paths with your file reader or Skill loader.',
    storage === 'standalone'
      ? 'This is a standalone disk workspace, with no live editor selection or unsaved input. Main-file selection is local to this connection.'
      : 'editor.state reads the real selection/caret after chat focus. A draft selection is not canonical source. Do not guess the selection or assume it is unavailable. Native file edits reach the editor through external-change handling; report unresolved conflicts.',
    'Continue at the user-selected document target. Creating a component does not authorize a new document or a main-file switch. '
      + 'Validate source changes through document.validate. For layout changes inspect affected pages; export only when requested. '
      + 'Do not claim success while the current source fails validation or a save remains unresolved.',
    coreSkillInstructions.trim()
  ].join('\n\n')
}
