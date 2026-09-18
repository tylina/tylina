import { expect, test, vi } from 'vitest'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'

import { createBrowserAgentPrompt } from '../src/agent/prompt'

const workspace: PersistedWorkspaceRecord = {
  rootPath: '/workspace',
  mainFilePath: '/workspace/main.typ',
  activeSourceFilePath: '/workspace/main.typ',
  files: {
    '/workspace/main.typ': {
      path: '/workspace/main.typ',
      contents: ''
    }
  },
  resources: {}
}

test('an explicitly selected domain Skill is loaded before the model sees the prompt', async () => {
  const read = vi.fn(async ({ path }: { path: string }) => ({
    available: true as const,
    path,
    mediaType: 'text/markdown',
    bytes: 42,
    content: '# Music instructions\n\nUse the bundled Scoryst example.'
  }))
  const prompt = await createBrowserAgentPrompt({
    sessionId: 'session',
    prompt: '写一个小星星乐谱',
    skill: { id: 'engrave-music', target: 'blank' }
  }, workspace, read)

  expect(read).toHaveBeenCalledOnce()
  expect(read).toHaveBeenCalledWith({ path: 'typst-music/SKILL.md' })
  expect(prompt.content).toContain(
    '<skill name="typst-music" location="typst-music/SKILL.md">'
  )
  expect(prompt.content).toContain(
    'Do not call skill.read for typst-music/SKILL.md'
  )
  expect(prompt.content).toContain(
    'Resource paths are canonical relative to the Skills root; use them exactly as written. ' +
      'Read them with the tylina skill.read command, never the workspace read or list tools.'
  )
  expect(prompt.content).toContain('Use the bundled Scoryst example.')
})

test('the always-loaded authoring core is not duplicated in a selected prompt', async () => {
  const read = vi.fn()
  const prompt = await createBrowserAgentPrompt({
    sessionId: 'session',
    prompt: '写一份简报',
    skill: { id: 'typst-authoring', target: 'blank' }
  }, workspace, read)

  expect(read).not.toHaveBeenCalled()
  expect(prompt.content).toContain(
    'Tylina session instructions contain the shared document context.'
  )
  expect(prompt.content).not.toContain('<skill ')
})

test('a composed Skill preloads dependency entrypoints in catalog order', async () => {
  const read = vi.fn(async ({ path }: { path: string }) => ({
    available: true as const,
    path,
    mediaType: 'text/markdown',
    bytes: path.length,
    content: `# ${path}`
  }))
  const prompt = await createBrowserAgentPrompt({
    sessionId: 'session',
    prompt: '写一篇学位论文',
    skill: { id: 'write-thesis', target: 'blank' }
  }, workspace, read)

  expect(read.mock.calls.map(([request]) => request.path)).toEqual([
    'typst-longform/SKILL.md',
    'typst-academic/SKILL.md',
    'typst-thesis/SKILL.md'
  ])
  const longform = prompt.content.indexOf('<skill name="typst-longform"')
  const academic = prompt.content.indexOf('<skill name="typst-academic"')
  const thesis = prompt.content.indexOf('<skill name="typst-thesis"')
  expect(longform).toBeGreaterThan(-1)
  expect(academic).toBeGreaterThan(longform)
  expect(thesis).toBeGreaterThan(academic)
})

test('an unavailable explicitly selected Skill rejects prompt admission', async () => {
  await expect(createBrowserAgentPrompt({
    sessionId: 'session',
    prompt: '写一个小星星乐谱',
    skill: { id: 'engrave-music', target: 'blank' }
  }, workspace, async ({ path }) => ({
    available: false,
    path,
    error: 'missing'
  }))).rejects.toThrow(
    'The selected Tylina Skill is unavailable: typst-music/SKILL.md'
  )
})

test('a slow selected Skill preload is owned by the active turn signal', async () => {
  const controller = new AbortController()
  let observedSignal: AbortSignal | undefined
  const read = vi.fn((_request: { path: string }, signal?: AbortSignal) => {
    observedSignal = signal
    if (!signal) return Promise.reject(new Error('Selected Skill preload has no turn signal'))
    return new Promise<never>((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
    })
  })
  const loading = createBrowserAgentPrompt({
    sessionId: 'session',
    prompt: '写一个小星星乐谱',
    skill: { id: 'engrave-music', target: 'blank' }
  }, workspace, read, controller.signal)

  controller.abort(new Error('Stopped by the user'))

  await expect(loading).rejects.toThrow('Stopped by the user')
  expect(observedSignal).toBe(controller.signal)
})
