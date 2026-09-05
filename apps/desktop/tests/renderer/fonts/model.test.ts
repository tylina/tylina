import { describe, expect, test } from 'vitest'

import {
  createTypstFontStyleSetting,
  filterFontFamilies,
  normalizeFontResource
} from '../../../../../packages/editor/src/fonts/model'

describe('font browser model', () => {
  test('creates a directly pasteable Typst text style setting', () => {
    expect(createTypstFontStyleSetting('Noto Sans "CJK"')).toBe(
      '#set text(font: "Noto Sans \\"CJK\\"")'
    )
  })
  test('normalizes and searches Tinymist font resources', () => {
    const families = normalizeFontResource({
      sources: [],
      families: [
        { name: 'Noto Sans CJK SC', infos: [{ name: 'Noto Sans CJK SC', style: 'normal', weight: 400 }] },
        { name: 'Libertinus Serif', infos: [{ name: 'Libertinus Serif', style: 'italic', weight: 400 }] }
      ]
    })

    expect(families.map((family) => family.name)).toEqual([
      'Libertinus Serif',
      'Noto Sans CJK SC'
    ])
    expect(filterFontFamilies(families, 'cjk')).toHaveLength(1)
    expect(filterFontFamilies(families, 'italic')[0].name).toBe('Libertinus Serif')
  })

  test('rejects malformed resources', () => {
    expect(() => normalizeFontResource({ symbols: [] })).toThrow(
      'invalid font resource'
    )
  })
})
