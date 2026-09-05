import type { AvailableCommand } from '@agentclientprotocol/sdk'

import type {
  WorkspaceAgentCommand
} from '@tylina/editor-host/workspace-agent'

const MAX_COMMANDS = 200
const MAX_COMMAND_NAME_LENGTH = 160
const MAX_COMMAND_DESCRIPTION_LENGTH = 1_000
const MAX_COMMAND_INPUT_HINT_LENGTH = 500

export function projectWorkspaceAgentCommands(
  commands: readonly AvailableCommand[]
): WorkspaceAgentCommand[] {
  const projected: WorkspaceAgentCommand[] = []
  const seen = new Set<string>()
  for (const command of commands) {
    const name = normalizeCommandName(command.name)
    if (!name || seen.has(name)) continue
    seen.add(name)
    projected.push({
      name,
      description: normalizeCommandText(
        command.description,
        MAX_COMMAND_DESCRIPTION_LENGTH
      ),
      inputHint: command.input
        ? normalizeCommandText(
            command.input.hint,
            MAX_COMMAND_INPUT_HINT_LENGTH
          ) || null
        : null
    })
    if (projected.length >= MAX_COMMANDS) break
  }
  return projected
}

function normalizeCommandName(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const name = value.trim()
  if (
    name.length === 0 ||
    name.length > MAX_COMMAND_NAME_LENGTH ||
    name !== value ||
    name.includes('/')
  ) {
    return null
  }
  for (const character of name) {
    if (character.trim().length === 0) return null
  }
  return name
}

function normalizeCommandText(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return ''
  return value
    .trim()
    .split(/\s+/u)
    .join(' ')
    .slice(0, maxLength)
}
