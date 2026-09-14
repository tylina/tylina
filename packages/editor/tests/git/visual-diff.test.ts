import { describe, expect, test, vi } from 'vitest'
import {
  createWorkspaceState,
  type DocumentNode,
  type WorkspaceState
} from '@tylina/document-intelligence'
import {
  createGitPreviewWorkspace,
  loadGitHistoryVisualDiff
} from '../../src/git/visual-diff'
import { workspaceRelativePullPath } from '../../src/git/use-pull-visual-diff'

const rootPath = '/workspace'
const mainFilePath = '/workspace/main.typ'

describe('Git rendered visual diff', () => {
  test('maps repository paths only when they belong to the opened workspace', () => {
    expect(workspaceRelativePullPath('paper/main.typ', 'paper')).toBe('main.typ')
    expect(workspaceRelativePullPath('paper/figures/a.svg', 'paper')).toBe('figures/a.svg')
    expect(workspaceRelativePullPath('papers/main.typ', 'paper')).toBeNull()
    expect(workspaceRelativePullPath('main.typ', '')).toBe('main.typ')
  })

  test('builds an isolated workspace from historical text and resource bytes', () => {
    const current = createWorkspaceState({
      rootPath,
      mainFilePath,
      rootAccess: 'filesystem',
      files: { [mainFilePath]: '= Current\n' },
      resources: {
        '/workspace/figure.png': {
          path: '/workspace/figure.png',
          kind: 'image',
          contentsBase64: 'Y3VycmVudA=='
        }
      }
    })

    const historical = createGitPreviewWorkspace({
      baseWorkspace: current,
      snapshot: {
        oid: 'a'.repeat(40),
        entries: [
          { path: 'main.typ', mode: 0o644, size: 13, text: '= Historical\n' },
          { path: 'figure.png', mode: 0o644, size: 3, contentsBase64: 'b2xk' }
        ]
      },
      preferredMainFilePath: 'main.typ',
      selectedFilePath: 'main.typ',
      sourceRevision: 9
    })

    expect(historical).toMatchObject({
      rootPath,
      mainFilePath,
      rootAccess: 'memory',
      diskRevision: `git:${'a'.repeat(40)}`,
      sourceRevision: 9,
      files: { [mainFilePath]: { contents: '= Historical\n' } },
      resources: {
        '/workspace/figure.png': {
          kind: 'image',
          contentsBase64: 'b2xk'
        }
      }
    })
    expect(current.resources['/workspace/figure.png']?.contentsBase64).toBe('Y3VycmVudA==')
  })

  test('uses real provider nodes and historical compilation for changed regions', async () => {
    const current = createWorkspaceState({
      rootPath,
      mainFilePath,
      files: { [mainFilePath]: '= Current\n' }
    })
    const compileToSvgPages = vi.fn(async ({ workspace }: { workspace: WorkspaceState }) => [{
      pageIndex: 0,
      pageSize: { width: 320, height: 220 },
      pageOffset: { x: 0, y: 0 },
      svg: `<svg><text>${workspace.files[mainFilePath]?.contents}</text></svg>`
    }])
    const result = await loadGitHistoryVisualDiff({
      provider: {
        compileToSvgPages,
        documentNodes: vi.fn(async ({ workspace, filePath }) => [
          paragraph(workspace.files[filePath]!.contents, filePath)
        ]),
        renderedSelectionBoxesForSourceRanges: vi.fn(async ({ workspace }) => [[{
          pageIndex: 0,
          x: workspace.sourceRevision ? 40 : 20,
          y: 30,
          width: 100,
          height: 18
        }]])
      },
      workspace: current,
      comparison: {
        before: {
          oid: 'a'.repeat(40),
          entries: [{ path: 'main.typ', mode: 0o644, size: 9, text: '= Before\n' }]
        },
        after: {
          oid: 'b'.repeat(40),
          entries: [{ path: 'main.typ', mode: 0o644, size: 8, text: '= After\n' }]
        }
      },
      filePath: 'main.typ'
    })

    expect(result.status).toBe('available')
    expect(compileToSvgPages).toHaveBeenCalledTimes(2)
    for (const [{ workspace }] of compileToSvgPages.mock.calls) {
      expect(workspace.rootAccess).toBe('memory')
      expect(workspace.mainFilePath).toBe(mainFilePath)
    }
  })
})

function paragraph(source: string, filePath: string): DocumentNode {
  return {
    id: `paragraph:${source}`,
    sourceRevision: 0,
    moveScope: 'root',
    kind: 'paragraph',
    preview: source,
    range: {
      filePath,
      start: { path: filePath, offset: 0, line: 0, column: 0 },
      end: { path: filePath, offset: source.length, line: 1, column: 0 }
    },
    movable: true,
    duplicable: true,
    insertableBelow: true,
    children: []
  }
}
