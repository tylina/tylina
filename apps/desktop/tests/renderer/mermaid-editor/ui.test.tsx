// @vitest-environment happy-dom

import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { MermaidEditorModal } from '../../../src/renderer/src/mermaid-editor/ui'
import {
  createDefaultMermaidFlowchart,
  serializeMermaidFlowchart
} from '../../../src/renderer/src/mermaid-editor/flowchart-model'
import type { SourceToolState } from '../../../src/renderer/src/editor-tools/use-source-tool-transaction'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mountedRoots: Array<() => void> = []

afterEach(() => {
  act(() => { for (const unmount of mountedRoots.splice(0)) unmount() })
  document.body.replaceChildren()
})

describe('Mermaid editor UI', () => {
  test('edits a new flowchart through structured nodes and connections', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    mountedRoots.push(() => root.unmount())

    function Harness() {
      const [source, setSource] = useState(
        serializeMermaidFlowchart(createDefaultMermaidFlowchart())
      )
      return <MermaidEditorModal
        isOpen
        source={source}
        inspectionState={{
          stage: 'ready',
          inspection: { model: { source }, existing: false }
        }}
        state={readyState()}
        previewOnBlankDocument={false}
        onSourceChange={setSource}
        onPreviewOnBlankDocumentChange={vi.fn()}
        onClose={vi.fn()}
        onInsert={vi.fn()}
      />
    }

    act(() => root.render(<Harness />))

    expect(container.querySelector('.mermaidFlowchartBuilder')).not.toBeNull()
    const addNode = [...container.querySelectorAll<HTMLButtonElement>('button')]
      .find((button) => button.textContent?.includes('Add node'))!
    act(() => addNode.click())
    expect(container.querySelector<HTMLInputElement>('[aria-label="Node 3 label"]')?.value)
      .toBe('Node 3')

    const nodeLabel = container.querySelector<HTMLInputElement>('[aria-label="Node 3 label"]')!
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
        ?.call(nodeLabel, 'Review')
      nodeLabel.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const sourceTab = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
      .find((button) => button.textContent === 'Mermaid source')!
    act(() => sourceTab.click())
    expect(container.querySelector<HTMLTextAreaElement>('#mermaid-editor-source')?.value)
      .toContain('N3["Review"]')
  })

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
    expect(container.querySelector('.mermaidFlowchartBuilder')).toBeNull()
    expect(container.querySelector<HTMLButtonElement>('.mermaidEditorInputTabs button')?.disabled)
      .toBe(true)
    expect(container.querySelector('#mermaid-editor-source')).not.toBeNull()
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
      selectionOffset: 0,
      replacement: '#{\n  import "@preview/merman:0.1.0": mermaid\n}'
    },
    pages: [{
      pageIndex: 0,
      pageSize: { width: 100, height: 100 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" />'
    }]
  }
}
