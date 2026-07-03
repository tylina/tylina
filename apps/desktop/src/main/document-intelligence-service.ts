import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'

import type { SourceRange } from '@tylina/document-intelligence'
import { createTinymistSidecarProvider } from '@tylina/document-intelligence/node'

import {
  DOCUMENT_INTELLIGENCE_CHANNELS,
  type CompileToSvgPagesRequest,
  type RenderedPositionsForSourceOffsetRequest,
  type RenderedPosition,
  type RenderedSvgPage,
  type ResolveSourceRangeForHitRequest
} from '../shared/document-intelligence'

export interface SidecarProcessOptions {
  command: string
  args: string[]
  cwd?: string
}

export interface DocumentIntelligenceService {
  compileToSvgPages(request: CompileToSvgPagesRequest): Promise<RenderedSvgPage[]>
  resolveSourceRangeForHit(
    request: ResolveSourceRangeForHitRequest
  ): Promise<SourceRange | null>
  renderedPositionsForSourceOffset(
    request: RenderedPositionsForSourceOffsetRequest
  ): Promise<RenderedPosition[]>
}

export interface IpcMainLike {
  handle(
    channel: string,
    handler: (event: unknown, request: unknown) => unknown | Promise<unknown>
  ): void
}

export function createDocumentIntelligenceService(
  sidecar: SidecarProcessOptions
): DocumentIntelligenceService {
  return {
    async compileToSvgPages(request) {
      const provider = createTinymistSidecarProvider({
        ...sidecar,
        workspace: request.workspace
      })

      return provider.compileToSvgPages()
    },

    async resolveSourceRangeForHit(request) {
      const provider = createTinymistSidecarProvider({
        ...sidecar,
        workspace: request.workspace
      })

      return provider.resolveSourceRangeForHit(request.hit)
    },

    async renderedPositionsForSourceOffset(request) {
      const provider = createTinymistSidecarProvider({
        ...sidecar,
        workspace: request.workspace
      })

      return provider.renderedPositionsForSourceOffset({
        filePath: request.filePath,
        offset: request.offset
      })
    }
  }
}

export function registerDocumentIntelligenceIpc(
  ipcMain: IpcMainLike,
  service: DocumentIntelligenceService
): void {
  ipcMain.handle(DOCUMENT_INTELLIGENCE_CHANNELS.compileToSvgPages, (_event, request) =>
    service.compileToSvgPages(request as CompileToSvgPagesRequest)
  )
  ipcMain.handle(DOCUMENT_INTELLIGENCE_CHANNELS.resolveSourceRangeForHit, (_event, request) =>
    service.resolveSourceRangeForHit(request as ResolveSourceRangeForHitRequest)
  )
  ipcMain.handle(
    DOCUMENT_INTELLIGENCE_CHANNELS.renderedPositionsForSourceOffset,
    (_event, request) =>
      service.renderedPositionsForSourceOffset(request as RenderedPositionsForSourceOffsetRequest)
  )
}

export function createDefaultSidecarProcessOptions(
  startPath = process.cwd()
): SidecarProcessOptions {
  return {
    command: 'cargo',
    args: ['run', '--quiet', '-p', 'tylina-tinymist', '--'],
    cwd: findRepoRoot(startPath)
  }
}

function findRepoRoot(startPath: string): string {
  let currentPath = startPath

  while (true) {
    if (existsSync(join(currentPath, 'Cargo.toml'))) {
      return currentPath
    }

    const parentPath = dirname(currentPath)
    if (parentPath === currentPath) {
      return startPath
    }

    currentPath = parentPath
  }
}
