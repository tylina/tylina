import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'
import { createWorkspaceState } from '@tylina/document-intelligence'
import { createTinymistClient } from '@tylina/document-intelligence/protocol'
import { createNativeEmbeddingRuntime } from '@tylina/node-runtime/embedding'

const root = fileURLToPath(new URL('../../../../../', import.meta.url))
const runtime = () => {
  const executable = (name: string) => join(root, 'apps/desktop/resources/runtime', name + (process.platform === 'win32' ? '.exe' : ''))
  return createNativeEmbeddingRuntime({
    sidecar: { command: executable('tylina-tinymist'), args: ['--serve'] },
    languageServer: { command: executable('tinymist'), args: ['lsp'] }
  })
}

test.skipIf(process.env.TYLINA_REAL_NODE_RUNTIME_SMOKE !== '1')('native embeddings isolate sessions and keep compiler workspaces in memory', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tylina-native-runtime-'))
  const first = runtime()
  const second = runtime()
  const client = createTinymistClient({ request: (payload) => first.request({ channel: 'compiler', payload }), dispose: first.dispose })
  const other = createTinymistClient({ request: (payload) => second.request({ channel: 'compiler', payload }), dispose: second.dispose })
  const main = join(directory, 'main.typ')
  const dependency = join(directory, 'secret.typ')
  await writeFile(dependency, 'Disk-only content')
  const workspace = createWorkspaceState({ rootPath: directory, mainFilePath: main, rootAccess: 'filesystem',
    files: { [main]: '#include "secret.typ"' } })
  try {
    // A browser-supplied filesystem flag cannot enroll host files.
    expect((await client.validateWorkspace({ workspace })).valid).toBe(false)
    const memory = createWorkspaceState({ rootPath: directory, mainFilePath: main, rootAccess: 'memory',
      files: { [main]: '#include "secret.typ"', [dependency]: 'Memory content' } })
    expect((await client.validateWorkspace({ workspace: memory })).valid).toBe(true)
    const invalid = createWorkspaceState({ rootPath: directory, mainFilePath: main,
      files: { [main]: '#missing_function()' } })
    expect((await other.validateWorkspace({ workspace: invalid })).valid).toBe(false)
    expect((await client.validateWorkspace({ workspace: memory })).valid).toBe(true)
    first.dispose()
    await expect(first.request({ channel: 'language', type: 'request', payload: { method: 'initialize', params: {} } })).rejects.toThrow('disposed')
  } finally {
    first.dispose(); second.dispose()
    await rm(directory, { recursive: true, force: true })
  }
}, 30_000)
