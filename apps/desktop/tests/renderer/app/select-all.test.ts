// @vitest-environment happy-dom

import { afterEach, describe, expect, test } from 'vitest'

import { selectAllInFocusedNativeEditor } from '../../../../../packages/editor/src/app/select-all'

describe('application select all', () => {
  afterEach(() => {
    document.body.replaceChildren()
  })

  test('keeps native text inputs local', () => {
    const input = document.createElement('input')
    input.value = 'local value'
    document.body.append(input)
    input.focus()

    expect(selectAllInFocusedNativeEditor()).toBe(true)
    expect(input.selectionStart).toBe(0)
    expect(input.selectionEnd).toBe(input.value.length)
  })

  test('leaves Document and Monaco input bridges to their owning editors', () => {
    const documentInput = document.createElement('textarea')
    documentInput.dataset.testid = 'document-input-bridge'
    const monaco = document.createElement('div')
    monaco.className = 'monaco-editor'
    const monacoInput = document.createElement('textarea')
    monaco.append(monacoInput)
    document.body.append(documentInput, monaco)

    expect(selectAllInFocusedNativeEditor(documentInput)).toBe(false)
    expect(selectAllInFocusedNativeEditor(monacoInput)).toBe(false)
  })
})
