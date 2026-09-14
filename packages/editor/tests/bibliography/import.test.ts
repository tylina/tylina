import type { CanonicalFileOwner } from '@tylina/agent-tools/canonical-files'
import { sha256 } from '@tylina/agent-tools/crypto'
import {
  createWorkspaceState,
  type BibliographyFileInspection
} from '@tylina/document-intelligence'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import { describe, expect, test, vi } from 'vitest'
import {
  CitationImportFailure,
  collectBibliographyPaths,
  importCitation,
  type BibliographyIntelligence
} from '../../src/bibliography/import'

const metadata = {
  provider: 'Crossref' as const,
  entryType: 'article' as const,
  title: 'A Real Paper',
  authors: [{ family: 'Smith', given: 'Ada' }],
  year: 2024,
  doi: '10.1000/REAL'
}

describe('citation import transaction', () => {
  test('ignores bibliography paths outside the canonical workspace', () => {
    const fixture = createFixture({
      '/workspace/main.typ': '= Paper',
      '/workspace/inside.bib': '@misc{inside}',
      '/outside/secret.bib': '@misc{outside}'
    })

    expect(collectBibliographyPaths(fixture.record)).toEqual(['inside.bib'])
  })

  test('parses all bibliography files, validates the candidate, and commits one hashed edit', async () => {
    const fixture = createFixture({
      '/workspace/main.typ': '#bibliography("references.bib")',
      '/workspace/references.bib': '@comment{existing}\r\n'
    })
    fixture.inspect
      .mockResolvedValueOnce({ entries: [] })
      .mockResolvedValueOnce(inspection('smith2024', '10.1000/REAL'))
    fixture.entries.mockResolvedValueOnce([{
      key: 'smith2024',
      title: 'A Real Paper',
      citationSource: '@smith2024'
    }])

    const result = await importCitation({
      ...fixture,
      metadata,
      key: 'smith2024',
      relativePath: 'references.bib'
    })

    expect(result).toMatchObject({
      kind: 'added',
      active: true,
      saved: true,
      path: 'references.bib',
      entry: { key: 'smith2024', citationSource: '@smith2024' }
    })
    expect(fixture.owner.materialize).toHaveBeenCalledOnce()
    expect(fixture.inspect).toHaveBeenCalledTimes(2)
    expect(fixture.entries).toHaveBeenCalledOnce()
    expect(fixture.owner.commit).toHaveBeenCalledOnce()
    const [change] = vi.mocked(fixture.owner.commit).mock.calls[0]![0]
    expect(change).toMatchObject({
      path: '/workspace/references.bib',
      expectedSha256: await sha256('@comment{existing}\r\n')
    })
    expect(change.contents).toContain('@article{smith2024,\r\n')
    expect(change.contents).not.toMatch(/(?<!\r)\n/u)
    expect(fixture.owner.persist).toHaveBeenCalledOnce()
  })

  test('deduplicates a DOI across the whole library without writing', async () => {
    const fixture = createFixture({
      '/workspace/main.typ': '#bibliography("library/one.bib")',
      '/workspace/library/one.bib': 'first',
      '/workspace/library/two.bib': 'duplicate'
    })
    fixture.inspect.mockImplementation(async ({ source }) => source === 'duplicate'
      ? inspection('existing', 'https://doi.org/10.1000/real')
      : { entries: [] })
    fixture.entries.mockResolvedValueOnce([{
      key: 'existing',
      title: 'A Real Paper',
      citationSource: '@existing'
    }])

    const result = await importCitation({
      ...fixture,
      metadata,
      key: 'different-key',
      relativePath: 'library/one.bib'
    })

    expect(result).toMatchObject({
      kind: 'duplicate',
      duplicateReason: 'doi',
      path: 'library/two.bib',
      active: true,
      entry: { key: 'existing' }
    })
    expect(fixture.inspect).toHaveBeenCalledTimes(2)
    expect(fixture.owner.commit).not.toHaveBeenCalled()
    expect(fixture.owner.persist).not.toHaveBeenCalled()
  })

  test('materializes bibliography files discovered while the library is loading', async () => {
    const fixture = createFixture({
      '/workspace/main.typ': '#bibliography("library/one.bib")',
      '/workspace/library/one.bib': 'first'
    })
    fixture.materialize.mockImplementationOnce(async () => {
      fixture.record.files['/workspace/library/two.bib'] = {
        path: '/workspace/library/two.bib',
        contents: 'discovered duplicate'
      }
      fixture.record.filePaths = [
        ...(fixture.record.filePaths ?? []),
        '/workspace/library/two.bib'
      ]
    })
    fixture.inspect.mockImplementation(async ({ source }) =>
      source === 'discovered duplicate'
        ? inspection('existing', '10.1000/real')
        : { entries: [] })
    fixture.entries.mockResolvedValueOnce([])

    const result = await importCitation({
      ...fixture,
      metadata,
      key: 'different-key',
      relativePath: 'library/one.bib'
    })

    expect(result).toMatchObject({
      kind: 'duplicate',
      duplicateReason: 'doi',
      path: 'library/two.bib'
    })
    expect(fixture.materialize).toHaveBeenCalledTimes(2)
    expect(fixture.inspect).toHaveBeenCalledTimes(2)
    expect(fixture.owner.commit).not.toHaveBeenCalled()
  })

  test('refuses a late bibliography edit after candidate compilation', async () => {
    const fixture = createFixture({
      '/workspace/main.typ': '#bibliography("references.bib")',
      '/workspace/references.bib': ''
    })
    fixture.inspect
      .mockResolvedValueOnce({ entries: [] })
      .mockResolvedValueOnce(inspection('smith2024', '10.1000/REAL'))
    fixture.entries.mockImplementationOnce(async () => {
      fixture.record.files['/workspace/references.bib'] = {
        path: '/workspace/references.bib',
        contents: '@misc{concurrent}'
      }
      return []
    })

    await expect(importCitation({
      ...fixture,
      metadata,
      key: 'smith2024',
      relativePath: 'references.bib'
    })).rejects.toMatchObject({ code: 'workspace-changed' } satisfies Partial<CitationImportFailure>)
    expect(fixture.owner.commit).not.toHaveBeenCalled()
    expect(fixture.owner.persist).not.toHaveBeenCalled()
  })

  test('refuses a main document edit after checking that the bibliography is active', async () => {
    const fixture = createFixture({
      '/workspace/main.typ': '#bibliography("references.bib")',
      '/workspace/references.bib': ''
    })
    fixture.inspect
      .mockResolvedValueOnce({ entries: [] })
      .mockResolvedValueOnce(inspection('smith2024', '10.1000/REAL'))
    fixture.entries.mockImplementationOnce(async () => {
      fixture.record.files['/workspace/main.typ'] = {
        path: '/workspace/main.typ',
        contents: '= Replaced externally'
      }
      return [{
        key: 'smith2024',
        title: 'A Real Paper',
        citationSource: '@smith2024'
      }]
    })

    await expect(importCitation({
      ...fixture,
      metadata,
      key: 'smith2024',
      relativePath: 'references.bib'
    })).rejects.toMatchObject({ code: 'workspace-changed' } satisfies Partial<CitationImportFailure>)
    expect(fixture.owner.commit).not.toHaveBeenCalled()
  })

  test('refuses a bibliography file added while the library is being inspected', async () => {
    const fixture = createFixture({
      '/workspace/main.typ': '#bibliography("references.bib")',
      '/workspace/references.bib': ''
    })
    fixture.inspect
      .mockResolvedValueOnce({ entries: [] })
      .mockResolvedValueOnce(inspection('smith2024', '10.1000/REAL'))
    fixture.entries.mockImplementationOnce(async () => {
      fixture.record.files['/workspace/concurrent.bib'] = {
        path: '/workspace/concurrent.bib',
        contents: '@article{other, doi={10.1000/REAL}}'
      }
      fixture.record.filePaths = [
        ...(fixture.record.filePaths ?? []),
        '/workspace/concurrent.bib'
      ]
      return []
    })

    await expect(importCitation({
      ...fixture,
      metadata,
      key: 'smith2024',
      relativePath: 'references.bib'
    })).rejects.toMatchObject({ code: 'workspace-changed' } satisfies Partial<CitationImportFailure>)
    expect(fixture.owner.commit).not.toHaveBeenCalled()
  })

  test('withholds insertion and supplies a relative bibliography declaration until compilation sees the file', async () => {
    const fixture = createFixture({
      '/workspace/main.typ': '= Paper'
    })
    fixture.inspect
      .mockResolvedValueOnce({ entries: [] })
      .mockResolvedValueOnce(inspection('smith2024', '10.1000/REAL'))
    fixture.entries.mockResolvedValueOnce([])

    const result = await importCitation({
      ...fixture,
      metadata,
      key: 'smith2024',
      relativePath: 'references.bib'
    })

    expect(result).toMatchObject({
      kind: 'added',
      active: false,
      declaration: '#bibliography("references.bib")'
    })
  })

  test('does not claim a bibliography is inactive when the document fails to compile', async () => {
    const fixture = createFixture({
      '/workspace/main.typ': '#let broken =',
      '/workspace/references.bib': ''
    })
    fixture.inspect
      .mockResolvedValueOnce({ entries: [] })
      .mockResolvedValueOnce(inspection('smith2024', '10.1000/REAL'))
    fixture.entries.mockRejectedValueOnce(new Error('Typst compilation failed'))

    const result = await importCitation({
      ...fixture,
      metadata,
      key: 'smith2024',
      relativePath: 'references.bib'
    })

    expect(result).toMatchObject({
      kind: 'added',
      active: false,
      activationUnavailable: true
    })
    expect(result.declaration).toBeUndefined()
  })
})

function createFixture(textFiles: Record<string, string>) {
  const workspace = createWorkspaceState({
    rootPath: '/workspace',
    mainFilePath: '/workspace/main.typ',
    files: textFiles,
    filePaths: Object.keys(textFiles)
  })
  const record: PersistedWorkspaceRecord = {
    rootPath: workspace.rootPath,
    mainFilePath: workspace.mainFilePath,
    activeSourceFilePath: workspace.mainFilePath,
    filePaths: [...(workspace.filePaths ?? [])],
    files: structuredClone(workspace.files),
    resources: {}
  }
  const identity = {}
  const materialize = vi.fn(async () => undefined)
  const persist = vi.fn(async () => true)
  const commit = vi.fn((changes: Parameters<CanonicalFileOwner['commit']>[0]) => {
    for (const change of changes) {
      if (change.contents === null) delete record.files[change.path]
      else record.files[change.path] = { path: change.path, contents: change.contents }
      record.filePaths = [...new Set([...(record.filePaths ?? []), change.path])]
    }
  })
  const owner: CanonicalFileOwner = {
    identity: () => identity,
    snapshot: () => record,
    materialize,
    canEdit: () => true,
    commit,
    persist
  }
  const inspect = vi.fn<BibliographyIntelligence['inspectBibliographyFile']>()
  const entries = vi.fn<BibliographyIntelligence['bibliographyEntries']>()
  return {
    workspace,
    record,
    owner,
    intelligence: {
      inspectBibliographyFile: inspect,
      bibliographyEntries: entries
    },
    inspect,
    entries,
    materialize
  }
}

function inspection(key: string, doi: string): BibliographyFileInspection {
  return {
    entries: [{
      key,
      kind: 'article',
      citationSource: `@${key}`,
      fields: { title: 'A Real Paper', doi }
    }]
  }
}
