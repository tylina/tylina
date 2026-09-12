import { expect, test } from 'vitest'
import { planTemplateInsertion } from '@tylina/templates/insertion'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'

function prepared(): PersistedWorkspaceRecord {
  return { rootPath: '/prepared', mainFilePath: '/prepared/demo.typ', activeSourceFilePath: '/prepared/demo.typ', files: {
    '/prepared/demo.typ': { path: '/prepared/demo.typ', contents: '#include "nested/中文.typ"' },
    '/prepared/nested/中文.typ': { path: '/prepared/nested/中文.typ', contents: 'Template' }
  }, resources: { '/prepared/fonts/test.ttf': { path: '/prepared/fonts/test.ttf', kind: 'font', contentsBase64: 'AA==' } } }
}

test.each(['/workspace', 'C:\\Work Space\\文档'])('keeps all relative source and resource paths in %s', (rootPath) => {
  const input = prepared()
  const result = planTemplateInsertion({ prepared: input, name: 'Slide', rootPath, occupiedPaths: [] })
  expect(result.files.map((file) => file.contents)).toEqual(Object.values(input.files).map((file) => file.contents))
  expect(result.resources[0]).toMatchObject({ kind: 'font', contentsBase64: 'AA==' })
  expect(result.files[0].path).toBe(result.entrypoint)
  expect(result.files[1].path).toContain('中文.typ')
})

test('isolates repeated insertion and file-versus-directory collisions without replacing files', () => {
  const result = planTemplateInsertion({ prepared: prepared(), name: 'Slide', rootPath: '/workspace', occupiedPaths: [
    '/workspace/templates', '/workspace/templates-2/Slide/demo.typ', '/workspace/templates-2/Slide-2'
  ] })
  expect(result.destination).toBe('/workspace/templates-2/Slide-3')
})

test.each(['../bad', '.', '..', 'bad/name', 'bad\\name'])('rejects invalid template name %s', (name) => {
  expect(() => planTemplateInsertion({ prepared: prepared(), name, rootPath: '/workspace', occupiedPaths: [] })).toThrow()
})

test('rejects resources that collide with source and escaped or missing entrypoints', () => {
  const input = prepared()
  const plan = () => planTemplateInsertion({ prepared: input, name: 'Slide', rootPath: '/workspace', occupiedPaths: [] })
  input.resources['/prepared/demo.typ'] = { path: '/prepared/demo.typ', kind: 'other', contentsBase64: 'AA==' }
  expect(plan).toThrow('conflicting')
  delete input.resources['/prepared/demo.typ']
  input.files['/outside.typ'] = { path: '/outside.typ', contents: 'Outside' }
  expect(plan).toThrow('outside')
  delete input.files['/outside.typ']
  input.mainFilePath = '/prepared/missing.typ'
  expect(plan).toThrow('entrypoint')
})
