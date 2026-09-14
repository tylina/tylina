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
