// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { MermaidEditorModal } from '../../../src/renderer/src/mermaid-editor/ui'
import type { SourceToolState } from '../../../src/renderer/src/editor-tools/use-source-tool-transaction'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mountedRoots: Array<() => void> = []

afterEach(() => {
  act(() => { for (const unmount of mountedRoots.splice(0)) unmount() })
  document.body.replaceChildren()
})

describe('Mermaid editor UI', () => {
  test('exposes templates, source, generated source, true preview, and update action', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    mountedRoots.push(() => root.unmount())
    const onSourceChange = vi.fn()
    const onInsert = vi.fn()
    act(() => root.render(<MermaidEditorModal
      isOpen
      source={'flowchart TD\n  A --> B'}
      inspectionState={{
        stage: 'ready',
        inspection: { model: { source: 'flowchart TD\n  A --> B' }, existing: true }
      }}
      state={readyState()}
      previewOnBlankDocument={false}
      onSourceChange={onSourceChange}
      onPreviewOnBlankDocumentChange={vi.fn()}
      onClose={vi.fn()}
      onInsert={onInsert}
    />))

    expect(container.querySelectorAll('.mermaidEditorTemplates button')).toHaveLength(4)
    expect(container.querySelector('.mermaidEditorPreviewPages img')).not.toBeNull()
    expect(container.querySelector('.mermaidEditorGeneratedSource')).toBeNull()
    const [, sourceTab] = container.querySelectorAll<HTMLButtonElement>(
      '.editorToolResultTabs [role="tab"]'
    )
    act(() => sourceTab.click())
    expect(container.querySelector('.mermaidEditorPreviewPages')).toBeNull()
    expect(container.querySelector('.mermaidEditorGeneratedSource')?.textContent)
      .toContain('@preview/merman:0.1.0')
    act(() => container.querySelectorAll<HTMLButtonElement>('.mermaidEditorTemplates button')[1].click())
    expect(onSourceChange).toHaveBeenCalledWith(expect.stringContaining('sequenceDiagram'))
    act(() => container.querySelector<HTMLButtonElement>('.mermaidEditorFooter .isPrimary')!.click())
    expect(onInsert).toHaveBeenCalledOnce()
    expect(container.querySelector('.mermaidEditorFooter .isPrimary')?.textContent).toContain('Update')
  })
})

function readyState(): SourceToolState {
  return {
    stage: 'ready',
    issue: null,
    draft: {
      filePath: '/workspace/main.typ',
      startOffset: 0,
      endOffset: 0,
      before: '',
      replacement: '#{\n  import "@preview/merman:0.1.0": mermaid\n}'
    },
    pages: [{
      pageIndex: 0,
      pageSize: { width: 100, height: 100 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" />'
    }]
  }
}
