import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, test } from 'vitest'

const styles = readFileSync(
  resolve('../../packages/editor/src/styles/slides-workspace.css'),
  'utf8'
)

describe('Slides sidebar selection styles', () => {
  test('uses the page-frame selection treatment for keyboard focus', () => {
    expect(styles).toContain(`.slidesSidebarThumbnail:focus-visible {
  outline: none;
}`)
    expect(styles).toContain(`.slidesSidebarThumbnail:focus-visible .slidesSidebarPageFrame,
.slidesSidebarThumbnail[data-active='true'] .slidesSidebarPageFrame`)
  })

  test('fills each page-specific frame without a raster rounding gutter', () => {
    expect(styles).toContain(`.slidesSidebarPageFrame img {`)
    expect(styles).toContain('object-fit: fill;')
    expect(styles).not.toContain('object-fit: contain;')
  })
})
