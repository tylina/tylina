import { expect, test } from 'vitest'
import { resolve } from 'node:path'
import { createWorkspaceState } from '@tylina/document-intelligence'
import { createTinymistSidecarClient } from '@tylina/document-intelligence/node'

test.each(['validateWorkspace', 'compileToSvgPages'] as const)('cancelling real native %s stops its engine and the next query starts fresh', async (method) => {
  const controller = new AbortController()
  const client = createTinymistSidecarClient({ command: process.env.TYLINA_TEST_SIDECAR ?? resolve('../../target/release/tylina-tinymist'), args: ['--serve'] })
  const workspace = createWorkspaceState({ rootPath: '/project', mainFilePath: '/project/main.typ', rootAccess: 'memory',
    files: { '/project/main.typ': '#lorem(100000)' } })
  // A test watchdog only disposes the owned test process; it does not simulate request cancellation.
  const watchdog = setTimeout(() => client.dispose(), 5000)
  const cancel = setTimeout(() => controller.abort(), 100)
  try {
    await expect(client[method]({ workspace }, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    const current = createWorkspaceState({ rootPath: '/project', mainFilePath: '/project/main.typ', rootAccess: 'memory',
      files: { '/project/main.typ': '= Recovered' } })
    await expect(client.validateWorkspace({ workspace: current })).resolves.toMatchObject({ valid: true })
  } finally { clearTimeout(watchdog); clearTimeout(cancel); client.dispose() }
}, 10_000)
