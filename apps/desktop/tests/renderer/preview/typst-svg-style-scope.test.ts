// @vitest-environment happy-dom

import { describe, expect, test } from 'vitest'

import {
  scopeTypstSvgStyles,
  typstSvgStyleScopeClass
} from '../../../../../packages/editor/src/preview/typst-svg-style-scope'

describe('Typst SVG style scope', () => {
  test('keeps renderer selectors inside the preview root', () => {
    const rootElement = document.createElement('div')
    rootElement.classList.add(typstSvgStyleScopeClass)
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    const style = document.createElementNS('http://www.w3.org/2000/svg', 'style')
    style.textContent = `
      svg { fill: none; }
      .outline_glyph path, path.outline_glyph { fill: var(--glyph_fill); }
      @media (width > 1px) {
        .typst-text { pointer-events: bounding-box; }
      }
      @keyframes typst-jump-ripple-effect {
        to { opacity: 0; }
      }
    `
    svg.append(style)

    scopeTypstSvgStyles(svg)
    rootElement.append(svg)

    const scopedCss = style.textContent ?? ''
    expect(scopedCss).toContain(`@scope (.${typstSvgStyleScopeClass})`)
    expect(scopedCss).toContain('svg { fill: none; }')
    expect(scopedCss).toContain(
      '.outline_glyph path, path.outline_glyph { fill: var(--glyph_fill); }'
    )
    expect(scopedCss).toContain('.typst-text { pointer-events: bounding-box; }')
    expect(scopedCss).toContain('@keyframes typst-jump-ripple-effect')
    expect(style.getAttribute('data-tylina-style-scope')).toBe('preview')

    scopeTypstSvgStyles(svg)
    expect(style.textContent).toBe(scopedCss)
  })
})
