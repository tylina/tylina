import { createHash } from 'node:crypto'
import { basename, relative } from 'node:path'
import { describe, expect, test } from 'vitest'

import { createWorkspaceState } from '@tylina/document-intelligence'
import {
  createDurationSummary,
  parseSampleCount,
  type ValueSummary
} from '../../../benchmarks/lib/statistics.mjs'
import { createSourceEditorLanguageServiceWorkspace } from '../../../packages/editor/src/source-editor/language-service/bridge'
import { createWorkspaceProviderInput } from '../../../packages/editor/src/editor/state'
import { createPersistedWorkspaceRecord } from '../../../packages/editor/src/workspace/persistence-model'
import { createVisibleWorkspaceTreeItems } from '../../../packages/editor/src/workspace/sidebar-ui-model'
import { createWorkspaceSidebarModel } from '../../../packages/editor/src/workspace/ui-model'
import { createWorkspaceRecordFromFolder } from '../src/main/workspace-persistence/workspace-record'

const benchmarkEnabled = process.env.TYLINA_RENDER_BENCHMARK === '1'
const sampleCount = parseSampleCount(process.env.TYLINA_BENCH_SAMPLES)
const resultPrefix = 'TYLINA_BENCHMARK_RESULT '
const externalWorkspaceRootPath = process.env.TYLINA_BENCH_WORKSPACE_ROOT?.trim()
const fixtureShape = {
  sourceFiles: 80,
  resources: 6_000,
  resourceFolders: 60
}

describe.skipIf(!benchmarkEnabled)('large workspace renderer model performance', () => {
  test('reports structural projection and repeated visibility costs', () => {
    const workspace = createSyntheticFilesystemWorkspace()
    const workspaceFolderPaths = Array.from(
      { length: fixtureShape.resourceFolders },
      (_, index) => `/workspace/assets/group-${index}`
    )
    const createSidebarModel = () =>
      createWorkspaceSidebarModel({
        workspaces: [workspace],
        activeWorkspaceRootPath: workspace.rootPath,
        activeFilePath: workspace.mainFilePath,
        workspaceFolderPaths,
        recentEntries: [],
        documentFileNavigationPolicy: {
          focusFilePath: null,
          visibilityOverrides: {}
        },
        activeWorkspaceHasUnsavedChanges: false
      })

    const warmModel = createSidebarModel()
    const treeItems = warmModel.workspaces[0]?.treeItems ?? []
    expect(treeItems.length).toBeGreaterThan(fixtureShape.resources)

    const sidebarModelDurations = measure(sampleCount, createSidebarModel)
    const collapsedVisibilityDurations = measure(sampleCount, () =>
      createVisibleWorkspaceTreeItems({
        treeItems,
        expandedFolderPaths: new Set(),
        fileNameSearchQuery: '',
        fileContentSearchQuery: ''
      })
    )
    const contentSearchDurations = measure(sampleCount, () =>
      createVisibleWorkspaceTreeItems({
        treeItems,
        expandedFolderPaths: new Set(),
        fileNameSearchQuery: '',
        fileContentSearchQuery: 'benchmark target',
        workspaceRootPath: workspace.rootPath,
        resolveFileSearchContent: (_rootPath, filePath) =>
          workspace.files[filePath]?.contents
      })
    )
    const languageServiceProjectionDurations = measure(sampleCount, () =>
      createSourceEditorLanguageServiceWorkspace(
        createWorkspaceProviderInput(createTextRevision(workspace))
      )
    )
    const providerProjectionDurations = measure(sampleCount, () =>
      createWorkspaceProviderInput(createTextRevision(workspace))
    )
    const persistenceProjectionDurations = measure(sampleCount, () =>
      createPersistedWorkspaceRecord({
        workspace: createTextRevision(workspace),
        activeSourceFilePath: workspace.mainFilePath,
        documentFileNavigationPolicy: {
          focusFilePath: workspace.mainFilePath,
          visibilityOverrides: {}
        },
        folders: workspaceFolderPaths
      })
    )

    const languageServiceWorkspace =
      createSourceEditorLanguageServiceWorkspace(createWorkspaceProviderInput(workspace))
    expect(languageServiceWorkspace.resources).toHaveLength(0)

    const metrics: Record<string, ValueSummary> = {
      sidebarModel: createDurationSummary(sidebarModelDurations),
      collapsedTreeVisibility: createDurationSummary(collapsedVisibilityDurations),
      contentSearch: createDurationSummary(contentSearchDurations),
      languageServiceProjection: createDurationSummary(
        languageServiceProjectionDurations
      ),
      providerProjection: createDurationSummary(providerProjectionDurations),
      persistenceProjection: createDurationSummary(persistenceProjectionDurations)
    }
    console.log(`${resultPrefix}${JSON.stringify({
      schemaVersion: 1,
      suite: 'renderer',
      variant: 'workspace-model',
      profile: process.env.TYLINA_BENCH_PROFILE ?? 'release',
      environment: 'node',
      fixture: 'synthetic-large-workspace',
      fixtureName: 'Synthetic large filesystem workspace',
      mappingKind: 'workspace-structure',
      samples: sampleCount,
      sourceBytes: 0,
      sourceSha256: createHash('sha256')
        .update(JSON.stringify(fixtureShape))
        .digest('hex'),
      workspaceEntries: treeItems.length,
      metrics
    })}`)
  }, 120_000)

  test.skipIf(!externalWorkspaceRootPath)(
    'reports an opt-in local workspace without recording its absolute path',
    async () => {
      const scanDurations: number[] = []
      let workspaceRecord: Awaited<
        ReturnType<typeof createWorkspaceRecordFromFolder>
      > = null
      for (let index = 0; index < sampleCount; index += 1) {
        const startedAt = performance.now()
        workspaceRecord = await createWorkspaceRecordFromFolder(
          externalWorkspaceRootPath!,
          null
        )
        scanDurations.push(performance.now() - startedAt)
        expect(workspaceRecord).not.toBeNull()
      }
      if (!workspaceRecord) {
        throw new Error('The external benchmark workspace could not be opened')
      }

      const createSidebarModel = () =>
        createWorkspaceSidebarModel({
          workspaces: [],
          browsingWorkspace: workspaceRecord,
          activeWorkspaceRootPath: workspaceRecord.rootPath,
          activeFilePath: workspaceRecord.activeSourceFilePath ?? undefined,
          workspaceFolderPaths: workspaceRecord.folders,
          recentEntries: [],
          activeWorkspaceHasUnsavedChanges: false
        })
      const sidebarModelDurations = measure(sampleCount, createSidebarModel)
      const model = createSidebarModel()
      const workspaceEntries = model.workspaces[0]?.treeItems.length ?? 0
      const metrics: Record<string, ValueSummary> = {
        workspaceScan: createDurationSummary(scanDurations),
        sidebarModel: createDurationSummary(sidebarModelDurations)
      }

      console.log(`${resultPrefix}${JSON.stringify({
        schemaVersion: 1,
        suite: 'renderer',
        variant: 'external-workspace-model',
        profile: process.env.TYLINA_BENCH_PROFILE ?? 'release',
        environment: 'node',
        fixture: 'external-workspace',
        fixtureName: basename(externalWorkspaceRootPath!),
        mappingKind: 'workspace-structure',
        samples: sampleCount,
        sourceBytes: 0,
        sourceSha256: createHash('sha256')
          .update(JSON.stringify({
            files: workspaceRecord.filePaths?.map((path) =>
              relative(workspaceRecord.rootPath, path)
            ) ?? [],
            folders: workspaceRecord.folders?.map((path) =>
              relative(workspaceRecord.rootPath, path)
            ) ?? []
          }))
          .digest('hex'),
        workspaceEntries,
        metrics
      })}`)
    },
    120_000
  )
})

function createSyntheticFilesystemWorkspace() {
  const mainFilePath = '/workspace/main.typ'
  const files: Record<string, string> = {
    [mainFilePath]: '= Benchmark target\n'
  }
  for (let index = 1; index < fixtureShape.sourceFiles; index += 1) {
    files[`/workspace/chapters/chapter-${index}.typ`] =
      index === fixtureShape.sourceFiles - 1
        ? '= Benchmark target\n'
        : `= Chapter ${index}\n`
  }
  const resources = Object.fromEntries(
    Array.from({ length: fixtureShape.resources }, (_, index) => {
      const path =
        `/workspace/assets/group-${index % fixtureShape.resourceFolders}` +
        `/image-${index}.png`
      return [path, { path, kind: 'image' as const }]
    })
  )
  const filePaths = [
    ...Object.keys(files),
    ...Object.keys(resources)
  ]
  return createWorkspaceState({
    rootPath: '/workspace',
    mainFilePath,
    rootAccess: 'filesystem',
    filePaths,
    files,
    resources
  })
}

function createTextRevision(
  workspace: ReturnType<typeof createSyntheticFilesystemWorkspace>
) {
  const mainFile = workspace.files[workspace.mainFilePath]!
  return {
    ...workspace,
    files: {
      ...workspace.files,
      [workspace.mainFilePath]: {
        ...mainFile,
        contents: `${mainFile.contents}x`
      }
    },
    sourceRevision: workspace.sourceRevision + 1
  }
}

function measure(sampleTotal: number, operation: () => unknown): number[] {
  const durations: number[] = []
  operation()
  for (let index = 0; index < sampleTotal; index += 1) {
    const startedAt = performance.now()
    operation()
    durations.push(performance.now() - startedAt)
  }
  return durations
}
