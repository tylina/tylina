// @vitest-environment happy-dom

import { describe, expect, test } from 'vitest'

import {
  captureTypstSvgDefinitionSnapshot,
  parseTypstSvg,
  readMissingLocalSvgReferenceIds,
  synchronizeTypstSvgDefinitions
} from
  '../../../../../packages/editor/src/preview/typst-svg-dom'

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

  test('synchronizes a nested definition chain without replacing existing definitions', () => {
    const rootElement = document.createElement('div')
    rootElement.innerHTML = `
      <svg xmlns="http://www.w3.org/2000/svg">
        <defs class="glyph"><path id="existing" d="M 0 0" /></defs>
        <g class="typst-page">
          <use href="#existing" />
          <use href="#outer" />
        </g>
      </svg>
    `
    const fullSessionSvg = `
      <svg xmlns="http://www.w3.org/2000/svg">
        <defs>
          <g id="outer"><use href="#middle" /></g>
          <g id="middle"><use href="#leaf" /></g>
          <path id="leaf" d="M 0 0 L 1 1" />
        </defs>
      </svg>
    `
    const existingDefinition = rootElement.querySelector('#existing')

    const targetSvg = rootElement.querySelector('svg')!
    const sourceSvg = parseTypstSvg(
      fullSessionSvg.replace(
        '<defs>',
        '<defs class="glyph"><path id="existing" d="M 0 0" />'
      )
    )
    const synchronizedIds = synchronizeTypstSvgDefinitions(
      targetSvg,
      captureTypstSvgDefinitionSnapshot(sourceSvg)
    )

    expect(synchronizedIds).toEqual(new Set(['outer', 'middle', 'leaf']))
    expect(rootElement.querySelector('#existing')).toBe(existingDefinition)
    expect(readMissingLocalSvgReferenceIds(rootElement)).toEqual([])
    expect(synchronizeTypstSvgDefinitions(
      targetSvg,
      captureTypstSvgDefinitionSnapshot(parseTypstSvg(fullSessionSvg))
    )).toEqual(new Set())
  })
})
