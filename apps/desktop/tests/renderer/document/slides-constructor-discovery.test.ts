import { describe, expect, test } from 'vitest'

import { createSlideConstructorCandidates } from '../../../../../packages/editor/src/document/slides-constructor-discovery'
import { createClampedMenuPosition } from '../../../../../packages/editor/src/document/slides-menus'

describe('slide constructor completion candidates', () => {
  test('keeps every LSP function snippet without guessing from its name', () => {
    expect(createSlideConstructorCandidates({
      items: [
        {
          label: 'canvas.bracket',
          kind: 3,
          insertTextFormat: 2,
          textEdit: { newText: 'canvas[${}]', range: {} }
        },
        {
          label: 'fake-slide.bracket',
          kind: 3,
          insertTextFormat: 2,
          insertText: 'fake-slide[${}]'
        },
        {
          label: 'not-a-function',
          kind: 6,
          insertTextFormat: 2,
          insertText: 'ignored[${}]'
        },
        {
          label: 'duplicate-label-does-not-matter',
          kind: 3,
          insertTextFormat: 2,
          insertText: 'canvas[${}]'
        }
      ]
    })).toEqual([
      {
        label: 'canvas.bracket',
        insertText: 'canvas[${}]',
        insertTextFormat: 'snippet'
      },
      {
        label: 'fake-slide.bracket',
        insertText: 'fake-slide[${}]',
        insertTextFormat: 'snippet'
      }
    ])
  })

  test('keeps a context menu inside every viewport edge', () => {
    expect(createClampedMenuPosition({
      x: 995,
      y: 790,
      width: 180,
      height: 240,
      viewportWidth: 1000,
      viewportHeight: 800
    })).toEqual({ left: 812, top: 552 })
    expect(createClampedMenuPosition({
      x: -20,
      y: -10,
      width: 180,
      height: 240,
      viewportWidth: 1000,
      viewportHeight: 800
    })).toEqual({ left: 8, top: 8 })
    expect(createClampedMenuPosition({
      x: 270,
      y: 1050,
      width: 180,
      height: 260,
      viewportWidth: 2000,
      viewportHeight: 1200,
      viewportBottom: 1150
    })).toEqual({ left: 270, top: 882 })
  })
})
