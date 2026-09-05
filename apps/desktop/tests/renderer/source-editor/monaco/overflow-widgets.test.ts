// @vitest-environment happy-dom

import { describe, expect, test } from 'vitest'

import {
  createMonacoOverflowWidgetCommand,
  isMonacoOverflowWidgetOwnedBy
} from '../../../../../../packages/editor/src/source-editor/monaco/overflow-widgets'

describe('Monaco overflow widget commands', () => {
  test('restores accept and cancel commands for an externally hosted rename input', () => {
    const input = document.createElement('input')
    input.className = 'rename-input'

    expect(createMonacoOverflowWidgetCommand({
      isComposing: false,
      key: 'Enter',
      target: input
    })).toBe('acceptRenameInput')
    expect(createMonacoOverflowWidgetCommand({
      isComposing: false,
      key: 'Escape',
      target: input
    })).toBe('cancelRenameInput')
  })

  test('does not steal composition or unrelated overflow-widget keys', () => {
    const renameInput = document.createElement('input')
    renameInput.className = 'rename-input'
    const completionInput = document.createElement('input')

    expect(createMonacoOverflowWidgetCommand({
      isComposing: true,
      key: 'Enter',
      target: renameInput
    })).toBeNull()
    expect(createMonacoOverflowWidgetCommand({
      isComposing: false,
      key: 'ArrowDown',
      target: renameInput
    })).toBeNull()
    expect(createMonacoOverflowWidgetCommand({
      isComposing: false,
      key: 'Enter',
      target: completionInput
    })).toBeNull()
  })

  test('recognizes an externally hosted widget as owned Lens focus', () => {
    const sourceHost = document.createElement('div')
    sourceHost.dataset.monacoOverflowOwner = 'source-editor'
    const lensHost = document.createElement('div')
    lensHost.dataset.monacoOverflowOwner = 'source-lens'
    const renameInput = document.createElement('input')
    lensHost.append(renameInput)
    document.body.append(sourceHost, lensHost)

    expect(isMonacoOverflowWidgetOwnedBy(renameInput, 'source-lens')).toBe(true)
    expect(isMonacoOverflowWidgetOwnedBy(renameInput, 'source-editor')).toBe(false)
    expect(isMonacoOverflowWidgetOwnedBy(document.body, 'source-lens')).toBe(false)
  })
})
