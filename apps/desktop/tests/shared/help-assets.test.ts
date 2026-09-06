import { expect, test } from 'vitest'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { HELP_DOCUMENTS } from '@tylina/editor-host/help-documents'
import { buildHelpAssets } from '../../../web/config/help-assets'

test('both Help languages retain every original document byte in immutable, bounded lazy assets', async () => {
  const { assets, catalog } = await buildHelpAssets()
  expect(catalog.map((asset) => asset.locale)).toEqual(['en', 'zh-CN'])
  for (const asset of catalog) {
    const bytes = assets.get(asset.asset)!
    expect(bytes.length).toBe(asset.bytes)
    expect(bytes.length).toBeLessThan(512 * 1024)
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(asset.sha256)
    const bundle = JSON.parse(new TextDecoder().decode(bytes))
    expect(Object.keys(bundle.files)).toEqual(HELP_DOCUMENTS.map((document) => document.fileName))
    for (const document of HELP_DOCUMENTS) {
      const expected = await readFile(new URL(`../../resources/help/${asset.locale}/${document.fileName}`, import.meta.url))
      expect(Buffer.from(bundle.files[document.fileName])).toEqual(expected)
    }
  }
})
