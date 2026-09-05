// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { HelpDocumentsApi } from '@tylina/editor-host/help-documents'
import type { PersistedWorkspaceOpenResult } from '@tylina/editor-host/workspace-persistence'
import { useHelpDocumentOpen } from '../../../../../packages/editor/src/workspace/use-help-document-open'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

let root: ReturnType<typeof createRoot> | null = null

afterEach(() => {
  act(() => root?.unmount())
  root = null
  document.body.replaceChildren()
})

describe('help document workspace open subscription', () => {
  test('queues an early menu result until workspace session restore finishes', () => {
    let emitOpen: ((result: PersistedWorkspaceOpenResult) => void) | null = null
    const unsubscribe = vi.fn()
    const api: HelpDocumentsApi = {
      onOpen(handler) {
        emitOpen = handler
        return unsubscribe
      }
    }
    const onOpen = vi.fn()
    const result = createOpenResult()
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    act(() => root?.render(<Harness api={api} ready={false} onOpen={onOpen} />))
    act(() => emitOpen?.(result))
    expect(onOpen).not.toHaveBeenCalled()

    act(() => root?.render(<Harness api={api} ready onOpen={onOpen} />))
    expect(onOpen).toHaveBeenCalledOnce()
    expect(onOpen).toHaveBeenCalledWith(result)

    act(() => root?.unmount())
    root = null
    expect(unsubscribe).toHaveBeenCalledOnce()
  })
})

function Harness({
  api,
  ready,
  onOpen
}: {
  api: HelpDocumentsApi
  ready: boolean
  onOpen(result: PersistedWorkspaceOpenResult): void
}) {
  useHelpDocumentOpen(api, ready, onOpen)
  return null
}

function createOpenResult(): PersistedWorkspaceOpenResult {
  const rootPath = '/help/zh-CN'
  const mainFilePath = `${rootPath}/02-typst-reference.typ`
  return {
    workspace: {
      rootPath,
      mainFilePath,
      activeSourceFilePath: mainFilePath,
      files: {
        [mainFilePath]: { path: mainFilePath, contents: '= Typst 语法参考\n' }
      },
      resources: {}
    },
    recentEntry: {
      kind: 'workspace',
      rootPath,
      mainFilePath,
      label: 'Tylina 帮助',
      updatedAt: 1
    }
  }
}
