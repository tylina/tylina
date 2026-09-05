// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  renderWorkspaceAgentMarkdown,
  WorkspaceAgentMarkdown
} from '../../../../../packages/editor/src/workspace-agent/markdown'
import type {
  WorkspaceAgentLinkNavigation
} from '../../../../../packages/editor/src/workspace-agent/link-navigation'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

let mountedRoots: Array<() => void> = []

afterEach(() => {
  act(() => {
    for (const unmount of mountedRoots.splice(0)) unmount()
  })
  vi.restoreAllMocks()
})

describe('WorkspaceAgentMarkdown links', () => {
  test('renders complete Markdown constructs while a response is streaming', () => {
    const container = renderMarkdown(
      '## Progress\n\n- **Parsed** the document\n- Compiling',
      undefined,
      true
    )

    expect(container.querySelector(
      '.workspaceAgentMarkdown'
    )?.getAttribute('data-streaming')).toBe('true')
    expect(container.querySelector('h2')?.textContent).toBe('Progress')
    expect(container.querySelectorAll('li')).toHaveLength(2)
    expect(container.querySelector('strong')?.textContent).toBe('Parsed')
  })

  test('throttles growing streaming Markdown and catches up on completion', () => {
    vi.useFakeTimers()
    try {
      const { container, render } = mountMarkdown()

      render('**first**', true)
      expect(container.querySelector('strong')?.textContent).toBe('first')

      render('**second**', true)
      expect(container.querySelector('strong')?.textContent).toBe('first')

      act(() => vi.advanceTimersByTime(60))
      expect(container.querySelector('strong')?.textContent).toBe('second')

      render('**final**', false)
      expect(container.querySelector('strong')?.textContent).toBe('final')
    } finally {
      vi.useRealTimers()
    }
  })

  test('pauses streaming Markdown updates while rendering is inactive', () => {
    vi.useFakeTimers()
    try {
      const { container, render } = mountMarkdown()

      render('**visible**', true)
      render('**hidden update**', true, false)
      act(() => vi.advanceTimersByTime(1_000))
      expect(container.querySelector('strong')?.textContent).toBe('visible')

      render('**visible update**', true)
      act(() => vi.runOnlyPendingTimers())
      expect(container.querySelector('strong')?.textContent)
        .toBe('visible update')
    } finally {
      vi.useRealTimers()
    }
  })

  test('does not rewrite settled response DOM for unrelated navigation updates', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    mountedRoots.push(() => {
      root.unmount()
      container.remove()
    })
    const render = (navigationVersion: number): void => {
      root.render(
        <WorkspaceAgentMarkdown
          text="Settled **response**"
          linkNavigation={{
            workspaceRootPath: '/workspace',
            runtimeRootPath: null,
            entries: [],
            onLocateWorkspaceEntry: vi.fn(() => navigationVersion),
            onOpenWorkspaceSource: vi.fn()
          }}
        />
      )
    }
    act(() => render(1))
    const paragraph = container.querySelector('p')
    const range = document.createRange()
    range.selectNodeContents(paragraph as Node)
    window.getSelection()?.removeAllRanges()
    window.getSelection()?.addRange(range)

    act(() => render(2))

    expect(container.querySelector('p')).toBe(paragraph)
    expect(window.getSelection()?.toString()).toBe('Settled response')
  })

  test('bounds a long rendered response while preserving its start and tail', () => {
    const container = renderMarkdown(
      '# Beginning\n\n' +
      'a'.repeat(100_000) +
      '\n\nMIDDLE-MARKER\n\n' +
      'b'.repeat(100_000) +
      '\n\n# End'
    )
    const markdown = container.querySelector('.workspaceAgentMarkdown')

    expect(markdown?.getAttribute('data-truncated')).toBe('true')
    expect(markdown?.textContent).toContain('Beginning')
    expect(markdown?.textContent).toContain('End')
    expect(markdown?.textContent).not.toContain('MIDDLE-MARKER')
    expect(markdown?.textContent).toContain(
      'The middle of this long response is hidden'
    )
    expect(markdown?.textContent.length).toBeLessThan(20_000)
  })

  test('removes executable Markdown link protocols', () => {
    const html = renderWorkspaceAgentMarkdown(
      '[unsafe](javascript:alert(1)) ![unsafe](data:text/html,hello)'
    )

    expect(html).not.toContain('javascript:')
    expect(html).not.toContain('data:text/html')
  })

  test('preserves native Windows file references for workspace navigation', () => {
    const html = renderWorkspaceAgentMarkdown(
      '[main.typ](C:/Projects/Tylina/main.typ)'
    )

    expect(html).toContain('href="C:/Projects/Tylina/main.typ"')
  })

  test('shows an address popover before opening an external link', () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)
    const container = renderMarkdown(
      '[Typst documentation](https://typst.app/docs/)'
    )

    click(container.querySelector('a'))

    expect(open).not.toHaveBeenCalled()
    expect(document.querySelector('.workspaceAgentLinkPopover')?.textContent)
      .toContain('https://typst.app/docs/')

    click(findBodyButton('Open link'))
    expect(open).toHaveBeenCalledWith(
      'https://typst.app/docs/',
      '_blank',
      'noopener,noreferrer'
    )
  })

  test('opens external links directly with the platform modifier', () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)
    const container = renderMarkdown(
      '[Typst documentation](https://typst.app/docs/)'
    )

    click(container.querySelector('a'), { metaKey: true })

    expect(open).toHaveBeenCalledTimes(1)
    expect(document.querySelector('.workspaceAgentLinkPopover')).toBeNull()
  })

  test('locates local files normally and opens Source with the modifier', () => {
    const onLocateWorkspaceEntry = vi.fn()
    const onOpenWorkspaceSource = vi.fn()
    const linkNavigation: WorkspaceAgentLinkNavigation = {
      workspaceRootPath: '/drafts/20260729-112812',
      runtimeRootPath:
        '/Users/example/Library/Application Support/Tylina/v1/drafts/20260729-112812',
      entries: [{
        path: '/drafts/20260729-112812/main.typ',
        relativePath: 'main.typ',
        entryKind: 'file',
        canOpenAsSource: true,
        canOpenAsMain: true
      }],
      onLocateWorkspaceEntry,
      onOpenWorkspaceSource
    }
    const container = renderMarkdown(
      '[main.typ](file:///Users/example/Library/Application%20Support/' +
        'Tylina/v1/drafts/20260729-112812/main.typ)',
      linkNavigation
    )

    click(container.querySelector('a'))
    expect(onLocateWorkspaceEntry).not.toHaveBeenCalled()
    expect(onOpenWorkspaceSource).not.toHaveBeenCalled()
    click(findBodyButton('Show in Files'))
    expect(onLocateWorkspaceEntry).toHaveBeenCalledWith(
      '/drafts/20260729-112812/main.typ'
    )

    click(container.querySelector('a'), { ctrlKey: true })
    expect(onOpenWorkspaceSource).toHaveBeenCalledWith(
      '/drafts/20260729-112812/main.typ'
    )
  })

  test('offers Source for a linked local text file', () => {
    const onOpenWorkspaceSource = vi.fn()
    const container = renderMarkdown(
      '[review notes](notes/review.md)',
      {
        workspaceRootPath: '/workspace',
        runtimeRootPath: '/workspace',
        entries: [{
          path: '/workspace/notes/review.md',
          relativePath: 'notes/review.md',
          entryKind: 'file',
          canOpenAsSource: true,
          canOpenAsMain: false
        }],
        onLocateWorkspaceEntry: vi.fn(),
        onOpenWorkspaceSource
      }
    )

    click(container.querySelector('a'))
    click(findBodyButton('Open in Source'))
    expect(onOpenWorkspaceSource).toHaveBeenCalledWith(
      '/workspace/notes/review.md'
    )
  })
})

function renderMarkdown(
  text: string,
  linkNavigation?: WorkspaceAgentLinkNavigation,
  streaming = false
): HTMLElement {
  const container = document.createElement('div')
  document.body.append(container)
  act(() => {
    const root = createRoot(container)
    mountedRoots.push(() => {
      root.unmount()
      container.remove()
    })
    root.render(
      <WorkspaceAgentMarkdown
        text={text}
        streaming={streaming}
        linkNavigation={linkNavigation}
      />
    )
  })
  return container
}

function mountMarkdown(): {
  container: HTMLElement
  render(
    text: string,
    streaming: boolean,
    renderingActive?: boolean
  ): void
} {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  mountedRoots.push(() => {
    root.unmount()
    container.remove()
  })
  return {
    container,
    render(text, streaming, renderingActive = true): void {
      act(() => {
        root.render(
          <WorkspaceAgentMarkdown
            text={text}
            streaming={streaming}
            renderingActive={renderingActive}
          />
        )
      })
    }
  }
}

function click(
  element: Element | null,
  init: MouseEventInit = {}
): void {
  expect(element).toBeTruthy()
  act(() => {
    element?.dispatchEvent(new MouseEvent('click', {
      bubbles: true,
      ...init
    }))
  })
}

function findBodyButton(label: string): HTMLButtonElement | null {
  return Array.from(document.body.querySelectorAll<HTMLButtonElement>('button'))
    .find((button) => button.textContent?.includes(label)) ?? null
}
