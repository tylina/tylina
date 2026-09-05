// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, test, vi } from 'vitest'
import { createWorkspaceState } from '@tylina/document-intelligence'
import type { ExportApi } from '@tylina/editor-host/export'
import type { SourceEditorLanguageServiceSession } from '../../../../../packages/editor/src/source-editor/language-service/session'
import { useExportController } from '../../../../../packages/editor/src/export/use-export-controller'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

test('quick export snapshots synchronous source even before React renders the edit', async () => {
  const create = (text: string) => createWorkspaceState({ rootPath: '/workspace', mainFilePath: '/workspace/main.typ',
    files: { '/workspace/main.typ': text } })
  let current = create('Old render')
  let quickPdf!: () => void
  const exportDocument = vi.fn(async () => ({ data: btoa('%PDF-current') }))
  const api: ExportApi = { resolveWorkspace: async ({ workspace }) => workspace,
    writeResult: vi.fn(async () => ({ paths: ['main.pdf'] })), chooseDestination: async () => null,
    onQuickPdf: (handler) => { quickPdf = handler; return () => {} }, onShowTool: () => () => {} }
  const options = { api, session: { exportDocument } as unknown as SourceEditorLanguageServiceSession,
    getWorkspace: () => current, canExport: true }
  function Harness() { useExportController(options); return null }
  const root = createRoot(document.createElement('div'))
  try {
    await act(async () => root.render(<Harness />))
    current = create('The synchronous edit')
    await act(async () => quickPdf())
    expect(exportDocument).toHaveBeenCalledWith(expect.objectContaining({
      workspace: expect.objectContaining({ files: expect.objectContaining({
        '/workspace/main.typ': expect.objectContaining({ contents: 'The synchronous edit' })
      }) })
    }))
  } finally { act(() => root.unmount()) }
})
