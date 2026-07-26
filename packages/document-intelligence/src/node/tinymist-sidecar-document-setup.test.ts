import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'

import { createWorkspaceState, type DocumentSetupModel } from '../index'
import { createTinymistSidecarClient } from './tinymist-sidecar-provider'

const repoRootPath = fileURLToPath(new URL('../../../../', import.meta.url))
const mainFilePath = '/workspace/main.typ'

test('prepares document setup at the real semantic prefix boundary with UTF-16 offsets', async () => {
  const source = '// 😀 configuration\n#import "lib.typ": helper\n\n= Heading\n#helper'
  const workspace = createWorkspaceState({
    rootPath: '/workspace',
    mainFilePath,
    files: {
      [mainFilePath]: source,
      '/workspace/lib.typ': '#let helper = [Ready]'
    }
  })
  const client = createTinymistSidecarClient({
    command: 'cargo',
    args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
    cwd: repoRootPath
  })

  try {
    const model: DocumentSetupModel = {
      includePage: true,
      includeText: true,
      includeParagraph: true,
      paper: 'a5',
      landscape: true,
      marginHorizontalMm: 18,
      marginVerticalMm: 16,
      columns: 1,
      pageNumbering: true,
      fontFamily: 'Libertinus Serif',
      fontSizePt: 10.5,
      justify: true,
      leadingEm: 0.7,
      paragraphSpacingEm: 1.1,
      firstLineIndentEm: 1
    }
    const plan = await client.prepareDocumentSetup({ workspace, filePath: mainFilePath, model })
    expect(plan.replaceStartOffset).toBe(plan.replaceEndOffset)
    expect(plan.replaceStartOffset).toBeGreaterThan(source.indexOf('#import'))
    expect(plan.replaceStartOffset).toBeLessThanOrEqual(source.indexOf('= Heading'))
    expect(plan.replacement).toContain('paper: "a5"')
    expect(plan.replacement).toContain('flipped: true')
    expect(plan.replacement).toContain('#set text(')
    expect(plan.replacement).toContain('#set par(')

    const start = plan.replaceStartOffset ?? 0
    const end = plan.replaceEndOffset ?? start
    const editedWorkspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: {
        [mainFilePath]: source.slice(0, start) + plan.replacement + source.slice(end),
        '/workspace/lib.typ': '#let helper = [Ready]'
      }
    })
    await expect(client.compileToSvgPages({ workspace: editedWorkspace })).resolves.toHaveLength(1)
  } finally {
    client.dispose()
  }
}, 60_000)

test('prepares an arbitrary preamble insertion at the real semantic prefix boundary', async () => {
  const source = '// 😀 configuration\n#import "lib.typ": helper\n\n= Heading\n#helper'
  const workspace = createWorkspaceState({
    rootPath: '/workspace',
    mainFilePath,
    files: {
      [mainFilePath]: source,
      '/workspace/lib.typ': '#let helper = [Ready]'
    }
  })
  const client = createTinymistSidecarClient({
    command: 'cargo',
    args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
    cwd: repoRootPath
  })

  try {
    const preamble = '#set text(font: "Libertinus Serif")'
    const plan = await client.preparePreambleInsertion({
      workspace,
      filePath: mainFilePath,
      preamble
    })
    expect(plan.replaceStartOffset).toBe(plan.replaceEndOffset)
    expect(plan.replaceStartOffset).toBeGreaterThan(source.indexOf('#import'))
    expect(plan.replaceStartOffset).toBeLessThanOrEqual(source.indexOf('= Heading'))
    expect(plan.replacement).toContain(preamble)

    const start = plan.replaceStartOffset ?? 0
    const end = plan.replaceEndOffset ?? start
    const editedWorkspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: {
        [mainFilePath]: source.slice(0, start) + plan.replacement + source.slice(end),
        '/workspace/lib.typ': '#let helper = [Ready]'
      }
    })
    await expect(client.compileToSvgPages({ workspace: editedWorkspace })).resolves.toHaveLength(1)
  } finally {
    client.dispose()
  }
}, 60_000)
