import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { describe, expect, test } from 'vitest'

describe('template gallery CSS', () => {
  test('constrains tall template thumbnails inside their preview frames', async () => {
    const css = await readFile(join(__dirname, 'template-gallery.css'), 'utf8')

    expect(css).toMatch(/\.templateGalleryThumbnail\s*\{[^}]*overflow:\s*hidden;/su)
    expect(css).toMatch(/\.templateGalleryThumbnail img\s*\{[^}]*box-sizing:\s*border-box;/su)
    expect(css).toMatch(/\.templateGalleryThumbnail img\s*\{[^}]*max-inline-size:\s*100%;/su)
    expect(css).toMatch(/\.templateGalleryThumbnail img\s*\{[^}]*max-block-size:\s*100%;/su)
  })
})
