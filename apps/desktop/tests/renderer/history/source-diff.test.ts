import { expect, test } from 'vitest'
import { createSourceDiffLines } from '../../../../../packages/editor/src/versioning/source-diff'

test('separate revisions retain exact unchanged context and independent line numbers', () => {
  const original = Array.from({ length: 30 }, (_, i) => `Paragraph ${i + 1}`).join('\n') + '\n'
  const current = original.replace('Paragraph 3', 'Revised opening').replace('Paragraph 25', 'Expanded\nClosing')
  const lines = createSourceDiffLines(original, current)
  expect(lines.filter((line) => line.kind === 'removed').map((line) => line.text)).toEqual(['Paragraph 3', 'Paragraph 25'])
  expect(lines.filter((line) => line.kind === 'added').map((line) => line.text)).toEqual(['Revised opening', 'Expanded', 'Closing'])
  expect(lines).toContainEqual({ kind: 'context', text: 'Paragraph 26', previousLine: 26, currentLine: 27 })
  expect(lines.some((line) => line.kind === 'omitted')).toBe(true)
  const full = createSourceDiffLines(original, current, { fullFile: true })
  expect(full.filter((line) => line.kind === 'context')).toHaveLength(28)
  expect(full.some((line) => line.kind === 'omitted')).toBe(false)
})

test('a missing final newline is visible as a change', () => {
  const lines = createSourceDiffLines('正文\r\nLast line\n', '正文\r\nLast line')
  expect(lines.some((line) => line.kind === 'removed')).toBe(true)
  expect(lines.some((line) => line.kind === 'added')).toBe(true)
  expect(lines.find((line) => line.kind === 'added')?.ending).toBe('none')
})

test('complete comparisons can reconstruct both exact texts including BOM, blank lines and CRLF', () => {
  for (const [before, after] of [
    ['\ufeff第一段\r\n\r\nOld\r\n', '\ufeff第一段\r\nNew\r\n\r\n尾段'],
    ['', 'Created\n\n'], ['Deleted\n', ''], ['Repeated\nRepeated\nLast', 'Repeated\nInserted\nRepeated\nLast']
  ]) {
    const lines = createSourceDiffLines(before, after, { fullFile: true })
    for (const [text, excluded] of [[before, 'added'], [after, 'removed']] as const) {
      const rows = lines.filter((line) => line.kind !== excluded)
      expect(rows.map((line) => line.text + (line.ending === 'none' ? '' : line.ending === 'crlf' ? '\r\n' : '\n')).join('')).toBe(text)
      expect(rows.every((line) => line.kind !== 'omitted' && line.kind !== 'unavailable')).toBe(true)
    }
  }
})

test('oversized comparisons report their limit without manufacturing a replacement', () => {
  expect(createSourceDiffLines('Original\n', 'a'.repeat(2 * 1024 * 1024 + 1))).toEqual([
    { kind: 'unavailable', text: '', previousLine: null, currentLine: null }
  ])
})
