import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { configureAgent } from './fixtures/agent-product-ui'
import { startAgentApi } from './fixtures/agent-api'
import { webMenuAction } from './helpers'

const name = 'tylina-browser-package'
const spec = `@preview/${name}:1.0.0`

test('browser Agent inspects exact-version package source through Rust/WASM', async ({ page }) => {
  test.setTimeout(180_000)
  const results: string[] = []
  const api = await startAgentApi((round, body) => {
    const last = body.messages.findLast((message: { role: string }) =>
      message.role === 'tool')
    if (last) results.push(last.content)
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

    expect(results[0]).toContain('Packages: 1 returned, 1 matched')
    expect(results[0]).toContain(spec)
    expect(results[1]).toContain(`Package: ${spec}`)
    expect(results[1]).toContain('Manifest — typst.toml')
    expect(results[1]).toContain('Entrypoint — lib.typ')
    expect(results[1]).toContain('Files:')
    expect(results[1]).toContain('- lib.typ')
    expect(results[1]).toContain('- typst.toml')
    expect(results[1]).toContain('Source — lib.typ')
    expect(results[1]).toContain('#let answer = value')
    expect(results[1]).not.toContain('rootPath')
    expect(results[1]).not.toContain('temporarily unavailable')
  } finally {
    await api.close()
  }
})

test('browser package discovery reads bundled Skill routes and localized terms', async ({ page }) => {
  test.setTimeout(120_000)
  const results: string[] = []
  const queries = ['乐谱', '二维码', '论文引用检查', '中文试卷']
  const api = await startAgentApi((round, body) => {
    const last = body.messages.findLast((message: { role: string }) =>
      message.role === 'tool')
    if (last) results.push(last.content)
    if (round < queries.length) return {
      tool: {
        name: 'tylina',
        arguments: JSON.stringify({
          command: 'package.list',
          args: { query: queries[round] }
        })
      }
    }
    return { text: 'The routed package was found.' }
  })
  await page.route('https://packages.typst.org/preview/index.json', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([
        {
          namespace: 'preview',
          name: 'scoryst',
          version: '0.2.0',
          entrypoint: 'src/lib.typ',
          authors: ['Bernsteining'],
          license: 'LGPL-3.0-only',
          description: 'Render symbolic music notation through Verovio',
          repository: 'https://github.com/bernsteining/scoryst',
          categories: ['integration'],
          disciplines: ['music']
        },
        {
          namespace: 'preview',
          name: 'tiaoma',
          version: '0.3.0',
          entrypoint: 'lib.typ',
          authors: ['Enter-tainer'],
          license: 'MIT',
          description: 'Barcodes and QR codes through Zint',
          repository: 'https://github.com/Enter-tainer/zint-wasi',
          categories: ['utility'],
          disciplines: []
        },
        {
          namespace: 'preview',
          name: 'sanity',
          version: '0.2.0',
          entrypoint: 'lib.typ',
          authors: ['Gustavo'],
          license: 'MIT',
          description: 'Manuscript structure and citation preflight',
          repository: 'https://github.com/techgustavo/sanity',
          categories: ['paper'],
          disciplines: []
        },
        ...[
          ['examora', '0.2.0', 'https://github.com/pdcxs/examora'],
          ['ezexam', '0.3.1', 'https://github.com/gbchu/ezexam.git']
        ].map(([name, version, repository]) => ({
          namespace: 'preview',
          name,
          version,
          entrypoint: 'lib.typ',
          authors: ['Tylina test'],
          license: 'MIT',
          description: 'Chinese examination paper',
          repository,
          categories: ['paper'],
          disciplines: ['education']
        }))
      ])
    }))

  try {
    await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
    await page.goto('/')
    const settings = await configureAgent(page, `${api.baseUrl}package-routes/`)
    await settings.locator('.appSettingsClose').click()
    await webMenuAction(page, 'Tools', 'Agent')
    const prompt = page.getByLabel(
      'Ask the Agent to work in this document…',
      { exact: true }
    )
    await prompt.fill('Find the verified staff-notation package without editing my document.')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(page.getByText('The routed package was found.', { exact: true }))
      .toBeVisible({ timeout: 90_000 })

    expect(results[0]).toContain('Packages: 1 returned, 1 matched')
    expect(results[0]).toContain('@preview/scoryst:0.2.0')
    expect(results[0]).toContain('Universe: https://typst.app/universe/package/scoryst')
    expect(results[0]).toContain('Repository: https://github.com/bernsteining/scoryst')
    expect(results[0]).toContain(
      'Skills: typst-music/SKILL.md'
    )
    expect(results[0]).toContain('Recipe: _shared/packages/scoryst/README.md')
    expect(results[0]).not.toContain('temporarily unavailable')
    expect(results[1]).toContain('@preview/tiaoma:0.3.0')
    expect(results[1]).toContain('Universe: https://typst.app/universe/package/tiaoma')
    expect(results[1]).toContain('Repository: https://github.com/Enter-tainer/zint-wasi')
    expect(results[1]).toContain('Recipe: _shared/packages/tiaoma/README.md')
    expect(results[2]).toContain('@preview/sanity:0.2.0')
    expect(results[2]).toContain('Universe: https://typst.app/universe/package/sanity')
    expect(results[2]).toContain('Repository: https://github.com/techgustavo/sanity')
    expect(results[2]).toContain('Recipe: _shared/packages/sanity/README.md')
    expect(results[3]).toContain('Packages: 2 returned, 2 matched')
    for (const name of ['examora', 'ezexam']) {
      expect(results[3]).toContain(`Universe: https://typst.app/universe/package/${name}`)
      expect(results[3]).toContain(`Recipe: _shared/packages/${name}/README.md`)
    }
    expect(results.slice(1).every((result) =>
      !result.includes('temporarily unavailable'))).toBe(true)
  } finally {
    await api.close()
  }
})
