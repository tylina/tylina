// @vitest-environment happy-dom

import { describe, expect, test } from 'vitest'

import { readMissingLocalSvgReferenceIds } from
  '../../../src/renderer/src/preview/typst-svg-dom'

describe('Typst SVG DOM references', () => {
  test('finds missing href, presentation, style, and nested definition references', () => {
    const rootElement = document.createElement('div')
    rootElement.innerHTML = `
      <svg xmlns="http://www.w3.org/2000/svg">
        <defs>
          <g id="present"><use href="#nested-missing" /></g>
          <linearGradient id="gradient" />
        </defs>
        <g class="typst-page">
          <use href="#present" />
          <use href="#glyph-missing" />
          <rect fill="url(#gradient)" stroke="url(#stroke-missing)" />
          <rect style="filter: url('&num;filter-missing')" />
        </g>
      </svg>
    `

    expect(new Set(readMissingLocalSvgReferenceIds(rootElement))).toEqual(new Set([
      'nested-missing',
      'glyph-missing',
      'stroke-missing',
      'filter-missing'
    ]))
  })

  test('ignores ordinary SVG attributes without local references', () => {
    const rootElement = document.createElement('div')
    rootElement.innerHTML = `
      <svg xmlns="http://www.w3.org/2000/svg">
        <g class="typst-page">
          <path fill="#fff" stroke="black" d="M 0 0 L 1 1" />
          <text style="font-size: 12px">Text</text>
        </g>
      </svg>
    `

    expect(readMissingLocalSvgReferenceIds(rootElement)).toEqual([])
  })
})
