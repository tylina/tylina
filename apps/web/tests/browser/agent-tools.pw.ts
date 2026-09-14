import { expect, test } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { append } from './fixtures/git-ui'
import toolNames from '@tylina/editor-host/tylina-mcp-tools.json' with { type: 'json' }

test('Agent cancellation stops real WASM work and a following inspection succeeds', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
  const fixture = fileURLToPath(new URL('./fixtures/agent-tools.ts', import.meta.url))
  const result = await page.evaluate(async (path) => (await import(`/@fs/${path}`)).verifyAgentCancellation(), fixture)
  expect(result).toMatchObject({ aborted: true, cancellations: 1,
    recovered: { valid: true, headings: [{ title: 'Recovered after cancellation' }] } })
})

test('shared Agent tools inspect real WASM semantics, latest canonical source and actual PNG bytes while the editor remains usable', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  await page.goto('/')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
  const fixture = fileURLToPath(new URL('./fixtures/agent-tools.ts', import.meta.url))
  const running = page.evaluate(async (path) => (await import(`/@fs/${path}`)).verifyAgentTools(), fixture)
  await append(page, '\nEdits remain available during Agent compilation.\n')
  const result = await running
  expect(result.toolNames.sort()).toEqual(Object.values(toolNames).sort())
  expect(result.info).toMatchObject({ mainFile: 'main.typ', sourceFileCount: 2, mainFileAvailable: true, skillsRoot: null })
  expect(result.outline).toMatchObject({ valid: true, scope: 'main-file', headings: [{ title: 'Main', location: { file: 'main.typ' } }] })
  expect(result.targets).toMatchObject({ valid: true, targetCount: 3, sourceFile: '章节 #%/part.typ' })
  expect(result.targets.targets.every((target: { location: { file: string } }) => target.location.file === '章节 #%/part.typ')).toBe(true)
  expect(result.summary).toMatchObject({ valid: true, pageCount: 2 })
  expect(result.page).toEqual({ page: 1, size: { width: 200, height: 200 }, ppi: 72 })
  expect(result.overview).toEqual({ count: 2, total: 2 })
  expect(result.latest).toMatchObject({ valid: true, headings: [{ title: 'Latest' }] })
  expect(result.invalid).toMatchObject({ valid: false, diagnostics: expect.arrayContaining([expect.objectContaining({ severity: 'error' })]) })
  expect(result.outside).toMatchObject({ valid: false })
})

test('shared Agent import parses binary PDF off-thread and publishes conservative Markdown', async ({ page }) => {
  await page.goto('/')
  const fixture = fileURLToPath(new URL('./fixtures/agent-tools.ts', import.meta.url))
  const result = await page.evaluate(async (path) => (
    await import(`/@fs/${path}`)
  ).verifyAgentDocumentImport(), fixture)
  expect(result).toMatchObject({
    inspected: {
      status: 'source-hash-required',
      sourceFormat: 'pdf'
    },
    receipt: {
      status: 'written',
      receipt: { sourceFormat: 'pdf', requiresOcr: false },
      write: { applied: true, saved: true }
    }
  })
  expect(result.markdown).toContain('Evidence survives browser document import.')
})
