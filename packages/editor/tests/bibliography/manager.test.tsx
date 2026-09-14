// @vitest-environment happy-dom

import type { CanonicalFileOwner } from '@tylina/agent-tools/canonical-files'
import { createWorkspaceState } from '@tylina/document-intelligence'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, test, vi } from 'vitest'
import { CitationManager } from '../../src/bibliography/manager'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

let root: ReturnType<typeof createRoot> | null = null
afterEach(() => {
  act(() => root?.unmount())
  document.body.replaceChildren()
  root = null
})

test('looks up, imports, inserts, and navigates exact Typst diagnostics', async () => {
  const workspace = createWorkspaceState({
    rootPath: '/workspace',
    mainFilePath: '/workspace/main.typ',
    filePaths: ['/workspace/main.typ', '/workspace/references.bib'],
    files: {
      '/workspace/main.typ': '#bibliography("references.bib")',
      '/workspace/references.bib': ''
    }
  })
  const record: PersistedWorkspaceRecord = {
    rootPath: workspace.rootPath,
    mainFilePath: workspace.mainFilePath,
    activeSourceFilePath: workspace.mainFilePath,
    filePaths: [...workspace.filePaths!],
    files: structuredClone(workspace.files),
    resources: {}
  }
  const commit = vi.fn((changes: Parameters<CanonicalFileOwner['commit']>[0]) => {
    for (const change of changes) {
      if (change.contents !== null) {
        record.files[change.path] = { path: change.path, contents: change.contents }
      }
    }
  })
  const owner: CanonicalFileOwner = {
    identity: () => record,
    snapshot: () => record,
    materialize: vi.fn(async () => undefined),
    canEdit: () => true,
    commit,
    persist: vi.fn(async () => true)
  }
  const entry = {
    key: 'smith2024real',
    title: 'A Real Paper',
    citationSource: '@smith2024real'
  }
  const inspectBibliographyFile = vi.fn()
    .mockResolvedValueOnce({ entries: [] })
    .mockResolvedValueOnce({ entries: [{
      ...entry,
      kind: 'article',
      fields: { doi: '10.1000/real', title: entry.title }
    }] })
  const validateWorkspace = vi.fn(async () => ({
    valid: false,
    diagnostics: [{
      severity: 'error' as const,
      message: 'citation key is not present in the bibliography',
      range: {
        filePath: '/workspace/main.typ',
        start: { offset: 4, line: 0, column: 4 },
        end: { offset: 12, line: 0, column: 12 }
      }
    }]
  }))
  const onInsert = vi.fn(async () => undefined)
  const onNavigate = vi.fn()
  const container = document.createElement('div')
  const returnFocus = document.createElement('button')
  document.body.append(container, returnFocus)
  root = createRoot(container)

  await act(async () => root?.render(<CitationManager
    metadataApi={{ lookup: vi.fn(async () => ({
      provider: 'Crossref' as const,
      entryType: 'article' as const,
      title: entry.title,
      authors: [{ family: 'Smith', given: 'Ada' }],
      year: 2024,
      doi: '10.1000/real'
    })) }}
    intelligence={{
      inspectBibliographyFile,
      bibliographyEntries: vi.fn(async () => [entry]),
      validateWorkspace
    }}
    owner={owner}
    workspace={workspace}
    compiledEntries={[]}
    returnFocus={returnFocus}
    onInsert={onInsert}
    onNavigate={onNavigate}
    onCopy={vi.fn()}
    onClose={vi.fn()}
  />))

  const identifier = document.querySelector<HTMLInputElement>('.citationLookupField input')!
  await act(async () => {
    setInput(identifier, '10.1000/real')
    identifier.form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await Promise.resolve()
  })
  await vi.waitFor(() => expect(document.body.textContent).toContain('A Real Paper'))
  const key = document.querySelector<HTMLInputElement>('.citationImportFields input')!
  expect(key.value).toBe('smith2024real')

  await act(async () => {
    button('Add to bibliography').click()
    await Promise.resolve()
  })
  await vi.waitFor(() => expect(document.body.textContent).toContain('Added @smith2024real'))
  expect(commit).toHaveBeenCalledOnce()
  await act(async () => button('Insert citation at caret').click())
  expect(onInsert).toHaveBeenCalledWith(entry)

  await act(async () => {
    button('Check document').click()
    await Promise.resolve()
  })
  await vi.waitFor(() => expect(document.body.textContent)
    .toContain('citation key is not present in the bibliography'))
  const diagnostic = document.querySelector<HTMLButtonElement>('.citationDiagnostics li > button')!
  act(() => diagnostic.click())
  expect(onNavigate).toHaveBeenCalledWith('/workspace/main.typ', 4, 12)
  expect(validateWorkspace).toHaveBeenCalledWith({ workspace })
})

test('invalidates looked-up metadata when the identifier changes', async () => {
  const workspace = createWorkspaceState({
    rootPath: '/workspace',
    mainFilePath: '/workspace/main.typ',
    files: { '/workspace/main.typ': '= Paper' }
  })
  const container = document.createElement('div')
  const returnFocus = document.createElement('button')
  document.body.append(container, returnFocus)
  root = createRoot(container)

  await act(async () => root?.render(<CitationManager
    metadataApi={{ lookup: vi.fn(async () => ({
      provider: 'Crossref' as const,
      entryType: 'article' as const,
      title: 'First Paper',
      authors: [],
      doi: '10.1000/first'
    })) }}
    workspace={workspace}
    compiledEntries={[]}
    returnFocus={returnFocus}
    onInsert={vi.fn()}
    onNavigate={vi.fn()}
    onCopy={vi.fn()}
    onClose={vi.fn()}
  />))

  const identifier = document.querySelector<HTMLInputElement>('.citationLookupField input')!
  await act(async () => {
    setInput(identifier, '10.1000/first')
    identifier.form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await Promise.resolve()
  })
  await vi.waitFor(() => expect(document.body.textContent).toContain('First Paper'))

  act(() => setInput(identifier, '10.1000/second'))

  expect(document.body.textContent).not.toContain('First Paper')
  expect(document.querySelector('.citationImportFields')).toBeNull()
})

test('can close while an online lookup is still pending', async () => {
  const workspace = createWorkspaceState({
    rootPath: '/workspace',
    mainFilePath: '/workspace/main.typ',
    files: { '/workspace/main.typ': '= Paper' }
  })
  const container = document.createElement('div')
  const returnFocus = document.createElement('button')
  const onClose = vi.fn()
  document.body.append(container, returnFocus)
  root = createRoot(container)

  await act(async () => root?.render(<CitationManager
    metadataApi={{ lookup: vi.fn(() => new Promise<never>(() => undefined)) }}
    workspace={workspace}
    compiledEntries={[]}
    returnFocus={returnFocus}
    onInsert={vi.fn()}
    onNavigate={vi.fn()}
    onCopy={vi.fn()}
    onClose={onClose}
  />))

  const identifier = document.querySelector<HTMLInputElement>('.citationLookupField input')!
  act(() => {
    setInput(identifier, '10.1000/pending')
    identifier.form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  })
  const close = document.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!
  expect(close.disabled).toBe(false)
  act(() => close.click())
  expect(onClose).toHaveBeenCalledOnce()
})

test('discards validation results when the citation manager changes workspace', async () => {
  const first = createWorkspaceState({
    rootPath: '/first',
    mainFilePath: '/first/main.typ',
    files: { '/first/main.typ': '@missing' }
  })
  const second = createWorkspaceState({
    rootPath: '/second',
    mainFilePath: '/second/main.typ',
    files: { '/second/main.typ': '= Clean' }
  })
  let finishValidation!: (value: {
    valid: false
    diagnostics: Array<{
      severity: 'error'
      message: string
    }>
  }) => void
  const validateWorkspace = vi.fn(() => new Promise<{
    valid: false
    diagnostics: Array<{
      severity: 'error'
      message: string
    }>
  }>((resolve) => { finishValidation = resolve }))
  const intelligence = {
    inspectBibliographyFile: vi.fn(async () => ({ entries: [] })),
    bibliographyEntries: vi.fn(async () => []),
    validateWorkspace
  }
  const props = {
    intelligence,
    compiledEntries: [],
    returnFocus: document.createElement('button'),
    onInsert: vi.fn(async () => undefined),
    onNavigate: vi.fn(),
    onCopy: vi.fn(),
    onClose: vi.fn()
  }
  const container = document.createElement('div')
  document.body.append(container, props.returnFocus)
  root = createRoot(container)

  await act(async () => root?.render(<CitationManager {...props} workspace={first} />))
  act(() => button('Check document').click())
  expect(validateWorkspace).toHaveBeenCalledWith({ workspace: first })

  await act(async () => root?.render(<CitationManager {...props} workspace={second} />))
  await act(async () => {
    finishValidation({
      valid: false,
      diagnostics: [{ severity: 'error', message: 'old workspace citation error' }]
    })
    await Promise.resolve()
  })

  expect(document.body.textContent).not.toContain('old workspace citation error')
  expect(button('Check document').disabled).toBe(false)
})

function setInput(input: HTMLInputElement, value: string): void {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

function button(label: string): HTMLButtonElement {
  const match = Array.from(document.querySelectorAll<HTMLButtonElement>('button'))
    .find((candidate) => candidate.textContent?.trim() === label)
  if (!match) throw new Error(`Missing button: ${label}`)
  return match
}
