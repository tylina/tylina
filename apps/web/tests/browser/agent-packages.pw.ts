import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { configureAgent } from './fixtures/agent-product-ui'
import { startAgentApi } from './fixtures/agent-api'
import { webMenuAction } from './helpers'

const name = 'tylina-browser-package'
const spec = `@preview/${name}:1.0.0`

test('browser Agent inspects exact-version package source through Rust/WASM', async ({ page }) => {
  test.setTimeout(180_000)
  const results: unknown[] = []
  const api = await startAgentApi((round, body) => {
    const last = body.messages.findLast((message: { role: string }) =>
      message.role === 'tool')
    if (last) results.push(JSON.parse(last.content))
    if (round === 0) return {
      tool: {
        name: 'tylina',
        arguments: JSON.stringify({
          command: 'package.list',
          args: { query: name }
        })
      }
    }
    if (round === 1) return {
      tool: {
        name: 'tylina',
        arguments: JSON.stringify({
          command: 'package.inspect',
          args: {
            spec,
            include: ['manifest', 'entrypoint', 'files', 'source'],
            path: 'lib.typ'
          }
        })
      }
    }
    return { text: 'The exact package source was inspected.' }
  })
  const archive = await readFile(new URL(
    './fixtures/tylina-browser-package.tar.gz',
    import.meta.url
  ))
  await page.route('https://packages.typst.org/preview/index.json', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([{
        namespace: 'preview',
        name,
        version: '1.0.0',
        entrypoint: 'lib.typ',
        authors: ['Tylina'],
        license: 'MIT',
        description: 'Browser package inspection fixture',
        categories: [],
        disciplines: []
      }])
    }))
  await page.route(
    `https://packages.typst.org/preview/${name}-1.0.0.tar.gz`,
    (route) => route.fulfill({
      status: 200,
      contentType: 'application/gzip',
      body: archive
    })
  )

  try {
    await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
    await page.goto('/')
    const settings = await configureAgent(page, `${api.baseUrl}packages/`)
    await settings.locator('.appSettingsClose').click()
    await webMenuAction(page, 'Tools', 'Agent')
    const prompt = page.getByLabel(
      'Ask the Agent to work in this document…',
      { exact: true }
    )
    await prompt.fill('Inspect the exact package source without editing my document.')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(page.getByText(
      'The exact package source was inspected.',
      { exact: true }
    )).toBeVisible({ timeout: 90_000 })

    expect(results[0]).toMatchObject({
      available: true,
      packages: [{ spec }]
    })
    expect(results[1]).toMatchObject({
      available: true,
      package: { spec, entrypoint: 'lib.typ' },
      manifest: { path: 'typst.toml', truncated: false },
      entrypoint: { path: 'lib.typ', truncated: false },
      files: { paths: ['lib.typ', 'typst.toml'], truncated: false },
      source: {
        path: 'lib.typ',
        content: expect.stringContaining('#let answer = value'),
        truncated: false
      }
    })
    expect(results[1]).not.toHaveProperty('rootPath')
  } finally {
    await api.close()
  }
})
