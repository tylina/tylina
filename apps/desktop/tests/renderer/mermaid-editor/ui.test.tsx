// @vitest-environment happy-dom

import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { MermaidEditorModal } from '../../../../../packages/editor/src/mermaid-editor/ui'
import { DEFAULT_MERMAID_SOURCE } from '../../../../../packages/editor/src/mermaid-editor/openflowkit/templates'
import type { SourceToolState } from '../../../../../packages/editor/src/editor-tools/use-source-tool-transaction'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mountedRoots: Array<() => void> = []

afterEach(() => {
  act(() => { for (const unmount of mountedRoots.splice(0)) unmount() })
  document.body.replaceChildren()
})

describe('Mermaid editor UI', () => {
  test('opens provider-confirmed Mermaid in OpenFlowKit and writes semantic canvas edits', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    mountedRoots.push(() => root.unmount())

    function Harness() {
      const [source, setSource] = useState(DEFAULT_MERMAID_SOURCE)
      return <MermaidEditorModal
        isOpen
        source={source}
        inspectionState={{
          stage: 'ready',
          inspection: { model: { source }, existing: false }
        }}
        state={readyState(false)}
        previewOnBlankDocument={false}
        onSourceChange={setSource}
        onPreviewOnBlankDocumentChange={vi.fn()}
        onClose={vi.fn()}
        onInsert={vi.fn()}
      />
    }

    await act(async () => {
      root.render(<Harness />)
      await import('../../../../../packages/editor/src/mermaid-editor/openflowkit/canvas')
    })

    expect(container.querySelector('[data-testid="openflowkit-mermaid-canvas"]')).not.toBeNull()
    expect(container.querySelector('.openFlowKitFloatingToolbar')).not.toBeNull()
    expect(container.querySelector('.openFlowKitNavigationControls')).not.toBeNull()
    const addNode = container.querySelector<HTMLButtonElement>('button[aria-label="Add node"]')!
    act(() => addNode.click())
    const nodeLabel = container.querySelector<HTMLInputElement>(
      '.openFlowKitInspector input[aria-label="Label"]'
    )!
    expect(nodeLabel?.value).toBe('Node3')
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
        ?.call(nodeLabel, 'Review')
      nodeLabel.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const sourceTab = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
      .find((button) => button.textContent === 'Mermaid source')!
    act(() => sourceTab.click())
    expect(container.querySelector<HTMLTextAreaElement>('#mermaid-editor-source')?.value)
      .toContain('Node3("Review")')
  })

  test('offers all OpenFlowKit families plus source, true preview, and update action', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    mountedRoots.push(() => root.unmount())
    const onSourceChange = vi.fn()
    const onInsert = vi.fn()
    await act(async () => {
      root.render(<MermaidEditorModal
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
      />)
      await import('../../../../../packages/editor/src/mermaid-editor/openflowkit/canvas')
    })

    expect(container.querySelectorAll('.mermaidEditorTemplatePicker option')).toHaveLength(8)
    expect(container.querySelector('[data-testid="openflowkit-mermaid-canvas"]')).not.toBeNull()
    expect(container.querySelector<HTMLButtonElement>('.mermaidEditorInputTabs button')?.disabled)
      .toBe(false)
    expect(container.querySelector('.mermaidEditorPreviewPages img')).not.toBeNull()
    expect(container.querySelector('.mermaidEditorGeneratedSource')).toBeNull()
    const [, sourceTab] = container.querySelectorAll<HTMLButtonElement>(
      '.editorToolResultTabs [role="tab"]'
    )
    act(() => sourceTab.click())
    expect(container.querySelector('.mermaidEditorPreviewPages')).toBeNull()
    expect(container.querySelector('.mermaidEditorGeneratedSource')?.textContent)
      .toContain('@preview/mmdr:0.2.2')
    const templatePicker = container.querySelector<HTMLSelectElement>(
      '.mermaidEditorTemplatePicker select'
    )!
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set
        ?.call(templatePicker, 'sequence')
      templatePicker.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(onSourceChange).toHaveBeenCalledWith(expect.stringContaining('sequenceDiagram'))
    act(() => container.querySelector<HTMLButtonElement>('.mermaidEditorFooter .isPrimary')!.click())
    expect(onInsert).toHaveBeenCalledOnce()
    expect(container.querySelector('.mermaidEditorFooter .isPrimary')?.textContent).toContain('Update')
  })

  test('keeps unsupported Mermaid in source mode instead of pretending it is editable', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    mountedRoots.push(() => root.unmount())
    const source = 'gantt\n  title Release\n  Ship: done, 2026-01-01, 1d'

    act(() => root.render(<MermaidEditorModal
      isOpen
      source={source}
      inspectionState={{ stage: 'ready', inspection: { model: { source }, existing: true } }}
      state={readyState()}
      previewOnBlankDocument={false}
      onSourceChange={vi.fn()}
      onPreviewOnBlankDocumentChange={vi.fn()}
      onClose={vi.fn()}
      onInsert={vi.fn()}
    />))

    const designTab = container.querySelector<HTMLButtonElement>('.mermaidEditorInputTabs button')!
    expect(designTab.disabled).toBe(true)
    expect(container.querySelector<HTMLTextAreaElement>('#mermaid-editor-source')?.value).toBe(source)
    expect(container.querySelector('[data-testid="openflowkit-mermaid-canvas"]')).toBeNull()
  })

  test('preserves partially recovered source until conversion is explicitly confirmed', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    mountedRoots.push(() => root.unmount())
    const source = 'mindmap\n  Root\n       Indentation jump'
    const onSourceChange = vi.fn()

    act(() => root.render(<MermaidEditorModal
      isOpen
      source={source}
      inspectionState={{ stage: 'ready', inspection: { model: { source }, existing: true } }}
      state={readyState()}
      previewOnBlankDocument={false}
      onSourceChange={onSourceChange}
      onPreviewOnBlankDocumentChange={vi.fn()}
      onClose={vi.fn()}
      onInsert={vi.fn()}
    />))

    expect(container.querySelector('.mermaidEditorImportNotice')?.textContent)
      .toContain('Confirm conversion')
    expect(onSourceChange).not.toHaveBeenCalled()
    const convert = [...container.querySelectorAll<HTMLButtonElement>('button')]
      .find((button) => button.textContent === 'Convert to visual model')!
    await act(async () => {
      convert.click()
      await import('../../../../../packages/editor/src/mermaid-editor/openflowkit/canvas')
    })
    expect(onSourceChange).toHaveBeenCalledOnce()
    expect(onSourceChange).not.toHaveBeenCalledWith(source)
    expect(container.querySelector('[data-testid="openflowkit-mermaid-canvas"]')).not.toBeNull()
  })
})

function readyState(withPreview = true): SourceToolState {
  return {
    stage: 'ready',
    issue: null,
    draft: {
      filePath: '/workspace/main.typ',
      startOffset: 0,
      endOffset: 0,
      before: '',
      selectionOffset: 0,
      replacement: '#{\n  import "@preview/mmdr:0.2.2": mermaid\n}'
    },
    pages: withPreview ? [{
      pageIndex: 0,
      pageSize: { width: 100, height: 100 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" />'
    }] : []
  }
}
