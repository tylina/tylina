import assert from 'node:assert/strict'
import { test } from 'node:test'

import { formatElectronFailureOutput } from './failure-output.mjs'

test('keeps concise Electron output unchanged', () => {
  assert.equal(
    formatElectronFailureOutput('first line\nlast diagnostic'),
    'first line\nlast diagnostic'
  )
})

test('bounds Electron failure output while preserving the diagnostic tail', () => {
  const output = [
    'startup',
    ...Array.from({ length: 20 }, (_, index) => `performance sample ${index}`),
    'fatal diagnostic'
  ].join('\n')

  const formatted = formatElectronFailureOutput(output, {
    maxLines: 4,
    maxCharacters: 80
  })

  assert.match(formatted, /earlier Electron output omitted/u)
  assert.match(formatted, /fatal diagnostic$/u)
  assert.doesNotMatch(formatted, /startup/u)
  assert.ok(formatted.length < output.length)
})

test('reports an empty Electron log explicitly', () => {
  assert.equal(formatElectronFailureOutput(' \n '), '(no Electron output)')
})
