// @vitest-environment happy-dom
import { afterEach, beforeAll, expect, test } from 'vitest'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'
import { MonacoWorkspaceSourceRepository } from '../../../../../../packages/editor/src/editor/source-repository/monaco-workspace-source-repository'
import { initializeTylinaMonacoServices } from '../../../../../../packages/editor/src/editor/source-repository/monaco-workspace-edit-bridge'

const repositories: MonacoWorkspaceSourceRepository[] = []
beforeAll(() => initializeTylinaMonacoServices())
afterEach(() => { for (const repository of repositories.splice(0)) repository.dispose() })

test('lazy models retain imported BOM and mixed endings through edits and native Undo', async () => {
  const text = '\ufeff= Imported\r\n\n中文😀.\rTail.\n'
  const repository = new MonacoWorkspaceSourceRepository({ id: 'mixed', rootPath: '/mixed',
    mainFilePath: '/mixed/main.typ', files: { '/mixed/main.typ': 'Main', '/mixed/chapter.typ': text },
    languageId: 'plaintext' })
  repositories.push(repository)
  const file = '/mixed/chapter.typ'
  const before = repository.getSnapshot()
  const model = repository.getModel(file)
  expect(model.getValue()).toBe(text)
  expect(repository.getSnapshot().revision).toBe(before.revision)
  repository.applyExternalSnapshot({ mainFilePath: '/mixed/main.typ',
    files: { '/mixed/main.typ': 'Main', [file]: text } })
  expect(repository.getSnapshot().revision).toBe(before.revision)
  expect(model.getValue()).toBe(text)
  expect(model.getValueLength()).toBe(text.length)
  const lines = text.split(/\r\n|\r|\n/u)
  expect(model.getLinesContent()).toEqual(lines)
  for (const [index, line] of lines.entries()) expect(model.getLineLength(index + 1)).toBe(line.length)
  for (const [eol, preference] of [['\n', monaco.editor.EndOfLinePreference.LF],
    ['\r\n', monaco.editor.EndOfLinePreference.CRLF]] as const) {
    const converted = lines.join(eol)
    expect(model.getValue(preference)).toBe(converted)
    expect(model.getValueLength(preference)).toBe(converted.length)
  }
  expect(model.getCharacterCountInRange(model.getFullModelRange())).toBe([...text].length)
  const snapshot = model.createSnapshot()
  let chunk: string | null; let value = ''
  while ((chunk = snapshot.read()) !== null) value += chunk
  expect(value).toBe(text)
  for (const offset of [0, 1, text.indexOf('中文'), text.indexOf('Tail'), text.length]) {
    expect(model.getOffsetAt(model.getPositionAt(offset))).toBe(offset)
  }
  const start = model.getPositionAt(text.indexOf('\r\n'))
  const end = model.getPositionAt(text.indexOf('Tail'))
  model.pushEditOperations(null, [{ range: monaco.Range.fromPositions(start, end), text: '\nNew\r\n' }], () => null)
  model.pushStackElement()
  const edited = text.slice(0, text.indexOf('\r\n')) + '\nNew\r\nTail.\n'
  expect(model.getValue()).toBe(edited)
  expect(repository.getSnapshot().files.get(file)?.text.getText()).toBe(edited)
  expect(await repository.undo(file)).toMatchObject({ status: 'applied' })
  expect(model.getValue()).toBe(text)
  expect(repository.getSnapshot().files.get(file)?.text.getText()).toBe(text)
  expect(await repository.redo(file)).toMatchObject({ status: 'applied' })
  expect(model.getValue()).toBe(edited)
})

test.each(['a\rb\r', '\ufeffa\r\nb\n', 'a\nb\r\n\r', 'a\r\nb\r\n'])
('whole-file replacement and Undo restore imported bytes: %j', async (text) => {
  const file = '/replacement/main.typ'
  const repository = new MonacoWorkspaceSourceRepository({ id: 'replacement', rootPath: '/replacement',
    mainFilePath: file, files: { [file]: text }, languageId: 'plaintext' })
  repositories.push(repository)
  const model = repository.getModel(file)
  expect(model.getValue()).toBe(text)
  repository.applyExternalSnapshot({ mainFilePath: file,
    files: { [file]: 'Updated\ncontent\n' } })
  expect(model.getValue()).toBe('Updated\ncontent\n')
  expect(await repository.undo(file)).toMatchObject({ status: 'applied' })
  expect(model.getValue()).toBe(text)
  expect(repository.getSnapshot().files.get(file)?.text.getText()).toBe(text)
  expect(await repository.redo(file)).toMatchObject({ status: 'applied' })
  expect(model.getValue()).toBe('Updated\ncontent\n')
})

test('ordinary Monaco models keep the upstream normalization policy', () => {
  const model = monaco.editor.createModel('A', 'plaintext')
  try {
    model.applyEdits([{ range: model.getFullModelRange(), text: 'a\r\nb\r' }])
    expect(model.getValue()).toBe('a\nb\n')
  } finally { model.dispose() }
})

test.each(['\n', '\r\n', '\r', 'Text\n'])('editing after a preserved CR supports native Undo: %j', async (insert) => {
  const file = '/cr/main.typ'
  const repository = new MonacoWorkspaceSourceRepository({ id: 'cr', rootPath: '/cr',
    mainFilePath: file, files: { [file]: 'A\r' }, languageId: 'plaintext' })
  repositories.push(repository)
  const model = repository.getModel(file)
  const end = model.getPositionAt(2)
  model.pushEditOperations(null, [{ range: monaco.Range.fromPositions(end), text: insert }], () => null)
  model.pushStackElement()
  expect(model.getValue()).toBe('A\r' + insert)
  await repository.undo(file)
  expect(model.getValue()).toBe('A\r')
  await repository.redo(file)
  expect(model.getValue()).toBe('A\r' + insert)
})

test('multi-cursor deletion that joins CRLF pairs retains exact history offsets', async () => {
  const source = 'A\rX\nB\rY\nC'
  const file = '/joins/main.typ'
  const repository = new MonacoWorkspaceSourceRepository({ id: 'joins', rootPath: '/joins',
    mainFilePath: file, files: { [file]: source }, languageId: 'plaintext' })
  repositories.push(repository)
  const model = repository.getModel(file)
  const [decoration] = model.deltaDecorations([], [{ range: monaco.Range.fromPositions(
    model.getPositionAt(4), model.getPositionAt(5)), options: {} }])
  model.pushEditOperations(null, [2, 6].map((offset) => ({
    range: monaco.Range.fromPositions(model.getPositionAt(offset), model.getPositionAt(offset + 1)), text: ''
  })), () => null)
  model.pushStackElement()
  expect(model.getValue()).toBe('A\r\nB\r\nC')
  expect(model.getValueInRange(model.getDecorationRange(decoration!)!)).toBe('B')
  await repository.undo(file)
  expect(model.getValue()).toBe(source)
  await repository.redo(file)
  expect(model.getValue()).toBe('A\r\nB\r\nC')
})

test('touching edits retain correct line events when their replacement boundaries join CRLF', async () => {
  const file = '/touch/main.typ'
  const repository = new MonacoWorkspaceSourceRepository({ id: 'touch', rootPath: '/touch',
    mainFilePath: file, files: { [file]: 'A\rX' }, languageId: 'plaintext' })
  repositories.push(repository)
  const model = repository.getModel(file)
  model.pushEditOperations(null, [
    { range: monaco.Range.fromPositions(model.getPositionAt(2), model.getPositionAt(3)), text: '' },
    { range: monaco.Range.fromPositions(model.getPositionAt(3)), text: '\n' }
  ], () => null)
  model.pushStackElement()
  expect(model.getValue()).toBe('A\r\n')
  await repository.undo(file)
  expect(model.getValue()).toBe('A\rX')
  await repository.redo(file)
  expect(model.getValue()).toBe('A\r\n')
})
