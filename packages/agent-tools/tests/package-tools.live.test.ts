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

  const localizedMusic = await tools.listPackages({
    query: '乐谱',
    offset: 0,
    limit: 12
  })
  if (!localizedMusic.available) throw new Error(localizedMusic.error)
  expect(localizedMusic.packages).toContainEqual(expect.objectContaining({
    name: 'scoryst',
    universeUrl: 'https://typst.app/universe/package/scoryst',
    repository: 'https://github.com/bernsteining/scoryst',
    skillPaths: expect.arrayContaining(['typst-music/SKILL.md']),
    recipePath: '_shared/packages/scoryst/README.md'
  }))

  const barcode = await tools.listPackages({
    query: 'QR code',
    offset: 0,
    limit: 12
  })
  if (!barcode.available) throw new Error(barcode.error)
  const tiaoma = barcode.packages.find((entry) => entry.name === 'tiaoma')
  expect(tiaoma).toMatchObject({
    universeUrl: 'https://typst.app/universe/package/tiaoma',
    repository: 'https://github.com/Enter-tainer/zint-wasi',
    recipePath: '_shared/packages/tiaoma/README.md'
  })
  expect(tiaoma?.skillPaths).toContain('typst-office/SKILL.md')
  expect(tiaoma?.skillPaths).toContain('typst-poster/SKILL.md')
  expect(tiaoma?.skillPaths).toContain('typst-social-cover/SKILL.md')

  const localizedBarcode = await tools.listPackages({
    query: '二维码',
    offset: 0,
    limit: 12
  })
  if (!localizedBarcode.available) throw new Error(localizedBarcode.error)
  expect(localizedBarcode.packages).toContainEqual(expect.objectContaining({
    name: 'tiaoma',
    universeUrl: 'https://typst.app/universe/package/tiaoma',
    repository: 'https://github.com/Enter-tainer/zint-wasi',
    recipePath: '_shared/packages/tiaoma/README.md'
  }))

  const manuscriptAudit = await tools.listPackages({
    query: '论文引用检查',
    offset: 0,
    limit: 12
  })
  if (!manuscriptAudit.available) throw new Error(manuscriptAudit.error)
  expect(manuscriptAudit.packages).toContainEqual(expect.objectContaining({
    name: 'sanity',
    universeUrl: 'https://typst.app/universe/package/sanity',
    repository: 'https://github.com/techgustavo/sanity',
    skillPaths: expect.arrayContaining([
      'typst-academic/SKILL.md',
      'typst-research/SKILL.md'
    ]),
    recipePath: '_shared/packages/sanity/README.md'
  }))

  const localizedExam = await tools.listPackages({
    query: '中文试卷',
    offset: 0,
    limit: 12
  })
  if (!localizedExam.available) throw new Error(localizedExam.error)
  for (const [name, repository] of [
    ['examora', 'https://github.com/pdcxs/examora'],
    ['ezexam', 'https://github.com/gbchu/ezexam.git']
  ] as const) {
    expect(localizedExam.packages).toContainEqual(expect.objectContaining({
      name,
      universeUrl: `https://typst.app/universe/package/${name}`,
      repository,
      skillPaths: expect.arrayContaining(['typst-education/SKILL.md']),
      recipePath: `_shared/packages/${name}/README.md`
    }))
  }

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
  expect(education.routingAvailable).toBe(true)
  expect(education.localizedSearchAvailable).toBe(true)
})
