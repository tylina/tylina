import { spawn } from 'node:child_process'

import type {
  DocumentIntelligenceProvider,
  PagePoint,
  PageSize,
  RenderedHit,
  SourceRange,
  WorkspaceState
} from '../index'

export interface RenderedPosition extends PagePoint {
  pageIndex: number
}

export interface SourceOffsetRequest {
  filePath: string
  offset: number
}

export interface RenderedSvgPage {
  pageIndex: number
  pageSize: PageSize
  svg: string
}

export interface TinymistSidecarProviderOptions {
  command: string
  args?: string[]
  cwd?: string
  workspace: WorkspaceState
}

export interface TinymistSidecarProvider extends DocumentIntelligenceProvider {
  compileToSvgPages(): Promise<RenderedSvgPage[]>
  renderedPositionsForSourceOffset(request: SourceOffsetRequest): Promise<RenderedPosition[]>
}

type SidecarQuery =
  | {
      kind: 'compileToSvgPages'
    }
  | {
      kind: 'sourceOffsetToRenderedPositions'
      filePath: string
      offset: number
    }
  | {
      kind: 'resolveSourceRangeForHit'
      hit: RenderedHit
    }

interface SidecarRequest {
  workspace: {
    rootPath: string
    mainFilePath: string
    files: Array<{
      path: string
      contents: string
    }>
  }
  query: SidecarQuery
}

interface RenderedPositionsResponse {
  positions: RenderedPosition[]
}

interface SourceRangeResponse {
  range: SourceRange | null
}

interface RenderedSvgPagesResponse {
  pages: RenderedSvgPage[]
}

export function createTinymistSidecarProvider(
  options: TinymistSidecarProviderOptions
): TinymistSidecarProvider {
  const args = options.args ?? []

  async function runQuery(query: SidecarQuery): Promise<unknown> {
    return runSidecarProcess({
      command: options.command,
      args,
      cwd: options.cwd,
      request: createSidecarRequest(options.workspace, query)
    })
  }

  return {
    async compileToSvgPages() {
      const response = await runQuery({
        kind: 'compileToSvgPages'
      })

      return expectRenderedSvgPagesResponse(response).pages
    },

    async resolveSourceRangeForHit(hit) {
      const response = await runQuery({
        kind: 'resolveSourceRangeForHit',
        hit
      })

      return expectSourceRangeResponse(response).range
    },

    async renderedPositionsForSourceOffset(request) {
      const response = await runQuery({
        kind: 'sourceOffsetToRenderedPositions',
        filePath: request.filePath,
        offset: request.offset
      })

      return expectRenderedPositionsResponse(response).positions
    }
  }
}

function createSidecarRequest(workspace: WorkspaceState, query: SidecarQuery): SidecarRequest {
  return {
    workspace: {
      rootPath: workspace.rootPath,
      mainFilePath: workspace.mainFilePath,
      files: Object.values(workspace.files)
        .map((file) => ({
          path: file.path,
          contents: file.contents
        }))
        .sort((left, right) => left.path.localeCompare(right.path))
    },
    query
  }
}

function runSidecarProcess({
  command,
  args,
  cwd,
  request
}: {
  command: string
  args: string[]
  cwd?: string
  request: SidecarRequest
}): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      stdio: ['pipe', 'pipe', 'pipe']
    })
    let stdout = ''
    let stderr = ''
    let settled = false

    const fail = (error: Error): void => {
      if (settled) {
        return
      }
      settled = true
      reject(error)
    }

    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk
    })
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk
    })
    child.on('error', fail)
    child.on('close', (code: number | null, signal: string | null) => {
      if (settled) {
        return
      }

      if (code !== 0) {
        fail(
          new Error(
            `Tinymist sidecar exited with ${formatExitStatus(code, signal)}\n${stderr.trim()}`
          )
        )
        return
      }

      try {
        const parsed = JSON.parse(stdout)
        settled = true
        resolve(parsed)
      } catch (error) {
        fail(new Error(`Tinymist sidecar returned invalid JSON: ${String(error)}`))
      }
    })
    child.stdin.on('error', fail)
    child.stdin.end(JSON.stringify(request))
  })
}

function expectRenderedPositionsResponse(response: unknown): RenderedPositionsResponse {
  if (!isRecord(response) || !Array.isArray(response.positions)) {
    throw new Error('Tinymist sidecar response did not include rendered positions')
  }

  return response as unknown as RenderedPositionsResponse
}

function expectSourceRangeResponse(response: unknown): SourceRangeResponse {
  if (!isRecord(response) || !('range' in response)) {
    throw new Error('Tinymist sidecar response did not include a source range')
  }

  return response as unknown as SourceRangeResponse
}

function expectRenderedSvgPagesResponse(response: unknown): RenderedSvgPagesResponse {
  if (!isRecord(response) || !Array.isArray(response.pages)) {
    throw new Error('Tinymist sidecar response did not include rendered SVG pages')
  }

  return response as unknown as RenderedSvgPagesResponse
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function formatExitStatus(code: number | null, signal: string | null): string {
  if (code !== null) {
    return `code ${code}`
  }

  return `signal ${signal ?? 'unknown'}`
}
