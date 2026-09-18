import { expect, test, vi } from 'vitest'

import { sha256 } from '../src/crypto'
import { createBrowserSkillResourceReader } from '../src/skill-assets'

test('one cancelled Skill read does not abort the shared collection manifest load', async () => {
  const content = new TextEncoder().encode('# Music\nUse Scoryst.')
  const digest = await sha256(content)
  const manifest = new TextEncoder().encode(JSON.stringify({
    version: 1,
    collection: { version: '0.15.1', minimumTylinaVersion: '0.15.0' },
    resources: [{
      path: 'typst-music/SKILL.md',
      asset: `agent-skills/objects/${digest}.md`,
      bytes: content.byteLength,
      sha256: digest
    }]
  }))
  let resolveManifest!: (response: Response) => void
  const manifestResponse = new Promise<Response>((resolve) => {
    resolveManifest = resolve
  })
  let manifestSignal: AbortSignal | undefined
  const request = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).endsWith('/agent-skills/manifest.json')) {
      manifestSignal = init?.signal ?? undefined
      return manifestResponse
    }
    return new Response(content)
  })
  const resources = createBrowserSkillResourceReader(
    new URL('https://tylina.test/app/'),
    { fetch: request as typeof fetch }
  )
  const controller = new AbortController()
  const cancelled = resources.read(
    { path: 'typst-music/SKILL.md' },
    controller.signal
  )

  controller.abort(new Error('Stopped by the user'))
  await expect(cancelled).rejects.toThrow('Stopped by the user')
  expect(manifestSignal?.aborted).toBe(false)

  const active = resources.read({ path: 'typst-music/SKILL.md' })
  resolveManifest(new Response(manifest))
  await expect(active).resolves.toMatchObject({
    available: true,
    content: '# Music\nUse Scoryst.'
  })
  expect(request.mock.calls.filter(([input]) =>
    String(input).endsWith('/agent-skills/manifest.json')
  )).toHaveLength(1)
  resources.dispose()
})

test('Skill listing caches only frontmatter metadata, not fetched entrypoint bodies', async () => {
  const catalog = new TextEncoder().encode(JSON.stringify({
    version: 1,
    collection: { version: '0.15.1', minimumTylinaVersion: '0.15.0' },
    skills: [{ id: 'typst-authoring', dependencies: [] }],
    entrypoints: []
  }))
  const skill = new TextEncoder().encode([
    '---',
    'name: typst-authoring',
    'description: Core Typst guidance.',
    '---',
    '# Typst authoring'
  ].join('\n'))
  const resourcesByPath = new Map([
    ['catalog.json', catalog],
    ['typst-authoring/SKILL.md', skill]
  ])
  const entries = await Promise.all([...resourcesByPath].map(async ([path, bytes]) => {
    const digest = await sha256(bytes)
    return {
      path,
      asset: `agent-skills/objects/${digest}.txt`,
      bytes: bytes.byteLength,
      sha256: digest
    }
  }))
  const byUrl = new Map(entries.map((entry) => [
    new URL(entry.asset, 'https://tylina.test/app/').href,
    resourcesByPath.get(entry.path)!
  ]))
  const request = vi.fn(async (input: RequestInfo | URL) => {
    if (String(input).endsWith('/agent-skills/manifest.json')) {
      return Response.json({
        version: 1,
        collection: { version: '0.15.1', minimumTylinaVersion: '0.15.0' },
        resources: entries
      })
    }
    const bytes = byUrl.get(String(input))
    return new Response(bytes, { status: bytes ? 200 : 404 })
  })
  const reader = createBrowserSkillResourceReader(
    new URL('https://tylina.test/app/'),
    { fetch: request as typeof fetch }
  )

  await expect(reader.list()).resolves.toEqual([{
    id: 'typst-authoring',
    path: 'typst-authoring/SKILL.md',
    description: 'Core Typst guidance.'
  }])
  await expect(reader.list()).resolves.toHaveLength(1)
  await expect(reader.read({ path: 'typst-authoring/SKILL.md' }))
    .resolves.toMatchObject({ available: true })
  await expect(reader.read({ path: 'typst-authoring/SKILL.md' }))
    .resolves.toMatchObject({ available: true })

  const skillUrl = new URL(
    entries.find((entry) => entry.path === 'typst-authoring/SKILL.md')!.asset,
    'https://tylina.test/app/'
  ).href
  expect(request.mock.calls.filter(([input]) => String(input) === skillUrl))
    .toHaveLength(2)
  reader.dispose()
})
