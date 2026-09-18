import { expect, test } from '@playwright/test'
import { configureAgent } from './fixtures/agent-product-ui'
import { startAgentApi } from './fixtures/agent-api'
import { savedMain, savedWorkspace, webMenuAction } from './helpers'

const cases = [
  { label: 'bundled Slides', artifact: 'slides', query: 'Monochrome', spec: 'tylina:slides/plain/monochrome@4.0', file: 'demo.typ', destination: 'themes/monochrome' },
  { label: 'bundled table', artifact: 'table', query: 'data-table', spec: 'tylina:scenario/tables/data-table@1.0.0', file: 'main.typ', destination: 'templates/data-table' },
  { label: 'Universe', artifact: 'universe', query: 'charged-ieee', spec: '@preview/charged-ieee:0.1.4', file: 'main.typ', destination: 'templates/charged-ieee' }
]
for (const fixture of cases) test(`browser Agent inspects and materializes ${fixture.label} across turns, preserving existing files and compiling the real entrypoint`, async ({ page }) => {
  test.setTimeout(180_000)
  const results: string[] = []
  let entrypoint = ''
  const api = await startAgentApi((round, body) => {
    const last = body.messages.findLast((message: { role: string; content?: unknown }) =>
      message.role === 'tool')
    if (last && round !== 3 && typeof last.content === 'string') results.push(last.content)
    if (round === 4) {
      entrypoint = /^Entrypoint: (.+)$/mu.exec(results.at(-1) ?? '')?.[1] ??
        'unavailable.typ'
    }
    const calls: Record<number, [string, object]> = {
      0: ['template.list', { query: fixture.query }],
      1: ['template.inspect', { spec: fixture.spec, include: ['documentation', 'manifest', 'entrypoint', 'files', 'thumbnail'] }],
      3: ['template.create', { spec: fixture.spec }],
      4: ['template.create', { spec: fixture.spec, destination: fixture.destination }],
      5: ['template.create', { spec: fixture.spec, destination: '.' }],
      6: ['document.setMain', { file: entrypoint }],
      7: ['document.validate', {}],
      8: ['render.summary', {}],
      9: ['render.page', { page: 1, ppi: 72 }]
    }
    const call = calls[round]
    return call ? { tool: { name: 'tylina', arguments: JSON.stringify({ command: call[0], args: call[1] }) } }
      : { text: round === 2 ? 'The exact template was inspected.' : 'The template was materialized and compiled.' }
  })
  try {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
    if (fixture.spec.startsWith('tylina:')) {
      await page.route('https://packages.typst.org/preview/index.json', (route) => route.abort())
    }
    await page.goto('/')
    await page.getByTestId('document-input-bridge').waitFor()
    const picker = page.waitForEvent('filechooser')
    await webMenuAction(page, 'File', 'Open…')
    const original = '= Keep this work\n\nOriginal source. 中文。\n'
    await (await picker).setFiles({ name: fixture.file, mimeType: 'text/plain', buffer: Buffer.from(original) })
    await expect.poll(() => savedMain(page)).toBe(original)
    await expect.poll(() => savedWorkspace(page)).not.toBeNull()
    const before = (await savedWorkspace(page))!
    const settings = await configureAgent(page, `${api.baseUrl}templates/`, { images: true })
    await settings.locator('.appSettingsClose').click()
    await webMenuAction(page, 'Tools', 'Agent')
    const prompt = page.getByLabel('Ask the Agent to work in this document…', { exact: true })
    await prompt.fill(`Inspect the ${fixture.query} template before using it.`)
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(page.getByText('The exact template was inspected.', { exact: true })).toBeVisible({ timeout: 90_000 })
    await expect(page.getByRole('button', { name: 'Stop', exact: true })).not.toBeVisible()
    expect(await savedMain(page)).toBe(original)
    expect(results[0]).toContain(fixture.spec)
    if (fixture.spec.startsWith('tylina:')) {
      expect(results[0]).toContain('Unavailable catalog sources: typst-universe.')
    }
    const inspected = results[1]
    expect(inspected).toContain(`Template: ${fixture.spec}`)
    expect(inspected).toContain(`Entrypoint — ${fixture.file}`)
    expect(inspected).toContain('Files:')
    expect(inspected).toContain(
      fixture.label === 'Universe' ? '(image/webp,' : '(image/png,'
    )
    expect(inspected).toContain('Documentation — ')
    expect(inspected).not.toContain('sha256')
    if (fixture.label === 'Universe') {
      expect(inspected).toContain('Manifest — typst.toml')
      expect(inspected).toContain('charged-ieee')
    }
    await prompt.fill('Use that template for a separate new document and verify its pages.')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    const agent = page.getByRole('complementary', { name: 'Agent', exact: true })
    await expect(agent.getByText(
      'The template was materialized and compiled.',
      { exact: true }
    )).toHaveCount(1, { timeout: 90_000 })
    await expect(page.getByRole('button', { name: 'Stop', exact: true })).not.toBeVisible()
    await expect(agent.getByRole('alert')).toHaveCount(0)
    expect(api.requests).toHaveLength(11)
    expect(results[2]).toContain(`Materialized ${fixture.spec} at ${fixture.destination}.`)
    expect(results[2]).toContain(`Entrypoint: ${entrypoint}`)
    expect(results[2]).toContain('Placement: relocated to avoid conflicts')
    expect(results[2]).toContain('Action: author the relocated scaffold in place')
    expect(results[2]).toContain('Keep the existing main file; do not copy or recreate this scaffold there.')
    expect(results[2]).toContain(`- ${fixture.file}`)
    expect(results[3]).toContain('Existing identical files:')
    expect(results[4]).toContain(
      `Template materialization ${fixture.spec} unavailable:`
    )
    expect(results[4]).toContain('Conflicting files:')
    expect(results[4]).toContain(fixture.file)
    expect(results[5]).toContain(`Main file set to ${entrypoint}`)
    expect(results[6]).toContain(`Compilation succeeded: ${entrypoint}.`)
    expect(results[7]).toContain(`Document compiled: ${entrypoint};`)
    expect(results[8]).toContain(`Rendered page 1 of ${entrypoint} at 72 PPI.`)
    await expect.poll(async () => (await savedWorkspace(page))?.mainFilePath).toBe(`${before.rootPath}/${entrypoint}`)
    const after = (await savedWorkspace(page))!
    const createdFiles = Object.keys(after.files)
      .filter((path) => !(path in before.files))
      .map((path) => path.slice(`${after.rootPath}/`.length))
      .sort()
    expect(createdFiles.length).toBeGreaterThan(0)
    for (const path of createdFiles) {
      expect(results[2]).toContain(`- ${path}`)
      expect(results[3]).toContain(`- ${path}`)
    }
    expect(after.rootPath).toBe(before.rootPath)
    expect(after.files[before.mainFilePath!].contents).toBe(original)
    expect(after.mainFilePath).toBe(`${after.rootPath}/${entrypoint}`)
    const materializedMain = await savedMain(page)
    expect(materializedMain).not.toBe(original)
    await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
    await expect(page.locator('.typst-doc').first()).toBeVisible()
    if (fixture.artifact === 'table') {
      await webMenuAction(page, 'Edit', 'Undo')
      await expect.poll(() => savedMain(page)).toBe(original)
      expect(Object.keys((await savedWorkspace(page))!.files).sort())
        .toEqual(Object.keys(after.files).sort())
      await webMenuAction(page, 'Edit', 'Undo')
      await expect.poll(async () => Object.keys((await savedWorkspace(page))!.files).sort())
        .toEqual(Object.keys(before.files).sort())
      expect(await savedMain(page)).toBe(original)
      await webMenuAction(page, 'Edit', 'Redo')
      await expect.poll(async () => Object.keys((await savedWorkspace(page))!.files).sort())
        .toEqual(Object.keys(after.files).sort())
      expect(await savedMain(page)).toBe(original)
      await webMenuAction(page, 'Edit', 'Redo')
      await expect.poll(() => savedMain(page)).toBe(materializedMain)
    }
    await page.screenshot({ path: `../../.benchmarks/web-agent-template-${fixture.artifact}.png` })
    await page.reload()
    await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 60_000 })
    expect(await savedMain(page)).toBe(materializedMain)
    expect(api.requests).toHaveLength(11)
    expect(errors).toEqual([])
  } finally { await api.close() }
})

test('stopping Agent template download leaves the canonical workspace unchanged', async ({ page }) => {
  const api = await startAgentApi(() => ({ tool: {
    name: 'tylina',
    arguments: JSON.stringify({ command: 'template.create', args: { spec: cases[0].spec } })
  } }))
  let release!: () => void
  const gate = new Promise<void>((resolve) => { release = resolve })
  let started!: () => void
  const requested = new Promise<void>((resolve) => { started = resolve })
  try {
    await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
    await page.goto('/')
    await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
    await expect.poll(() => savedWorkspace(page)).not.toBeNull()
    const before = (await savedWorkspace(page))!
    const settings = await configureAgent(page, `${api.baseUrl}cancel-template/`)
    await settings.locator('.appSettingsClose').click()
    await webMenuAction(page, 'Tools', 'Agent')
    await page.route('**/web-templates/*.zip', async (route) => { started(); await gate; await route.continue().catch(() => undefined) })
    const prompt = page.getByLabel('Ask the Agent to work in this document…', { exact: true })
    await prompt.fill('Prepare the selected template.')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await requested
    await prompt.fill('Keep this composer draft.')
    await page.getByRole('button', { name: 'Stop', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Stop', exact: true })).not.toBeVisible()
    release()
    expect((await savedWorkspace(page))!.files).toEqual(before.files)
    expect((await savedWorkspace(page))!.resources).toEqual(before.resources)
    await expect(prompt).toHaveValue('Keep this composer draft.')
    expect(api.requests).toHaveLength(1)
  } finally { release(); await api.close() }
})
