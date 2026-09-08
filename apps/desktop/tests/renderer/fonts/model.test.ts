import { describe, expect, test } from 'vitest'

import {
  createTypstFontStyleSetting,
  filterFontFamilies,
  fontWeightLabel,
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

test('preserves variable font axes instead of reducing them to the default weight', () => {
  const axes = [{ tag: 'wght', min: 300, max: 700, default: 300 },
    { tag: 'wdth', min: 75, max: 125, default: 100 }]
  const [family] = normalizeFontResource({ families: [{ name: 'Variable fixture', infos: [{
    name: 'Variable fixture', weight: 300, axes
  }] }] })
  expect(family.variants[0]).toMatchObject({ weight: 300, axes })
  expect(fontWeightLabel(family.variants[0])).toBe('Weight 300–700')
})

test('ignores malformed axis ranges without inventing variable font coverage', () => {
  const [family] = normalizeFontResource({ families: [{ name: 'Fixture', infos: [{ name: 'Fixture', axes: [
    { tag: 'wght', min: 700, max: 300, default: 400 },
    { tag: 'wdth', min: 75, max: 125, default: 150 },
    { tag: 'opsz', min: 6, max: Infinity, default: 12 },
    null
  ] }] }] })
  expect(family.variants[0].axes).toEqual([])
})
