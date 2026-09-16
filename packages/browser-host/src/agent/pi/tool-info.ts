import {
  describeTylinaCommandInvocation,
  type TylinaCommandCatalog
} from '@tylina/agent-tools/commands'
import type { ToolRegistry } from '@tylina/agent-tools/registry'
import type { JournalEntry } from '../journal'
import type { PiProjectedToolInvocation } from './projection'

const restoredToolInfo: Readonly<Record<string, { title: string; edit: boolean }>> = {
  tylina: { title: 'Tylina', edit: true },
  read: { title: 'Read file', edit: false },
  edit: { title: 'Edit file', edit: true },
  write: { title: 'Write file', edit: true },
  remove: { title: 'Delete file', edit: true },
  list: { title: 'List directory', edit: false }
}

type ToolEntry = Extract<JournalEntry, { kind: 'tool' }>

/** Restore the same invocation-level impact that live Browser Agent events publish. */
export function createPiToolInfoResolver({
  tools,
  operations,
  previous
}: {
  tools: ToolRegistry
  operations: TylinaCommandCatalog
  previous: JournalEntry[]
}) {
  const definitions = tools.definitions()
  const prior = new Map(previous.flatMap((entry) => entry.kind === 'tool'
    ? [[entry.id, entry] as const]
    : []))
  return ({ id, name, arguments: input }: PiProjectedToolInvocation) => {
    const invoked = describeTylinaCommandInvocation(operations, name, input)
    if (invoked) return { title: invoked.title, edit: invoked.readOnlyHint === false }
    if (name !== 'tylina') {
      const definition = definitions.find((tool) => tool.name === name)
      if (definition) return {
        title: definition.annotations.title,
        edit: definition.annotations.readOnlyHint === false
      }
    }
    const preserved: ToolEntry | undefined = prior.get(id)
    if (preserved) return { title: preserved.name, edit: preserved.edit }
    return restoredToolInfo[name] ?? { title: name, edit: false }
  }
}
