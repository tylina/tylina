import { expect, test } from 'vitest'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { createBrowserSkillResourceReader } from '@tylina/agent-tools/skill-assets'
import { buildSkillAssets } from '../config/skill-assets'
import { WORKSPACE_AGENT_SKILL_RESOURCE_IDS } from '@tylina/editor-host/workspace-agent-skills'

test('every advertised Skill and supported reference ships exact bytes, with lazy reads and a bounded cache', async () => {
  const assets = await buildSkillAssets(), base = new URL('https://tylina.test/app/')
  const manifest = JSON.parse(new TextDecoder().decode(assets.get('agent-skills/manifest.json')))
  const rootPackage = JSON.parse(await readFile(
    fileURLToPath(new URL('../../../package.json', import.meta.url)),
    'utf8'
  ))
  expect(manifest.collection).toEqual({
    version: rootPackage.version,
    minimumTylinaVersion: '0.15.0'
  })
  expect(manifest.resources.length).toBeGreaterThan(900)
  const calls: string[] = []
  const reader = createBrowserSkillResourceReader(base, { fetch: async (input, init) => {
    const url = new URL(String(input)), path = url.pathname.slice('/app/'.length)
    expect(url.origin).toBe(base.origin)
    expect(init?.credentials).toBe('same-origin'); expect(init?.redirect).toBe('error')
    calls.push(path)
    return new Response(assets.get(path), { status: assets.has(path) ? 200 : 404 })
  } })
  try {
    expect(calls).toEqual([])
    await expect(reader.describe()).resolves.toEqual(manifest.collection)
    await expect(reader.list()).resolves.toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: 'typst-authoring',
        path: 'typst-authoring/SKILL.md',
        description: expect.any(String)
      })
    ]))
    for (const skill of WORKSPACE_AGENT_SKILL_RESOURCE_IDS) {
      const path = `${skill}/SKILL.md`
      const result = await reader.read({ path })
      const original = await readFile(fileURLToPath(new URL(`../../../integrations/tylina-skill/skills/${path}`, import.meta.url)))
      expect(result).toMatchObject({ available: true, bytes: original.length })
    }
    for (const path of [
      '_shared/packages/skill-map.json',
      '_shared/packages/scoryst/README.md',
      '_shared/packages/scoryst/demo.typ'
    ]) {
      const result = await reader.read({ path })
      const original = await readFile(fileURLToPath(new URL(
        `../../../integrations/tylina-skill/skills/${path}`,
        import.meta.url
      )))
      expect(result).toMatchObject({ available: true, bytes: original.length })
    }
    const count = calls.length
    await reader.read({ path: 'typst-authoring/SKILL.md' })
    expect(calls.length).toBe(count)
    expect(calls.filter((path) => path.endsWith('manifest.json'))).toHaveLength(1)
    expect(calls.length).toBe(WORKSPACE_AGENT_SKILL_RESOURCE_IDS.length * 2 + 5)
    for (const item of manifest.resources) expect(createHash('sha256').update(assets.get(item.asset)!).digest('hex')).toBe(item.sha256)
  } finally { reader.dispose() }
})

test('hash mismatches, external asset URLs and unsupported paths never return successful Skill content', async () => {
  const hash = createHash('sha256').update('Correct').digest('hex')
  for (const asset of [`agent-skills/objects/${hash}.md`, `https://elsewhere.test/${hash}.md`]) {
    const requested: string[] = []
    const reader = createBrowserSkillResourceReader(new URL('https://tylina.test/app/'), { fetch: async (input) => {
      const url = new URL(String(input)); requested.push(url.href)
      if (url.pathname.endsWith('manifest.json')) return Response.json({ version: 1,
        collection: { version: '0.15.0', minimumTylinaVersion: '0.15.0' },
        resources: [{ path: 'typst-authoring/SKILL.md', asset, bytes: 7, sha256: hash }] })
      return new Response('Wrong!!')
    } })
    try {
      expect(await reader.read({ path: 'typst-authoring/SKILL.md' })).toMatchObject({ available: false })
      expect(requested.every((url) => new URL(url).origin === 'https://tylina.test')).toBe(true)
      const count = requested.length
      for (const path of ['../outside.md', '/outside.md', 'image.png']) expect(await reader.read({ path })).toMatchObject({ available: false })
      expect(requested.length).toBe(count)
    } finally { reader.dispose() }
  }
})
