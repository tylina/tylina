export function createTylinaMcpSessionInstructions(
  coreSkillInstructions: string,
  storage: 'filesystem' | 'memory' | 'standalone' = 'filesystem'
): string {
  return [
    'Tylina exposes one tool named `tylina` for editor context, compilation, preview, templates and export. '
      + 'Invoke it with {command, args}; no args are needed for editor.state, workspace.info or document.validate. '
      + 'To see a page, use {command:"render.page",args:{page:1}}. The response contains the actual image. '
      + 'Use help only when an operation is unfamiliar; do not repeatedly discover known schemas. '
      + 'If a call depends on another result, emit only the prerequisite call and wait for its result; '
      + 'never batch dependent calls. Independent calls may be batched.',
    storage === 'memory'
      ? 'Use the browser host read/edit/write tools for workspace files and its resource reader for bundled Skills. The host includes an explicitly selected Skill entrypoint in that turn; do not read the entrypoint again. Read only its exact linked resources, and use skill.list only when no exact path is known. A tool image is present only in the immediately following model request; after inspecting it, keep your observation and do not re-render an unchanged page merely because later requests omit the image bytes. No shell is required.'
      : 'Use your own harness tools to read, edit and write files. workspace.info provides the actual workspace and main file. Read an exact Skill path directly when the selected task names it; otherwise discover with skill.list, then read only the selected path with skill.read.',
    storage === 'standalone'
      ? 'This is a standalone disk workspace, with no live editor selection or unsaved input. Main-file selection is local to this connection.'
      : 'editor.state reads the real selection/caret after chat focus. A draft selection is not canonical source. Do not guess the selection or assume it is unavailable. Native file edits reach the editor through external-change handling; report unresolved conflicts.',
    'Continue at the user-selected document target. Creating a component does not authorize a new document or a main-file switch. '
      + 'After source changes, use document.validate when you need a fresh compiler receipt. Use render.summary and render.page '
      + 'when layout or visual details need inspection, or when the selected task asks for visual review. Page inspection defaults '
      + 'to 72 PPI for layout and overflow; request a higher explicit PPI only for fine detail. Export only when requested. '
      + 'Use document.eval only for a specific computed value or introspection that these provider-backed commands and the selected '
      + 'Skill/package resources cannot provide; never use it for package options, page count, geometry, visual checks, or runtime probes. '
      + 'Do not claim success while the current source fails validation or a save remains unresolved. '
      + 'If page inspection causes another edit, all earlier validation and page receipts are stale; '
      + 'repeat document.validate, render.summary, and the affected render.page calls after that edit. '
      + 'After a complete successful write or edit, do not reread the same bytes merely to confirm them; trust the host receipt, '
      + 'then validate and render. Reread only when the receipt is incomplete, external state changed, or new source evidence is needed.',
    'When a selected Skill names a prerequisite reference or demo, read it and wait for its result before downstream discovery or mutation; '
      + 'tool calls in the same batch cannot use one another\'s results. The same rule applies to read-before-edit and '
      + 'validate/summary-before-render dependencies. Do not bypass a rejected complete edit with allow_compile_errors just to obtain diagnostics. '
      + 'Correct the candidate and retry; that flag is only for an intentional, unavoidable intermediate state in a multi-edit change. '
      + 'If the host says a dependent call was deferred, resend that call after the prerequisite result; independent calls may still be batched. '
      + 'When a selected template already has an exact bundled recipe or template.list result, do not call package.list for that same template; '
      + 'use package.list only for an unresolved package capability.',
    coreSkillInstructions.trim()
  ].join('\n\n')
}
