import { createAgentSessionStorage, repairInterruptedSession, type StoredAgentSession } from '../../../../../packages/browser-host/src/agent/storage'

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

export async function verifyAgentStorage() {
  const name = `tylina-agent-storage-test-${crypto.randomUUID()}`
  const first = createAgentSessionStorage(name), second = createAgentSessionStorage(name)
  const conversation: StoredAgentSession = { version: 1, revision: 0, id: crypto.randomUUID(), connectionId: crypto.randomUUID(),
    rootPath: '/drafts/agent-storage', title: 'A stored conversation', model: 'test-model', updatedAt: Date.now(),
    outcome: { status: 'running', error: null }, messages: [{ role: 'user', content: 'Edit my document.' }], journal: [] }
  try {
    await first.save(conversation)
    check(conversation.revision === 1, 'The first checkpoint has no committed revision')
    const stale = await second.read(conversation.id)
    check(stale, 'The conversation cannot be read from another connection')
    conversation.messages.push({ role: 'assistant', content: null, reasoning_content: 'Keep tool decisions for recovery.',
      tool_calls: ['completed', 'unknown'].map((id) => ({ id, type: 'function', function: { name: 'tylina_write_file', arguments: '{}' } })) },
    { role: 'tool', tool_call_id: 'completed', content: '{"files":["main.typ"]}' })
    conversation.journal.push({ kind: 'tool', id: 'unknown', name: 'Write a file', input: '{}', status: 'in_progress', edit: true })
    await first.save(conversation)
    stale.title = 'Stale tab overwrite'
    const conflict = await second.save(stale).then(() => null, (error: Error) => error.message)
    check(conflict?.includes('changed in another tab'), 'A stale tab overwrote a completed tool checkpoint')
    const recovered = await second.read(conversation.id)
    check(recovered && recovered.revision === 2 && recovered.title === conversation.title, 'An aborted checkpoint changed stored data')
    check(repairInterruptedSession(recovered), 'The interrupted call was not marked for review')
    const replies = recovered.messages.filter((message) => message.role === 'tool')
    check(replies.length === 2 && replies[0].content === '{"files":["main.typ"]}', 'Recovery duplicated or changed a completed action')
    check(replies[1].tool_call_id === 'unknown' && replies[1].content.includes('may have completed'), 'Recovery pretended to execute an unknown action')
    check(recovered.journal[0].kind === 'tool' && recovered.journal[0].status === 'failed', 'The journal still shows a running tool after recovery')
    check(recovered.outcome.status === 'failed' && recovered.outcome.error?.includes('interrupted'), 'The restored response pretends to have completed')
    check(!repairInterruptedSession(recovered), 'Recovery replayed the same call twice')
    await second.save(recovered)
    const summary = await first.list(conversation.rootPath, conversation.connectionId)
    check(summary.length === 1 && summary[0].title === conversation.title && !('messages' in summary[0]), 'The history list reads full conversations')
    check((await first.list('/drafts/other', conversation.connectionId)).length === 0, 'History crossed a workspace boundary')
    check((await first.list(conversation.rootPath, crypto.randomUUID())).length === 0, 'History crossed a model connection boundary')
    const otherConnection = { ...conversation, id: crypto.randomUUID(), connectionId: crypto.randomUUID(), revision: 0 }
    const otherWorkspace = { ...conversation, id: crypto.randomUUID(), rootPath: '/drafts/other', revision: 0 }
    await first.save(otherConnection)
    await first.save(otherWorkspace)
    const [openedA, openedB] = await Promise.all([
      first.recover(otherConnection.id, conversation.rootPath), second.recover(otherConnection.id, conversation.rootPath)
    ])
    check(openedA && openedB && openedA.revision === openedB.revision && openedA.outcome.status === 'failed',
      'Concurrent restoration must atomically repair the same interrupted revision exactly once')
    const crossed = await first.recover(otherWorkspace.id, conversation.rootPath).then(() => null, (error: Error) => error.message)
    check(crossed?.includes('not available in this workspace'), 'Recovery crossed a workspace boundary')
    const allConnections = await first.list(conversation.rootPath)
    check(allConnections.length === 2 && allConnections.every((entry) => entry.id !== otherWorkspace.id),
      'Workspace history must include every connection without crossing workspace boundaries')
    await first.remove(conversation.id)
    const deleted = await second.save(recovered).then(() => null, (error: Error) => error.message)
    check(deleted?.includes('deleted in another tab'), 'A stale writer resurrected a deleted conversation')
    check(await first.read(conversation.id) === null && (await second.list(conversation.rootPath, conversation.connectionId)).length === 0,
      'The deleted conversation remains in the history index')
    return { checkpoints: true, conflicts: true, interrupted: true, noReplay: true, isolated: true, deleted: true }
  } finally { first.dispose(); second.dispose(); indexedDB.deleteDatabase(`${name}-agent-sessions`) }
}
