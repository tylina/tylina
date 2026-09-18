/**
 * Tool calls in one model response do not see one another's results.
 * Hosts use this small, transport-independent table to defer calls whose
 * arguments or target depend on a result from the same response.
 */
export interface ToolBatchCall {
  id?: string
  name: string
  input: unknown
}

/**
 * Return a readable retry instruction when a call was emitted too early.
 * `null` means that the call is independent of the other calls in the batch.
 */
export function batchDependencyError(
  calls: readonly ToolBatchCall[],
  currentIndex: number
): string | null {
  const current = calls[currentIndex]
  if (!current) return null
  const command = canonicalCommand(current)
  if (!command) return null
  // The host serializes calls in the order emitted by the model.  A
  // prerequisite that is *later* in the same response cannot be the result
  // this call was based on; it is therefore normally an independent call (or
  // a call using a result from an earlier response).  Only an earlier
  // prerequisite is deferred.  This avoids penalizing a valid template
  // inspection merely because the model also reads a recipe in that response.
  const earlier = new Set(calls.slice(0, currentIndex).map(canonicalCommand)
    .filter((value): value is string => value !== null))

  if (command === 'template.list' && earlier.has('skill.read')) {
    return 'This template search depends on a Skill resource in the same response. ' +
      'The Skill read was executed first; wait for its result, then issue template.list again.'
  }
  if (command === 'template.inspect' && earlier.has('template.list')) {
    return 'This template inspection depends on a template.list result in the same response. ' +
      'Wait for that result, then issue template.inspect with the exact returned spec.'
  }
  if (command === 'template.create' &&
    (earlier.has('template.list') || earlier.has('template.inspect'))) {
    return 'This template creation depends on an earlier template result in the same response. ' +
      'Wait for the exact inspected spec, then issue template.create again.'
  }
  if (command === 'package.inspect' && earlier.has('package.list')) {
    return 'This package inspection depends on a package.list result in the same response. ' +
      'Wait for the exact package spec, then issue package.inspect again.'
  }
  if (command === 'render.page' &&
    (earlier.has('render.summary') || earlier.has('render.overview'))) {
    return 'This page render depends on a page-count or overview result in the same response. ' +
      'Wait for that result, then issue render.page again.'
  }
  return null
}

/** Map both the aggregate `tylina` tool and native command names to commands. */
export function canonicalCommand(call: ToolBatchCall): string | null {
  if (call.name === 'tylina') {
    const input = asRecord(call.input)
    return typeof input?.command === 'string' ? input.command : null
  }
  return DIRECT_COMMANDS[call.name] ?? null
}

const DIRECT_COMMANDS: Record<string, string> = {
  tylina_read_skill_resource: 'skill.read',
  tylina_list_templates: 'template.list',
  tylina_inspect_template: 'template.inspect',
  tylina_materialize_template: 'template.create',
  tylina_list_packages: 'package.list',
  tylina_inspect_package: 'package.inspect',
  tylina_render_summary: 'render.summary',
  tylina_render_overview: 'render.overview',
  tylina_render_page: 'render.page'
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}
