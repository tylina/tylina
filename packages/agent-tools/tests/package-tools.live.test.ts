import { readFile } from 'node:fs/promises'

import { expect, test } from 'vitest'

import { createTylinaMcpPackageToolMethods } from '@tylina/agent-tools/package-tools'

const liveTest = process.env.TYLINA_LIVE_PACKAGE_TEST === '1' ? test : test.skip
const skillsRoot = new URL('../../../integrations/tylina-skill/skills/', import.meta.url)

liveTest('searches the live official package index and applies packaged Skill routes', async () => {
  const tools = createTylinaMcpPackageToolMethods({
    readSkillResource: async ({ path }) => {
      const content = await readFile(new URL(path, skillsRoot), 'utf8')
      return {
        available: true,
        path,
        mediaType: 'application/json',
        bytes: Buffer.byteLength(content),
        sha256: 'live-test',
        content
      }
    }
  })

  const music = await tools.listPackages({
    query: 'scoryst',
    offset: 0,
    limit: 3
  })
  expect(music).toMatchObject({
    available: true,
    packages: [{
      name: 'scoryst',
      recipePath: '_shared/packages/scoryst/README.md'
    }]
  })
  if (!music.available) throw new Error(music.error)
  expect(music.packages[0]?.spec).toMatch(/^@preview\/scoryst:/u)
  expect(music.packages[0]?.skillPaths).toContain('typst-music/SKILL.md')
  expect(music.packages[0]?.skillPaths).not.toContain('typst-charts/SKILL.md')
  expect(music.packages[0]?.skillPaths).not.toContain('typst-diagrams/SKILL.md')

  const education = await tools.listPackages({
    query: 'exam',
    discipline: 'education',
    offset: 0,
    limit: 12
  })
  if (!education.available) throw new Error(education.error)
  expect(education.packages.length).toBeGreaterThan(0)
  expect(education.packages.every((entry) =>
    entry.skillPaths.includes('typst-education/SKILL.md'))).toBe(true)
})
