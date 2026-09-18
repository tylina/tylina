import { describe, expect, test } from 'vitest'

import {
  isTylinaMcpSingleFileExportFormat,
  normalizeTylinaMcpRendererRequest,
  tylinaMcpExportExtension
} from '../src/tylina-mcp-control'

describe('Tylina document export control', () => {
  test.each(['pptx-visual', 'pptx-editable'] as const)(
    'accepts %s as a single PPTX file export',
    (format) => {
      expect(normalizeTylinaMcpRendererRequest({
        kind: 'export-document',
        requestId: 'presentation',
        workspaceIdentityPath: '/workspace',
        mainFileRelativePath: 'slides.typ',
        destinationPath: '/workspace/slides.pptx',
        destinationRelativePath: 'slides.pptx',
        overwrite: false,
        ppi: 144,
        format
      })).toMatchObject({ kind: 'export-document', format })
      expect(isTylinaMcpSingleFileExportFormat(format)).toBe(true)
      expect(tylinaMcpExportExtension(format)).toBe('pptx')
    }
  )
})

test('preserves a valid canonical source revision on internal file commands', () => {
  expect(normalizeTylinaMcpRendererRequest({
    kind: 'file-command',
    requestId: 'edit',
    workspaceIdentityPath: '/workspace',
    operation: 'edit',
    expectedSourceRevision: 42,
    args: { file: 'main.typ' }
  })).toMatchObject({
    kind: 'file-command',
    expectedSourceRevision: 42
  })
  expect(normalizeTylinaMcpRendererRequest({
    kind: 'file-command',
    requestId: 'edit',
    workspaceIdentityPath: '/workspace',
    operation: 'edit',
    expectedSourceRevision: -1,
    args: { file: 'main.typ' }
  })).toBeNull()
})
