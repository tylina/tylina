// @vitest-environment happy-dom

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, test } from 'vitest'

import { findRepoRootPath } from '../../../../tests/repo-root'

const repoRootPath = findRepoRootPath()
const baseStyles = readFileSync(
  resolve(repoRootPath, 'packages/editor/src/styles/base.css'),
  'utf8'
)

describe('editable cursor styles', () => {
  test('uses an I-beam only for enabled text-editable controls', () => {
    const style = document.createElement('style')
    style.textContent = baseStyles
    document.head.append(style)

    const textInput = document.createElement('input')
    textInput.type = 'text'
    const numberInput = document.createElement('input')
    numberInput.type = 'number'
    const textArea = document.createElement('textarea')
    const contentEditable = document.createElement('div')
    contentEditable.setAttribute('contenteditable', 'plaintext-only')
    const checkbox = document.createElement('input')
    checkbox.type = 'checkbox'
    const disabledInput = document.createElement('input')
    disabledInput.type = 'text'
    disabledInput.disabled = true
    document.body.append(
      textInput,
      numberInput,
      textArea,
      contentEditable,
      checkbox,
      disabledInput
    )

    expect(getComputedStyle(textInput).cursor).toBe('text')
    expect(getComputedStyle(numberInput).cursor).toBe('text')
    expect(getComputedStyle(textArea).cursor).toBe('text')
    expect(getComputedStyle(contentEditable).cursor).toBe('text')
    expect(getComputedStyle(checkbox).cursor).not.toBe('text')
    expect(getComputedStyle(disabledInput).cursor).not.toBe('text')
  })
})
