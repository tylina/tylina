import { createHash } from 'node:crypto'
import { expect, test } from 'vitest'
import { createTylinaMcpOpenImageToolMethods } from '../src/open-image-tools'

const liveTest = process.env.TYLINA_LIVE_OPENVERSE === '1' ? test : test.skip

liveTest('searches the real anonymous Openverse API without provider credentials', async () => {
  const tools = createTylinaMcpOpenImageToolMethods({
    sha256: (value) => createHash('sha256').update(value).digest('hex')
  })
  const result = await tools.searchImages({
    query: 'scientific diagram',
    licensePolicy: 'public-domain',
    page: 1,
    limit: 3
  })

  expect(result).toMatchObject({
    available: true,
    source: 'openverse',
    licenseReviewRequired: true
  })
  if (!result.available) return
  expect(result.results.length).toBeGreaterThan(0)
  for (const candidate of result.results) {
    expect(candidate.previewUrl).toBe(
      `https://api.openverse.org/v1/images/${candidate.id}/thumb/`
    )
    expect(['cc0', 'pdm']).toContain(candidate.license.code)
    expect(candidate.sourcePageUrl).toMatch(/^https?:\/\//u)
  }
}, 20_000)
