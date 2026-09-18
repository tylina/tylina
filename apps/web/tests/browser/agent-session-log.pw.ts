import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

import { startAgentApi } from './fixtures/agent-api'
import { configureAgent } from './fixtures/agent-product-ui'
import { webMenuAction } from './helpers'

test('browser Agent history preserves transcript layers and downloads a sanitized local log', async ({ page }) => {
  const api = await startAgentApi((round) => {
    if (round === 0) return {
      text: 'First I will compile the current document.',
      reasoning: 'Inspect the compiler result.',
      tool: {
        name: 'tylina',
        arguments: '{"command":"document.validate"}'
      }
    }
    if (round === 1) return {
      text: 'The source is valid; now I will inspect the rendered page.',
      reasoning: 'Check the actual page image.',
      tool: {
        name: 'tylina',
        arguments: '{"command":"render.page","args":{"page":1,"ppi":72}}'
      }
    }
    return { text: 'The document compiles.' }
  })
  try {
    await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
    await page.goto('./')
    await expect(page.getByTestId('tylina-root'))
      .toHaveAttribute('data-compile-status', 'success')
    const settings = await configureAgent(page, `${api.baseUrl}log/`)
    await settings.locator('.appSettingsClose').click()
    await webMenuAction(page, 'Tools', 'Agent')

    const prompt = page.getByLabel(
      'Ask the Agent to work in this document…',
      { exact: true }
    )
    await prompt.fill('Validate this document for the exported log.')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(page.getByText('The document compiles.', { exact: true }))
      .toBeVisible()
    await expect(page.getByRole('button', { name: 'Stop', exact: true }))
      .not.toBeVisible()

    await page.reload()
    await expect(page.getByTestId('tylina-root'))
      .toHaveAttribute('data-compile-status', 'success')
    if (!await prompt.isVisible()) {
      await webMenuAction(page, 'Tools', 'Agent', false)
    }
    const transcript = page.locator('.workspaceAgentTranscriptItems')
    const processes = transcript.locator('.workspaceAgentActivity')
    await expect(processes).toHaveCount(2)
    await expect(processes.nth(0).locator('.workspaceAgentToolCall'))
      .toHaveCount(1)
    await expect(processes.nth(1).locator('.workspaceAgentToolCall'))
      .toHaveCount(1)
    await expect(transcript.locator(
      ':scope > .workspaceAgentMessage[data-role="agent"]'
    )).toHaveCount(3)
    await expect(transcript).toContainText(
      'First I will compile the current document.'
    )
    await expect(transcript).toContainText(
      'The source is valid; now I will inspect the rendered page.'
    )
    await expect(transcript.locator(':scope > .workspaceAgentToolCall'))
      .toHaveCount(0)
    for (const process of await processes.all()) {
      await expect(process).not.toContainText(
        'First I will compile the current document.'
      )
      await expect(process).not.toContainText(
        'The source is valid; now I will inspect the rendered page.'
      )
      await expect(process).not.toContainText('The document compiles.')
      await expect(process).not.toHaveAttribute('open', '')
    }
    await expect(processes.locator('.workspaceAgentActivityThoughtBody'))
      .toHaveCount(0)
    await processes.nth(0).locator(':scope > summary').click()
    const validate = processes.nth(0).locator('[data-agent-tool-details]').filter({
      hasText: 'Validate document'
    })
    await validate.locator(':scope > summary').click()
    await expect(validate.locator('.workspaceAgentToolDetails'))
      .toContainText('Command: document.validate')
    await expect(validate.locator('.workspaceAgentToolDetails'))
      .not.toContainText('{"command"')
    await processes.nth(1).locator(':scope > summary').click()
    const render = processes.nth(1).locator('[data-agent-tool-details]')
    await render.locator(':scope > summary').click()
    await expect(render.locator('.workspaceAgentToolDetails')).toContainText(
      'Image delivery: included 1 image in the immediate model request'
    )

    const pendingDownload = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Download session log', exact: true })
      .click()
    const download = await pendingDownload
    const log = JSON.parse(await readFile((await download.path())!, 'utf8'))

    expect(download.suggestedFilename()).toBe(
      'Validate this document for the exported log.-session-log.json'
    )
    expect(log).toMatchObject({
      format: 'tylina-agent-session-log',
      version: 1,
      session: { outcome: { status: 'completed', error: null } }
    })
    expect(log.entries.map((entry: { kind: string }) => entry.kind))
      .toEqual([
        'user',
        'agent',
        'thought',
        'tool',
        'agent',
        'thought',
        'tool',
        'agent'
      ])
    expect(log.entries.filter((entry: { kind: string }) => entry.kind === 'tool'))
      .toEqual([
        expect.objectContaining({
          title: 'Validate document',
          arguments: expect.stringContaining('Command: document.validate'),
          status: 'completed',
          mutatesWorkspace: false
        }),
        expect.objectContaining({
          title: expect.stringMatching(/^Render/u),
          arguments: expect.stringContaining('Command: render.page'),
          result: expect.stringContaining(
            'Image delivery: included 1 image in the immediate model request'
          ),
          imageDelivery: 'included',
          status: 'completed',
          mutatesWorkspace: false
        })
      ])
    const serialized = JSON.stringify(log)
    expect(serialized).not.toContain('test-user-key')
    expect(serialized).not.toContain('modelCatalog')
    expect(serialized).not.toContain('connectionId')
    expect(serialized).not.toContain('messages')
    expect(api.requests).toHaveLength(3)
  } finally {
    await api.close()
  }
})
