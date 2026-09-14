import { expect, test } from 'vitest'
import { createExportDownloads } from '../../../browser-host/src/export'
import type { WriteExportResultRequest } from '@tylina/editor-host/export'

const request: WriteExportResultRequest = { workspaceRootPath: '/workspaces/project', mainFilePath: '/workspaces/project/中文 1.1.typ',
  format: 'svg', destination: null, reveal: false, response: { totalPages: 12, items: [
    { page: 0, path: '/untrusted/name', data: btoa('first') }, { page: 9, path: null, data: btoa('tenth') }
  ] } }

test('page names preserve Unicode and dots, physical numbering and exact decoded bytes', () => {
  const result = createExportDownloads(request)
  expect(Object.keys(result.files)).toEqual(['中文 1.1-01.svg', '中文 1.1-10.svg'])
  expect(new TextDecoder().decode(result.files['中文 1.1-10.svg'])).toBe('tenth')
  expect(result.archiveName).toBe('中文 1.1-svg.zip')
})

test('invalid or duplicate output names cannot produce a partially missing archive', () => {
  expect(() => createExportDownloads({ ...request, pageNumberTemplate: 'all-pages' })).toThrow('filenames must be unique')
  expect(() => createExportDownloads({ ...request, response: { path: null, data: null } })).toThrow('no export data')
  expect(() => createExportDownloads({ ...request, response: { path: null, data: 'invalid!base64' } })).toThrow()
})

test('empty text files and query YAML retain their actual format', () => {
  expect(createExportDownloads({ ...request, format: 'text', extension: 'txt', response: { path: null, data: '' } }).files['中文 1.1.txt']).toHaveLength(0)
  expect(createExportDownloads({ ...request, format: 'query', extension: 'yaml', response: { path: null, data: btoa('key: value') } }).mimeType).toBe('application/yaml')
})

test('editable and visual presentations download as one PPTX file', () => {
  for (const format of ['pptx-visual', 'pptx-editable'] as const) {
    const result = createExportDownloads({
      ...request,
      format,
      extension: 'pptx',
      response: { path: null, data: null },
      dataBytes: new TextEncoder().encode('PK presentation')
    })
    expect(Object.keys(result.files)).toEqual(['中文 1.1.pptx'])
    expect(result.mimeType).toBe(
      'application/vnd.openxmlformats-officedocument.presentationml.presentation'
    )
    expect(new TextDecoder().decode(result.files['中文 1.1.pptx'])).toBe('PK presentation')
  }
})
