import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, test, vi } from 'vitest'

import type {
  DocumentIntelligenceService
} from '../../../src/main/document-intelligence/service'
import {
  createTylinaMcpToolService
} from '../../../src/main/workspace-agent/tylina-mcp-tools'

describe('Tylina MCP tools', () => {
  test('reads the current filesystem revision through the provider boundary', async () => {
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-mcp-tools-'))
    const mainFilePath = join(rootPath, 'paper.typ')
    const chapterPath = join(rootPath, 'chapters', 'intro.typ')
    const imagePath = join(rootPath, 'figure.svg')
    await mkdir(join(rootPath, 'chapters'))
    await writeFile(mainFilePath, '= First\n', 'utf8')
    await writeFile(chapterPath, 'Intro', 'utf8')
    await writeFile(imagePath, '<svg/>', 'utf8')

    const validateWorkspace = vi.fn(async () => ({ valid: true }))
    const compileToSvgPages = vi.fn(async () => [{
      pageIndex: 0,
      pageSize: { width: 595, height: 842 },
      svg: '<svg/>'
    }])
    const dispose = vi.fn()
    const intelligence = {
      validateWorkspace,
      compileToSvgPages,
      dispose
    } as unknown as DocumentIntelligenceService
    const service = createTylinaMcpToolService({
      rootPath,
      mainFilePath,
      intelligence
    })

    await expect(service.workspaceInfo()).resolves.toMatchObject({
      mainFile: 'paper.typ',
      sourceFileCount: 2,
      resourceFileCount: 1
    })
    await expect(service.validateDocument()).resolves.toMatchObject({
      valid: true,
      mainFile: 'paper.typ'
    })
    expect(validateWorkspace).toHaveBeenCalledWith({
      workspace: expect.objectContaining({
        rootPath,
        mainFilePath,
        rootAccess: 'filesystem',
        filePaths: expect.arrayContaining([
          mainFilePath,
          chapterPath,
          imagePath
        ]),
        files: {
          [mainFilePath]: {
            path: mainFilePath,
            contents: '= First\n'
          }
        }
      })
    })

    await writeFile(mainFilePath, '= Second\n', 'utf8')
    await expect(service.renderSummary()).resolves.toEqual({
      valid: true,
      mainFile: 'paper.typ',
      pageCount: 1,
      pages: [{
        page: 1,
        width: 595,
        height: 842
      }]
    })
    expect(compileToSvgPages).toHaveBeenCalledWith({
      workspace: expect.objectContaining({
        files: {
          [mainFilePath]: {
            path: mainFilePath,
            contents: '= Second\n'
          }
        }
      })
    })

    service.dispose()
    expect(dispose).toHaveBeenCalledOnce()
  })

  test('reports a missing main file without guessing one', async () => {
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-mcp-no-main-'))
    await writeFile(join(rootPath, 'other.typ'), '= Other\n', 'utf8')
    const intelligence = {
      validateWorkspace: vi.fn(),
      compileToSvgPages: vi.fn()
    } as unknown as DocumentIntelligenceService
    const service = createTylinaMcpToolService({
      rootPath,
      mainFilePath: null,
      intelligence
    })

    await expect(service.workspaceInfo()).resolves.toMatchObject({
      mainFile: null,
      sourceFileCount: 1
    })
    await expect(service.validateDocument()).resolves.toEqual({
      valid: false,
      mainFile: null,
      error: 'This workspace does not have a main Typst file.'
    })
    expect(intelligence.validateWorkspace).not.toHaveBeenCalled()
  })
})
