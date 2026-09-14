import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'

import { createWorkspaceState } from '../index'
import { createTinymistSidecarClient } from './tinymist-sidecar-provider'

const repoRootPath = fileURLToPath(new URL('../../../../', import.meta.url))

test('returns compiled bibliography entries and provider-generated citation source', async () => {
  const mainFilePath = '/workspace/main.typ'
  const bibliographyPath = '/workspace/refs.bib'
  const bibliography = `
@article{knuth1984,
  title = {Literate Programming},
  author = {Donald E. Knuth},
  year = {1984}
}
@book{DBLP:books/lib/Knuth86a,
  title = {The TeXbook},
  author = {Donald E. Knuth},
  year = {1986}
}`
  const workspace = createWorkspaceState({
    rootPath: '/workspace',
    mainFilePath,
    files: {
      [mainFilePath]: '#bibliography("refs.bib")',
      [bibliographyPath]: bibliography
    }
  })
  const client = createTinymistSidecarClient({
    command: 'cargo',
    args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
    cwd: repoRootPath
  })

  try {
    await expect(client.inspectBibliographyFile({
      workspace,
      source: bibliography
    })).resolves.toMatchObject({
      entries: [
        {
          key: 'knuth1984',
          kind: 'article',
          citationSource: '@knuth1984',
          fields: { title: 'Literate Programming', year: '1984' }
        },
        {
          key: 'DBLP:books/lib/Knuth86a',
          kind: 'book',
          citationSource: '#cite(label("DBLP:books/lib/Knuth86a"))'
        }
      ]
    })
    await expect(client.inspectBibliographyFile({
      workspace: { ...workspace, files: {
        ...workspace.files,
        [mainFilePath]: { ...workspace.files[mainFilePath]!, contents: '#let incomplete =' }
      } },
      source: '@misc{same, title={A}}\n@misc{same, title={B}}'
    })).rejects.toThrow(/duplicate key/i)

    await expect(client.bibliographyEntries({ workspace })).resolves.toEqual([
      {
        key: 'knuth1984',
        title: 'Literate Programming',
        citationSource: '@knuth1984'
      },
      {
        key: 'DBLP:books/lib/Knuth86a',
        title: 'The TeXbook',
        citationSource: '#cite(label("DBLP:books/lib/Knuth86a"))'
      }
    ])

    const insertionSource = '中文\n#bibliography("refs.bib")'
    const insertionWorkspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: {
        [mainFilePath]: insertionSource,
        [bibliographyPath]: bibliography
      }
    })
    for (const [citationSource, expectedReplacement] of [
      ['@knuth1984', '@knuth1984 '],
      [
        '#cite(label("DBLP:books/lib/Knuth86a"))',
        '#cite(label("DBLP:books/lib/Knuth86a"))'
      ]
    ] as const) {
      const plan = await client.prepareSourceEdit({
        workspace: insertionWorkspace,
        filePath: mainFilePath,
        startOffset: 1,
        endOffset: 1,
        replacement: citationSource
      })
      expect(plan.replacement).toBe(expectedReplacement)
      const compiledWorkspace = createWorkspaceState({
        rootPath: '/workspace',
        mainFilePath,
        files: {
          [mainFilePath]:
            insertionSource.slice(0, 1) + plan.replacement + insertionSource.slice(1),
          [bibliographyPath]: bibliography
        }
      })
      await expect(client.compileToSvgPages({ workspace: compiledWorkspace }))
        .resolves.toHaveLength(1)
    }
  } finally {
    client.dispose()
  }
}, 60_000)
