#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, posix, relative, resolve, sep } from 'node:path'
import { performance } from 'node:perf_hooks'

import {
  getBenchmarkRepoRootPath,
  loadBenchmarkFixture,
  readBenchmarkCatalog
} from '../lib/catalog.mjs'
import { BENCHMARK_RESULT_PREFIX } from '../lib/report.mjs'
import {
  createDurationSummary,
  createValueSummary,
  formatDurationSummary,
  parseSampleCount
} from '../lib/statistics.mjs'

const repoRootPath = getBenchmarkRepoRootPath()
const sampleCount = parseSampleCount(process.env.TYLINA_BENCH_SAMPLES)
const profile = process.env.TYLINA_BENCH_PROFILE ?? 'release'
if (profile !== 'release' && profile !== 'debug') {
  throw new Error(`Unsupported sidecar benchmark profile: ${profile}`)
}
const workspaceModes = parseWorkspaceModes(process.env.TYLINA_BENCH_WORKSPACE_MODES)
const fixtures = readBenchmarkCatalog({
  fixtureIds: parseCommaSeparated(process.env.TYLINA_BENCH_FIXTURES),
  externalFixturePath: process.env.TYLINA_BENCH_FIXTURE,
  externalFixtureName: process.env.TYLINA_BENCH_FIXTURE_NAME,
  externalEditMarker: process.env.TYLINA_BENCH_EDIT_MARKER,
  externalWorkspaceRoot: process.env.TYLINA_BENCH_WORKSPACE_ROOT
}).map(loadBenchmarkFixture)
const sidecarProcess = resolveSidecarProcess(profile)

for (const workspaceMode of workspaceModes) {
  for (const fixture of fixtures) {
    const samples = []
    for (let sampleIndex = 0; sampleIndex < sampleCount; sampleIndex += 1) {
      samples.push(await measureFixtureSample(fixture, workspaceMode))
    }

    const result = createFixtureResult(fixture, workspaceMode, samples)
    printHumanResult(result)
    console.log(`${BENCHMARK_RESULT_PREFIX}${JSON.stringify(result)}`)
  }
}

async function measureFixtureSample(fixture, workspaceMode) {
  const sidecar = createSidecar()
  const insertedSource = insertAt(fixture.source, fixture.editOffset, 'x')
  const mainFilePath = createWorkspace(
    fixture,
    fixture.source,
    0,
    workspaceMode
  ).mainFilePath

  try {
    const cold = await compileFrame(
      sidecar,
      fixture,
      fixture.source,
      0,
      true,
      workspaceMode
    )
    const warmUnchanged = await compileFrame(
      sidecar,
      fixture,
      fixture.source,
      0,
      false,
      workspaceMode
    )
    const initialMapping = await sourcePosition(
      sidecar,
      fixture,
      fixture.source,
      0,
      mainFilePath,
      utf16OffsetToUtf8Offset(fixture.source, fixture.editOffset + 1),
      workspaceMode
    )
    const initialHitTarget = initialMapping.position
      ? await documentTargetForHit(
          sidecar,
          fixture,
          fixture.source,
          0,
          initialMapping.position,
          workspaceMode
        )
      : null
    const insert = await compileFrame(
      sidecar,
      fixture,
      insertedSource,
      1,
      false,
      workspaceMode
    )
    const pageSummary = await renderPageSummary(
      sidecar,
      fixture,
      insertedSource,
      1,
      workspaceMode
    )
    const mapping = await sourcePosition(
      sidecar,
      fixture,
      insertedSource,
      1,
      mainFilePath,
      utf16OffsetToUtf8Offset(insertedSource, fixture.editOffset + 1),
      workspaceMode
    )
    const hitTarget = mapping.position
      ? await documentTargetForHit(
          sidecar,
          fixture,
          insertedSource,
          1,
          mapping.position,
          workspaceMode
        )
      : null
    const target = await documentTarget(
      sidecar,
      fixture,
      insertedSource,
      1,
      mainFilePath,
      utf16OffsetToUtf8Offset(insertedSource, fixture.editOffset + 1),
      workspaceMode
    )
    const prefix = await documentPrefixRange(
      sidecar,
      fixture,
      insertedSource,
      1,
      mainFilePath,
      workspaceMode
    )
    const stressSelection = fixture.selectionStressOffset === undefined
      ? null
      : await sourceSelectionBoxes(
          sidecar,
          fixture,
          insertedSource,
          1,
          mainFilePath,
          utf16OffsetToUtf8Offset(
            insertedSource,
            insertedOffset(
              fixture.selectionStressOffset,
              fixture.editOffset,
              1
            )
          ),
          utf16OffsetToUtf8Offset(
            insertedSource,
            insertedOffset(
              fixture.selectionStressOffset + fixture.selectionStressMarker.length,
              fixture.editOffset,
              1
            )
          ),
          workspaceMode
        )
    const selection = await sourceSelectionBoxes(
      sidecar,
      fixture,
      insertedSource,
      1,
      mainFilePath,
      utf16OffsetToUtf8Offset(insertedSource, fixture.editOffset),
      utf16OffsetToUtf8Offset(insertedSource, fixture.editOffset + 1),
      workspaceMode
    )
    const semanticHit = fixture.semanticHitStartOffset === undefined
      ? null
      : await generatedSemanticHit(
          sidecar,
          fixture,
          insertedSource,
          1,
          mainFilePath,
          insertedOffset(fixture.semanticHitStartOffset, fixture.editOffset, 1),
          insertedOffset(fixture.semanticHitEndOffset, fixture.editOffset, 1),
          workspaceMode
        )
    const standaloneCopy = fixture.standaloneCopyOffset === undefined
      ? null
      : await standaloneCopyCandidate(
          sidecar,
          fixture,
          insertedSource,
          1,
          mainFilePath,
          insertedOffset(fixture.standaloneCopyOffset, fixture.editOffset, 1),
          insertedOffset(
            fixture.standaloneCopyOffset + fixture.standaloneCopyMarker.length,
            fixture.editOffset,
            1
          ),
          workspaceMode
        )
    const selectionLadder = await sourceSelectionLadder(
      sidecar,
      fixture,
      insertedSource,
      1,
      mainFilePath,
      utf16OffsetToUtf8Offset(insertedSource, fixture.editOffset + 1),
      workspaceMode
    )
    const context = await documentContext(
      sidecar,
      fixture,
      insertedSource,
      1,
      mainFilePath,
      utf16OffsetToUtf8Offset(insertedSource, fixture.editOffset + 1),
      utf16OffsetToUtf8Offset(insertedSource, fixture.editOffset + 1),
      false,
      workspaceMode
    )
    const selectionContext = await documentContext(
      sidecar,
      fixture,
      insertedSource,
      1,
      mainFilePath,
      utf16OffsetToUtf8Offset(insertedSource, fixture.editOffset),
      utf16OffsetToUtf8Offset(insertedSource, fixture.editOffset + 1),
      true,
      workspaceMode
    )
    const remove = await compileFrame(
      sidecar,
      fixture,
      fixture.source,
      2,
      false,
      workspaceMode
    )

    return {
      coldCompileAndIpcMs: cold.durationMs,
      warmUnchangedCompileAndIpcMs: warmUnchanged.durationMs,
      initialMappingMs: initialMapping.durationMs,
      initialHitTargetMs: initialHitTarget?.durationMs,
      warmInsertCompileAndIpcMs: insert.durationMs,
      pageSummaryAfterInsertMs: pageSummary.durationMs,
      mappingAfterInsertMs: mapping.durationMs,
      hitTargetAfterInsertMs: hitTarget?.durationMs,
      targetAfterInsertMs: target.durationMs,
      prefixAfterInsertMs: prefix.durationMs,
      stressSelectionAfterInsertMs: stressSelection?.durationMs,
      selectionAfterInsertMs: selection.durationMs,
      generatedSemanticHitSelectionAfterInsertMs: semanticHit?.selectionDurationMs,
      generatedSemanticHitColdAfterInsertMs: semanticHit?.coldDurationMs,
      generatedSemanticHitWarmAfterInsertMs: semanticHit?.warmDurationMs,
      standaloneCopyAfterInsertMs: standaloneCopy?.durationMs,
      selectionLadderAfterInsertMs: selectionLadder.durationMs,
      contextAfterInsertMs: context.durationMs,
      selectionContextAfterInsertMs: selectionContext.durationMs,
      warmRemoveCompileAndIpcMs: remove.durationMs,
      insertFrameBytes: insert.frame.byteLength,
      removeFrameBytes: remove.frame.byteLength,
      pageSummaryResponseBytes: pageSummary.responseBytes,
      pageSummaryPages: pageSummary.pageCount,
      initialMappedPositions: initialMapping.positionCount,
      initialResolvedHitTargets: initialHitTarget?.targetCount ?? 0,
      mappedPositions: mapping.positionCount,
      resolvedHitTargets: hitTarget?.targetCount ?? 0,
      resolvedTargets: target.targetCount,
      selectionBoxes: selection.boxCount,
      generatedSemanticHitBoxes: semanticHit?.boxCount,
      generatedSemanticHitResolved: semanticHit?.resolvedCount,
      standaloneCopyCandidates: standaloneCopy?.candidateCount,
      selectionLadderRanges: selectionLadder.rangeCount,
      stressSelectionBoxes: stressSelection?.boxCount,
      workspaceRequestBytes: cold.requestBytes
    }
  } finally {
    await sidecar.dispose()
  }
}

function createFixtureResult(fixture, workspaceMode, samples) {
  return {
    schemaVersion: 1,
    suite: 'sidecar',
    variant: workspaceMode,
    workspaceMode,
    profile,
    fixture: fixture.id,
    fixtureName: fixture.name,
    mappingKind: fixture.mappingKind,
    sourceBytes: fixture.sourceBytes,
    sourceSha256: fixture.sourceSha256,
    samples: sampleCount,
    metrics: {
      coldCompileAndIpc: createDurationSummary(
        samples.map((sample) => sample.coldCompileAndIpcMs)
      ),
      warmUnchangedCompileAndIpc: createDurationSummary(
        samples.map((sample) => sample.warmUnchangedCompileAndIpcMs)
      ),
      initialMapping: createDurationSummary(
        samples.map((sample) => sample.initialMappingMs)
      ),
      initialHitTarget: createDurationSummary(
        samples.map((sample) => sample.initialHitTargetMs)
      ),
      warmInsertCompileAndIpc: createDurationSummary(
        samples.map((sample) => sample.warmInsertCompileAndIpcMs)
      ),
      pageSummaryAfterInsert: createDurationSummary(
        samples.map((sample) => sample.pageSummaryAfterInsertMs)
      ),
      mappingAfterInsert: createDurationSummary(
        samples.map((sample) => sample.mappingAfterInsertMs)
      ),
      hitTargetAfterInsert: createDurationSummary(
        samples.map((sample) => sample.hitTargetAfterInsertMs)
      ),
      targetAfterInsert: createDurationSummary(
        samples.map((sample) => sample.targetAfterInsertMs)
      ),
      prefixAfterInsert: createDurationSummary(
        samples.map((sample) => sample.prefixAfterInsertMs)
      ),
      ...(fixture.selectionStressOffset === undefined
        ? {}
        : {
            stressSelectionAfterInsert: createDurationSummary(
              samples.map((sample) => sample.stressSelectionAfterInsertMs)
            )
          }),
      selectionAfterInsert: createDurationSummary(
        samples.map((sample) => sample.selectionAfterInsertMs)
      ),
      ...(fixture.semanticHitStartOffset === undefined
        ? {}
        : {
            generatedSemanticHitSelectionAfterInsert: createDurationSummary(
              samples.map((sample) => sample.generatedSemanticHitSelectionAfterInsertMs)
            ),
            generatedSemanticHitColdAfterInsert: createDurationSummary(
              samples.map((sample) => sample.generatedSemanticHitColdAfterInsertMs)
            ),
            generatedSemanticHitWarmAfterInsert: createDurationSummary(
              samples.map((sample) => sample.generatedSemanticHitWarmAfterInsertMs)
            )
          }),
      ...(fixture.standaloneCopyOffset === undefined
        ? {}
        : {
            standaloneCopyAfterInsert: createDurationSummary(
              samples.map((sample) => sample.standaloneCopyAfterInsertMs)
            )
          }),
      selectionLadderAfterInsert: createDurationSummary(
        samples.map((sample) => sample.selectionLadderAfterInsertMs)
      ),
      contextAfterInsert: createDurationSummary(
        samples.map((sample) => sample.contextAfterInsertMs)
      ),
      selectionContextAfterInsert: createDurationSummary(
        samples.map((sample) => sample.selectionContextAfterInsertMs)
      ),
      warmRemoveCompileAndIpc: createDurationSummary(
        samples.map((sample) => sample.warmRemoveCompileAndIpcMs)
      ),
      insertFrameBytes: createValueSummary(
        samples.map((sample) => sample.insertFrameBytes),
        'bytes'
      ),
      removeFrameBytes: createValueSummary(
        samples.map((sample) => sample.removeFrameBytes),
        'bytes'
      ),
      pageSummaryResponseBytes: createValueSummary(
        samples.map((sample) => sample.pageSummaryResponseBytes),
        'bytes'
      ),
      pageSummaryPages: createValueSummary(
        samples.map((sample) => sample.pageSummaryPages),
        'count'
      ),
      initialMappedPositions: createValueSummary(
        samples.map((sample) => sample.initialMappedPositions),
        'count'
      ),
      initialResolvedHitTargets: createValueSummary(
        samples.map((sample) => sample.initialResolvedHitTargets),
        'count'
      ),
      mappedPositions: createValueSummary(
        samples.map((sample) => sample.mappedPositions),
        'count'
      ),
      resolvedHitTargets: createValueSummary(
        samples.map((sample) => sample.resolvedHitTargets),
        'count'
      ),
      resolvedTargets: createValueSummary(
        samples.map((sample) => sample.resolvedTargets),
        'count'
      ),
      selectionBoxes: createValueSummary(
        samples.map((sample) => sample.selectionBoxes),
        'count'
      ),
      ...(fixture.semanticHitStartOffset === undefined
        ? {}
        : {
            generatedSemanticHitBoxes: createValueSummary(
              samples.map((sample) => sample.generatedSemanticHitBoxes),
              'count'
            ),
            generatedSemanticHitResolved: createValueSummary(
              samples.map((sample) => sample.generatedSemanticHitResolved),
              'count'
            )
          }),
      ...(fixture.standaloneCopyOffset === undefined
        ? {}
        : {
            standaloneCopyCandidates: createValueSummary(
              samples.map((sample) => sample.standaloneCopyCandidates),
              'count'
            )
          }),
      selectionLadderRanges: createValueSummary(
        samples.map((sample) => sample.selectionLadderRanges),
        'count'
      ),
      ...(fixture.selectionStressOffset === undefined
        ? {}
        : {
            stressSelectionBoxes: createValueSummary(
              samples.map((sample) => sample.stressSelectionBoxes),
              'count'
            )
          }),
      workspaceRequestBytes: createValueSummary(
        samples.map((sample) => sample.workspaceRequestBytes),
        'bytes'
      )
    }
  }
}

async function compileFrame(
  sidecar,
  fixture,
  source,
  sourceRevision,
  full,
  workspaceMode
) {
  const response = await sidecar.run({
    workspace: createWorkspace(fixture, source, sourceRevision, workspaceMode),
    query: {
      kind: 'compileToIncrementalSvgFrame',
      full
    }
  })
  const frame = response.result.incrementalSvgFrame
  if (!frame || (frame.frameKind !== 'new' && frame.frameKind !== 'diff-v1')) {
    throw new Error(`Sidecar returned an invalid incremental frame for ${fixture.id}`)
  }
  return {
    durationMs: response.durationMs,
    requestBytes: response.requestBytes,
    frame
  }
}

async function renderPageSummary(
  sidecar,
  fixture,
  source,
  sourceRevision,
  workspaceMode
) {
  const response = await sidecar.run({
    workspace: createWorkspace(fixture, source, sourceRevision, workspaceMode),
    query: { kind: 'renderPageSummary' }
  })
  const pages = response.result.pageSummary?.pages
  if (
    !Array.isArray(pages) ||
    pages.some((page, pageIndex) =>
      page?.pageIndex !== pageIndex ||
      typeof page.pageSize?.width !== 'number' ||
      typeof page.pageSize?.height !== 'number' ||
      'svg' in page
    )
  ) {
    throw new Error(`Sidecar returned an invalid page summary for ${fixture.id}`)
  }
  return {
    durationMs: response.durationMs,
    responseBytes: response.responseBytes,
    pageCount: pages.length
  }
}

async function sourcePosition(
  sidecar,
  fixture,
  source,
  sourceRevision,
  mainFilePath,
  offset,
  workspaceMode
) {
  const response = await sidecar.run({
    workspace: createWorkspace(fixture, source, sourceRevision, workspaceMode),
    query: {
      kind: 'sourceOffsetToRenderedPositions',
      filePath: mainFilePath,
      offset
    }
  })
  return {
    durationMs: response.durationMs,
    positionCount: response.result.positions?.length ?? 0,
    position: response.result.positions?.[0] ?? null
  }
}

async function documentTargetForHit(
  sidecar,
  fixture,
  source,
  sourceRevision,
  position,
  workspaceMode
) {
  const response = await sidecar.run({
    workspace: createWorkspace(fixture, source, sourceRevision, workspaceMode),
    query: {
      kind: 'documentTargetForHit',
      hit: {
        pageIndex: position.pageIndex,
        pagePoint: {
          x: position.x,
          y: position.y - position.height / 2
        }
      },
      mode: 'exact'
    }
  })
  return {
    durationMs: response.durationMs,
    targetCount: response.result.documentHitTarget ? 1 : 0
  }
}

async function documentTarget(
  sidecar,
  fixture,
  source,
  sourceRevision,
  mainFilePath,
  offset,
  workspaceMode
) {
  const response = await sidecar.run({
    workspace: createWorkspace(fixture, source, sourceRevision, workspaceMode),
    query: {
      kind: 'documentTargetForSourceOffset',
      filePath: mainFilePath,
      offset
    }
  })
  return {
    durationMs: response.durationMs,
    targetCount: response.result.target ? 1 : 0
  }
}

async function sourceSelectionBoxes(
  sidecar,
  fixture,
  source,
  sourceRevision,
  mainFilePath,
  startOffset,
  endOffset,
  workspaceMode
) {
  const response = await sidecar.run({
    workspace: createWorkspace(fixture, source, sourceRevision, workspaceMode),
    query: {
      kind: 'sourceRangeToRenderedSelectionBoxes',
      filePath: mainFilePath,
      startOffset,
      endOffset
    }
  })
  return {
    durationMs: response.durationMs,
    boxCount: response.result.boxes?.length ?? 0,
    boxes: response.result.boxes ?? []
  }
}

async function generatedSemanticHit(
  sidecar,
  fixture,
  source,
  sourceRevision,
  mainFilePath,
  startOffset,
  endOffset,
  workspaceMode
) {
  const startByteOffset = utf16OffsetToUtf8Offset(source, startOffset)
  const endByteOffset = utf16OffsetToUtf8Offset(source, endOffset)
  const selection = await sourceSelectionBoxes(
    sidecar,
    fixture,
    source,
    sourceRevision,
    mainFilePath,
    startByteOffset,
    endByteOffset,
    workspaceMode
  )
  const anchor = selection.boxes.reduce((largest, box) =>
    !largest || box.width * box.height > largest.width * largest.height
      ? box
      : largest,
  null)
  if (!anchor) {
    throw new Error(`Sidecar returned no generated semantic hit box for ${fixture.id}`)
  }
  const hit = {
    pageIndex: anchor.pageIndex,
    pagePoint: {
      x: anchor.x + anchor.width / 2,
      y: anchor.y - anchor.height / 2
    }
  }
  const cold = await resolveSourceRangeForHit(
    sidecar,
    fixture,
    source,
    sourceRevision,
    mainFilePath,
    hit,
    workspaceMode
  )
  const warm = await resolveSourceRangeForHit(
    sidecar,
    fixture,
    source,
    sourceRevision,
    mainFilePath,
    hit,
    workspaceMode
  )
  for (const result of [cold, warm]) {
    if (
      result.range?.filePath !== mainFilePath ||
      result.range.start?.offset !== startByteOffset ||
      result.range.end?.offset !== endByteOffset
    ) {
      throw new Error(
        `Sidecar resolved an invalid generated semantic hit for ${fixture.id}: ` +
        `expected ${mainFilePath}:${startByteOffset}-${endByteOffset}, ` +
        `received ${JSON.stringify(result.range)}, anchor=${JSON.stringify(anchor)}, ` +
        `boxes=${JSON.stringify(selection.boxes)}`
      )
    }
  }
  return {
    selectionDurationMs: selection.durationMs,
    coldDurationMs: cold.durationMs,
    warmDurationMs: warm.durationMs,
    boxCount: selection.boxCount,
    resolvedCount: 1
  }
}

async function resolveSourceRangeForHit(
  sidecar,
  fixture,
  source,
  sourceRevision,
  mainFilePath,
  hit,
  workspaceMode
) {
  const response = await sidecar.run({
    workspace: createWorkspace(fixture, source, sourceRevision, workspaceMode),
    query: {
      kind: 'resolveSourceRangeForHit',
      hit,
      mode: 'exact',
      allowedFilePaths: [mainFilePath]
    }
  })
  return {
    durationMs: response.durationMs,
    range: response.result.range
  }
}

async function standaloneCopyCandidate(
  sidecar,
  fixture,
  source,
  sourceRevision,
  mainFilePath,
  startOffset,
  endOffset,
  workspaceMode
) {
  const startByteOffset = utf16OffsetToUtf8Offset(source, startOffset)
  const endByteOffset = utf16OffsetToUtf8Offset(source, endOffset)
  const response = await sidecar.run({
    workspace: createWorkspace(fixture, source, sourceRevision, workspaceMode),
    query: {
      kind: 'standaloneCopyCandidateForSourceRange',
      filePath: mainFilePath,
      startOffset: startByteOffset,
      endOffset: endByteOffset
    }
  })
  const candidate = response.result.standaloneCopyCandidate
  if (
    !candidate ||
    candidate.filePath !== mainFilePath ||
    candidate.start?.offset > startByteOffset ||
    candidate.end?.offset < endByteOffset ||
    (
      candidate.start?.offset === startByteOffset &&
      candidate.end?.offset === endByteOffset
    )
  ) {
    throw new Error(`Sidecar returned an invalid standalone copy candidate for ${fixture.id}`)
  }
  return { durationMs: response.durationMs, candidateCount: 1 }
}

async function sourceSelectionLadder(
  sidecar,
  fixture,
  source,
  sourceRevision,
  mainFilePath,
  offset,
  workspaceMode
) {
  const response = await sidecar.run({
    workspace: createWorkspace(fixture, source, sourceRevision, workspaceMode),
    query: {
      kind: 'selectionLadderForSourceRange',
      filePath: mainFilePath,
      startOffset: offset,
      endOffset: offset
    }
  })
  if (!Array.isArray(response.result.ranges)) {
    throw new Error(`Sidecar returned invalid selection ladder ranges for ${fixture.id}`)
  }
  return {
    durationMs: response.durationMs,
    rangeCount: response.result.ranges.length
  }
}

async function documentPrefixRange(
  sidecar,
  fixture,
  source,
  sourceRevision,
  mainFilePath,
  workspaceMode
) {
  const response = await sidecar.run({
    workspace: createWorkspace(fixture, source, sourceRevision, workspaceMode),
    query: {
      kind: 'documentPrefixRange',
      filePath: mainFilePath
    }
  })
  return { durationMs: response.durationMs }
}

async function documentContext(
  sidecar,
  fixture,
  source,
  sourceRevision,
  mainFilePath,
  startOffset,
  endOffset,
  includeStructuralActions,
  workspaceMode
) {
  const response = await sidecar.run({
    workspace: createWorkspace(fixture, source, sourceRevision, workspaceMode),
    query: {
      kind: 'inspectDocumentContext',
      filePath: mainFilePath,
      startOffset,
      endOffset,
      includeStructuralActions
    }
  })
  return { durationMs: response.durationMs }
}

function createWorkspace(fixture, activeSource, sourceRevision, workspaceMode) {
  const virtualRootPath = '/workspace'
  const diskRootPath = fixture.workspaceRoot ?? dirname(fixture.path)
  const mainRelativePath = relative(diskRootPath, fixture.path).split(sep).join(posix.sep)
  const rootPath = workspaceMode === 'filesystem' ? diskRootPath : virtualRootPath
  const mainFilePath = workspaceMode === 'filesystem'
    ? fixture.path
    : `${virtualRootPath}/${mainRelativePath}`
  const files = fixture.workspaceRoot && workspaceMode === 'memory'
    ? listTypstFiles(diskRootPath).map((path) => ({
        path: `${virtualRootPath}/${relative(diskRootPath, path).split(sep).join(posix.sep)}`,
        contents: path === fixture.path ? activeSource : readFileSync(path, 'utf8')
      }))
    : [{ path: mainFilePath, contents: activeSource }]

  return {
    rootPath,
    mainFilePath,
    allowWorkspaceDisk: workspaceMode === 'filesystem',
    ...(workspaceMode === 'filesystem'
      ? { diskRevision: `benchmark:${fixture.sourceSha256}` }
      : {}),
    sourceRevision,
    files,
    resources: []
  }
}

function listTypstFiles(rootPath) {
  const files = []
  const pendingDirectories = [rootPath]
  while (pendingDirectories.length > 0) {
    const currentPath = pendingDirectories.pop()
    for (const entry of readdirSync(currentPath)) {
      if (entry === '.git' || entry === 'node_modules' || entry === 'target') continue
      const entryPath = resolve(currentPath, entry)
      const stats = statSync(entryPath)
      if (stats.isDirectory()) pendingDirectories.push(entryPath)
      else if (stats.isFile() && entryPath.endsWith('.typ')) files.push(entryPath)
    }
  }
  return files.sort()
}

function createSidecar() {
  const child = spawn(sidecarProcess.command, sidecarProcess.args, {
    cwd: repoRootPath,
    stdio: ['pipe', 'pipe', 'pipe']
  })
  let stdoutBuffer = ''
  let stderr = ''
  let closed = false
  let nextRequestId = 1
  const pendingRequests = new Map()

  child.stdout.setEncoding('utf8')
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', (chunk) => {
    stderr += chunk
  })
  child.stdout.on('data', (chunk) => {
    stdoutBuffer += chunk
    for (;;) {
      const lineEnd = stdoutBuffer.indexOf('\n')
      if (lineEnd < 0) break
      const line = stdoutBuffer.slice(0, lineEnd)
      stdoutBuffer = stdoutBuffer.slice(lineEnd + 1)
      if (!line.trim()) continue
      settleRequest(JSON.parse(line), Buffer.byteLength(line, 'utf8'))
    }
  })
  child.on('error', failAll)
  child.on('close', (code, signal) => {
    closed = true
    if (pendingRequests.size === 0) return
    failAll(new Error(
      `Tinymist sidecar exited with code ${code ?? 'null'} and signal ` +
      `${signal ?? 'null'}\n${stderr.trim()}`
    ))
  })

  function settleRequest(response, responseBytes) {
    const pending = pendingRequests.get(response.id)
    if (!pending) return
    pendingRequests.delete(response.id)
    if (response.error) pending.reject(new Error(response.error))
    else pending.resolve(response.result, responseBytes)
  }

  function failAll(error) {
    closed = true
    for (const pending of pendingRequests.values()) pending.reject(error)
    pendingRequests.clear()
  }

  function run({ workspace, query }) {
    if (closed || child.stdin.destroyed) {
      return Promise.reject(new Error('Tinymist sidecar is not running'))
    }
    const id = nextRequestId
    nextRequestId += 1
    const serialized = `${JSON.stringify({ id, workspace, query })}\n`
    const startedAt = performance.now()
    return new Promise((resolve, reject) => {
      pendingRequests.set(id, {
        resolve: (result, responseBytes) => resolve({
          result,
          durationMs: performance.now() - startedAt,
          requestBytes: Buffer.byteLength(serialized, 'utf8'),
          responseBytes
        }),
        reject
      })
      child.stdin.write(serialized, (error) => {
        if (!error) return
        pendingRequests.delete(id)
        reject(error)
      })
    })
  }

  async function dispose() {
    if (closed) return
    closed = true
    child.stdin.end()
    child.kill()
    await new Promise((resolveDispose) => {
      if (child.exitCode !== null || child.signalCode !== null) {
        resolveDispose()
        return
      }
      child.once('close', resolveDispose)
    })
  }

  return { run, dispose }
}

function resolveSidecarProcess(selectedProfile) {
  const explicitPath = process.env.TYLINA_TINYMIST_SIDECAR?.trim()
  const executableName = process.platform === 'win32'
    ? 'tylina-tinymist.exe'
    : 'tylina-tinymist'
  const defaultPath = resolve(
    repoRootPath,
    'target',
    selectedProfile,
    executableName
  )
  const path = explicitPath || defaultPath
  if (!existsSync(path)) {
    const buildProfileFlag = selectedProfile === 'release' ? ' --release' : ''
    throw new Error(
      `Missing ${selectedProfile} sidecar at ${path}. ` +
      `Build it before benchmarking with cargo build --locked${buildProfileFlag} ` +
      '-p tylina-tinymist.'
    )
  }
  return { command: path, args: ['--serve'] }
}

function printHumanResult(result) {
  console.log(`\n${result.fixtureName} (${result.fixture}, ${result.workspaceMode})`)
  console.log(`source=${result.sourceBytes} bytes, samples=${result.samples}`)
  for (const [name, summary] of Object.entries(result.metrics)) {
    if (summary.unit === 'ms') {
      console.log(`${name}: ${formatDurationSummary(summary)}`)
    }
  }
  console.log(
    `mappedPositions: p50=${result.metrics.mappedPositions.p50}, ` +
    `p95=${result.metrics.mappedPositions.p95}`
  )
  console.log(
    `selectionBoxes: p50=${result.metrics.selectionBoxes.p50}, ` +
    `p95=${result.metrics.selectionBoxes.p95}`
  )
  console.log(
    `selectionLadderRanges: p50=${result.metrics.selectionLadderRanges.p50}, ` +
    `p95=${result.metrics.selectionLadderRanges.p95}`
  )
}

function insertAt(source, offset, text) {
  return `${source.slice(0, offset)}${text}${source.slice(offset)}`
}

function insertedOffset(offset, insertionOffset, insertedLength) {
  return offset >= insertionOffset ? offset + insertedLength : offset
}

function utf16OffsetToUtf8Offset(source, offset) {
  return Buffer.byteLength(source.slice(0, offset), 'utf8')
}

function parseCommaSeparated(value) {
  return value
    ?.split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
}

function parseWorkspaceModes(value) {
  const modes = parseCommaSeparated(value) ?? ['memory', 'filesystem']
  const supported = new Set(['memory', 'filesystem'])
  if (
    modes.length === 0 ||
    new Set(modes).size !== modes.length ||
    modes.some((mode) => !supported.has(mode))
  ) {
    throw new Error(
      'Sidecar benchmark workspace modes must be unique memory/filesystem values'
    )
  }
  return modes
}
