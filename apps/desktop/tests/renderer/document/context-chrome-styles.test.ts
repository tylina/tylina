// @vitest-environment happy-dom

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

let style: HTMLStyleElement

beforeAll(() => {
  style = document.createElement('style')
  style.textContent = readFileSync(
    resolve('../../packages/editor/src/styles/document-context-chrome.css'),
    'utf8'
  )
  document.head.append(style)
})

afterAll(() => style.remove())

describe('Document context chrome styles', () => {
  test('resets the Typst SVG host line height for selection overflow labels', () => {
    const host = document.createElement('div')
    host.style.lineHeight = '0'
    host.innerHTML = `
      <div class="documentSelectionToolbar">
        <span class="documentSelectionOverflowControl">
          <span class="documentSelectionOverflowMenu">
            <button><svg></svg><strong>Copy</strong></button>
          </span>
        </span>
      </div>
    `
    document.body.append(host)

    const button = host.querySelector<HTMLButtonElement>(
      '.documentSelectionOverflowMenu > button'
    )!
    expect(getComputedStyle(button).lineHeight).toBe('1.25')

    host.remove()
  })
})
