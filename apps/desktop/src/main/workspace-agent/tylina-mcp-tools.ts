import { readdir, readFile, stat } from 'node:fs/promises'
import { extname, join, relative } from 'node:path'

import {
  createWorkspaceState,
  type WorkspaceState
} from '@tylina/document-intelligence'

import type {
  DocumentIntelligenceService
} from '../document-intelligence/service'

const MAX_WORKSPACE_FILES = 20_000
const MAX_ERROR_LENGTH = 8_192

export interface TylinaMcpWorkspaceInfo {
  root: string
  mainFile: string | null
  mainFileAvailable: boolean
  sourceFileCount: number
  resourceFileCount: number
}

export interface TylinaMcpValidationResult {
  valid: boolean
  mainFile: string | null
  error?: string
}

export interface TylinaMcpRenderSummary extends TylinaMcpValidationResult {
  pageCount?: number
  pages?: Array<{
    page: number
    width: number
    height: number
  }>
}

export interface TylinaMcpToolService {
  workspaceInfo(): Promise<TylinaMcpWorkspaceInfo>
  validateDocument(): Promise<TylinaMcpValidationResult>
  renderSummary(): Promise<TylinaMcpRenderSummary>
  dispose(): void
}

export function createTylinaMcpToolService({
  rootPath,
  mainFilePath,
  intelligence
}: {
  rootPath: string
  mainFilePath: string | null
  intelligence: DocumentIntelligenceService
}): TylinaMcpToolService {
  return {
    async workspaceInfo() {
      const snapshot = await loadWorkspaceSnapshot({
        rootPath,
        mainFilePath
      })
      return {
        root: rootPath,
        mainFile: snapshot.mainFileRelativePath,
        mainFileAvailable: snapshot.workspace !== null,
        sourceFileCount: snapshot.sourceFileCount,
        resourceFileCount: snapshot.resourceFileCount
      }
    },

    async validateDocument() {
      const snapshot = await loadWorkspaceSnapshot({
        rootPath,
        mainFilePath
      })
      if (!snapshot.workspace) {
        return missingMainResult(snapshot.mainFileRelativePath)
      }
      try {
        const validation = await intelligence.validateWorkspace({
          workspace: snapshot.workspace
        })
        return {
          valid: validation.valid,
          mainFile: snapshot.mainFileRelativePath,
          ...(validation.error
            ? { error: validation.error.slice(0, MAX_ERROR_LENGTH) }
            : {})
        }
      } catch (error) {
        return {
          valid: false,
          mainFile: snapshot.mainFileRelativePath,
          error: formatToolError(error)
        }
      }
    },

    async renderSummary() {
      const snapshot = await loadWorkspaceSnapshot({
        rootPath,
        mainFilePath
      })
      if (!snapshot.workspace) {
        return missingMainResult(snapshot.mainFileRelativePath)
      }
      try {
        const pages = await intelligence.compileToSvgPages({
          workspace: snapshot.workspace
        })
        return {
          valid: true,
          mainFile: snapshot.mainFileRelativePath,
          pageCount: pages.length,
          pages: pages.map((page) => ({
            page: page.pageIndex + 1,
            width: page.pageSize.width,
            height: page.pageSize.height
          }))
        }
      } catch (error) {
        return {
          valid: false,
          mainFile: snapshot.mainFileRelativePath,
          error: formatToolError(error)
        }
      }
    },

    dispose() {
      intelligence.dispose?.()
    }
  }
}

interface WorkspaceSnapshot {
  workspace: WorkspaceState | null
  mainFileRelativePath: string | null
  sourceFileCount: number
  resourceFileCount: number
}

async function loadWorkspaceSnapshot({
  rootPath,
  mainFilePath
}: {
  rootPath: string
  mainFilePath: string | null
}): Promise<WorkspaceSnapshot> {
  const filePaths = await collectWorkspaceFilePaths(rootPath)
  const sourceFileCount = filePaths.filter(
    (path) => extname(path).toLocaleLowerCase() === '.typ'
  ).length
  const mainFileRelativePath = mainFilePath
    ? createDisplayRelativePath(rootPath, mainFilePath)
    : null
  if (!mainFilePath) {
    return {
      workspace: null,
      mainFileRelativePath,
      sourceFileCount,
      resourceFileCount: filePaths.length - sourceFileCount
    }
  }
  const mainFileAvailable = filePaths.includes(mainFilePath)
  if (!mainFileAvailable) {
    return {
      workspace: null,
      mainFileRelativePath,
      sourceFileCount,
      resourceFileCount: filePaths.length - sourceFileCount
    }
  }
  const source = await readFile(mainFilePath, 'utf8')
  return {
    workspace: createWorkspaceState({
      rootPath,
      mainFilePath,
      rootAccess: 'filesystem',
      filePaths,
      files: { [mainFilePath]: source }
    }),
    mainFileRelativePath,
    sourceFileCount,
    resourceFileCount: filePaths.length - sourceFileCount
  }
}

async function collectWorkspaceFilePaths(rootPath: string): Promise<string[]> {
  const root = await stat(rootPath)
  if (!root.isDirectory()) throw new Error('Tylina MCP workspace root is not a directory')
  const paths: string[] = []
  const pending = [rootPath]
  while (pending.length > 0) {
    const directoryPath = pending.pop()
    if (!directoryPath) break
    const entries = await readdir(directoryPath, { withFileTypes: true })
    entries.sort((left, right) => left.name.localeCompare(right.name, 'en'))
    for (const entry of entries) {
      const path = join(directoryPath, entry.name)
      if (entry.isDirectory()) {
        pending.push(path)
      } else if (entry.isFile()) {
        paths.push(path)
        if (paths.length > MAX_WORKSPACE_FILES) {
          throw new Error(
            `Tylina MCP workspace contains more than ${MAX_WORKSPACE_FILES} files`
          )
        }
      }
    }
  }
  return paths.sort((left, right) => left.localeCompare(right, 'en'))
}

function createDisplayRelativePath(rootPath: string, path: string): string {
  return relative(rootPath, path).split('\\').join('/')
}

function missingMainResult(
  mainFile: string | null
): TylinaMcpValidationResult {
  return {
    valid: false,
    mainFile,
    error: mainFile
      ? 'The configured main Typst file is not available.'
      : 'This workspace does not have a main Typst file.'
  }
}

function formatToolError(error: unknown): string {
  return (error instanceof Error ? error.message : String(error))
    .slice(0, MAX_ERROR_LENGTH)
}
