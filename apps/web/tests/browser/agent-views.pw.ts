import { expect, test } from '@playwright/test'
import { startAgentApi } from './fixtures/agent-api'
import { configureAgent } from './fixtures/agent-product-ui'
import { savedMain, webMenuAction } from './helpers'

test('browser Agent operates the real view controllers and can close and reopen its own sidebar', async ({ page }) => {
  test.setTimeout(120_000)
  const results: string[] = []
  const changes = [
    { target: 'workspace', value: false }, { target: 'workspace', value: false },
    { target: 'mode', value: 'split' }, { target: 'templates', value: true },
    { target: 'templates', value: false }, { target: 'slides', value: true },
    { target: 'slides', value: false }, { target: 'agent', value: false },
    { target: 'agent', value: true }, { target: 'workspace', value: true },
    { target: 'workspaceView', value: 'files' }, { target: 'sidebarTool', value: 'labels' },
    { target: 'sidebarTool', value: 'git' }, { target: 'sidebarTool', value: 'none' }, { target: 'zoom', value: 1.3 },
    { target: 'history', value: 'git' }, { target: 'history', value: 'edits' }, { target: 'history', value: 'closed' }, { target: 'zoom', value: 1 }
  ]
  const api = await startAgentApi((round, body) => {
    const last = body.messages.findLast((message: any) => message.role === 'tool')
    if (typeof last?.content === 'string') results.push(last.content)
    if (round === 0) return { tool: { name: 'tylina', arguments: JSON.stringify({ command: 'view.state' }) } }
    const change = changes[round - 1]
    return change ? { tool: { name: 'tylina', arguments: JSON.stringify({ command: 'view.set', args: change }) } }
      : { text: 'The requested views are ready.' }
  })
  try {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
    await page.goto('/')
    await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
    await page.getByTestId('document-input-bridge').focus()
    await page.keyboard.insertText('Human source survives view changes.')
    await expect.poll(() => savedMain(page)).toBe('Human source survives view changes.')
    const original = await savedMain(page)
    const settings = await configureAgent(page, `${api.baseUrl}views/`)
    await settings.locator('.appSettingsClose').click()
    await webMenuAction(page, 'Tools', 'Agent')
    const prompt = page.getByLabel('Ask the Agent to work in this document…', { exact: true })
    await prompt.fill('Show the available views, try each requested view, then return to Split with the sidebars open.')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(page.getByText('The requested views are ready.', { exact: true })).toBeVisible({ timeout: 90_000 })
    expect(results).toHaveLength(changes.length + 1)
    expect(results[0]).toContain('- Mode: document')
    expect(results[0]).toContain('- Agent: yes')
    expect(results[0]).toContain('- Terminal: none')
    const labels: Record<string, string> = {
      mode: 'Mode',
      slides: 'Slides mode',
      workspace: 'Workspace sidebar',
      workspaceView: 'Workspace view',
      sidebarTool: 'Sidebar tool',
      agent: 'Agent',
      terminal: 'Terminal',
      templates: 'Templates',
      history: 'History',
      zoom: 'Preview zoom'
    }
    changes.forEach((change, index) => {
      const expected = typeof change.value === 'boolean'
        ? change.value ? 'yes' : 'no'
        : String(change.value)
      expect(results[index + 1]).toContain(`- ${labels[change.target]}: ${expected}`)
    })
    expect(await savedMain(page)).toBe(original)
    await expect(page.getByTestId('tylina-root')).toHaveClass(/mode-split/u)
    await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-workspace-sidebar-collapsed', 'false')
    await expect(page.getByTestId('monaco-source-editor')).toBeVisible()
    await expect(page.locator('#web-toolbar').getByRole('button', { name: 'Agent', exact: true })).toHaveAttribute('aria-pressed', 'true')
    const onboarding = page.getByRole('button', { name: 'Got it', exact: true })
    if (await onboarding.isVisible()) await onboarding.click()
    await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
    await page.screenshot({ path: '../../.benchmarks/web-agent-views.png' })
    expect(errors).toEqual([])
  } finally { await api.close() }
})
