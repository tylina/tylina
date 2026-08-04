import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { basename, isAbsolute, resolve } from 'node:path'

const repoRootPath = resolve(import.meta.dirname, '../..')
const catalogPath = resolve(repoRootPath, 'benchmarks/fixtures.json')
const compileInputVariants = new Set([
  'canonical',
  'source-lens',
  'source-composition',
  'node-drag',
  'document-composition',
  'inline-markup-source',
  'document-anchor',
  'external-edit-transition'
])

export function readBenchmarkCatalog({
  fixtureIds,
  externalFixturePath,
  externalFixtureName,
  externalEditMarker,
  externalSemanticHitStartMarker,
  externalSemanticHitEndMarker,
  externalWorkspaceRoot,
  externalProjectRoot
} = {}) {
  if (externalFixturePath) {
    if (!externalEditMarker) {
      throw new Error('An external benchmark fixture requires an explicit edit marker')
    }
    if (
      Boolean(externalSemanticHitStartMarker) !==
      Boolean(externalSemanticHitEndMarker)
    ) {
      throw new Error('An external semantic hit requires both range markers')
    }
    const path = resolve(externalFixturePath)
    return [{
      id: 'external',
      name: externalFixtureName ?? (basename(path) || 'External fixture'),
      path,
      editMarker: externalEditMarker,
      ...(externalSemanticHitStartMarker && externalSemanticHitEndMarker
        ? {
            semanticHitStartMarker: externalSemanticHitStartMarker,
            semanticHitEndMarker: externalSemanticHitEndMarker
          }
        : {}),
      minimumPages: 1,
      mappingKind: 'unspecified',
      workspaceRoot: externalWorkspaceRoot ? resolve(externalWorkspaceRoot) : undefined,
      workspaceProjectRoot: externalProjectRoot ? resolve(externalProjectRoot) : undefined
    }]
  }

  const catalog = JSON.parse(readFileSync(catalogPath, 'utf8'))
  validateCatalog(catalog)
  if (!fixtureIds || fixtureIds.length === 0) {
    return catalog
  }

  const requested = new Set(fixtureIds)
  const fixtures = catalog.filter((fixture) => requested.has(fixture.id))
  const missing = [...requested].filter(
    (fixtureId) => !fixtures.some((fixture) => fixture.id === fixtureId)
  )
  if (missing.length > 0) {
    throw new Error(`Unknown benchmark fixtures: ${missing.join(', ')}`)
  }
  return fixtures
}

export function loadBenchmarkFixture(fixture) {
  const path = isAbsolute(fixture.path)
    ? fixture.path
    : resolve(repoRootPath, fixture.path)
  const source = readFileSync(path, 'utf8')
  const firstMarkerOffset = source.indexOf(fixture.editMarker)
  const secondMarkerOffset = source.indexOf(fixture.editMarker, firstMarkerOffset + 1)
  if (firstMarkerOffset < 0) {
    throw new Error(`${fixture.id} is missing its edit marker: ${fixture.editMarker}`)
  }
  if (secondMarkerOffset >= 0) {
    throw new Error(`${fixture.id} contains its edit marker more than once`)
  }
  const selectionStressOffset = fixture.selectionStressMarker === undefined
    ? undefined
    : uniqueMarkerOffset(source, fixture.id, 'selection stress', fixture.selectionStressMarker)
  const semanticHitStartOffset = fixture.semanticHitStartMarker === undefined
    ? undefined
    : uniqueMarkerOffset(source, fixture.id, 'semantic hit start', fixture.semanticHitStartMarker)
  const semanticHitEndOffset = fixture.semanticHitEndMarker === undefined
    ? undefined
    : uniqueMarkerOffset(source, fixture.id, 'semantic hit end', fixture.semanticHitEndMarker)
  if (
    semanticHitStartOffset !== undefined &&
    semanticHitEndOffset !== undefined &&
    semanticHitStartOffset >= semanticHitEndOffset
  ) {
    throw new Error(`${fixture.id} has an invalid semantic hit range`)
  }
  const standaloneCopyOffset = fixture.standaloneCopyMarker === undefined
    ? undefined
    : uniqueMarkerOffset(source, fixture.id, 'standalone copy', fixture.standaloneCopyMarker)
  const semanticInteractionTargets = (fixture.semanticInteractionTargets ?? []).map((target) => {
    const startOffset = uniqueMarkerOffset(
      source,
      fixture.id,
      `${target.id} semantic interaction start`,
      target.startMarker
    )
    const endOffset = uniqueMarkerOffset(
      source,
      fixture.id,
      `${target.id} semantic interaction end`,
      target.endMarker
    )
    if (startOffset >= endOffset) {
      throw new Error(`${fixture.id} has an invalid ${target.id} semantic interaction range`)
    }
    return { ...target, startOffset, endOffset }
  })
  const documentCopyTargets = (fixture.documentCopyTargets ?? []).map((target) => {
    const startOffset = uniqueMarkerOffset(
      source,
      fixture.id,
      `${target.id} Document copy start`,
      target.startMarker
    )
    const endOffset = uniqueMarkerOffset(
      source,
      fixture.id,
      `${target.id} Document copy end`,
      target.endMarker
    ) + target.endMarker.length
    if (startOffset >= endOffset) {
      throw new Error(`${fixture.id} has an invalid ${target.id} Document copy range`)
    }
    return { ...target, startOffset, endOffset }
  })
  const selectionLadder = fixture.selectionLadder === undefined
    ? undefined
    : loadSelectionLadder(source, fixture.id, fixture.selectionLadder)

  return {
    ...fixture,
    path,
    source,
    editOffset: firstMarkerOffset,
    selectionStressOffset,
    semanticHitStartOffset,
    semanticHitEndOffset,
    semanticInteractionTargets,
    standaloneCopyOffset,
    documentCopyTargets,
    selectionLadder,
    sourceBytes: Buffer.byteLength(source, 'utf8'),
    sourceSha256: createHash('sha256').update(source).digest('hex')
  }
}

export function getBenchmarkRepoRootPath() {
  return repoRootPath
}

function validateCatalog(catalog) {
  if (!Array.isArray(catalog) || catalog.length === 0) {
    throw new Error('Benchmark fixture catalog must be a non-empty array')
  }

  const ids = new Set()
  for (const fixture of catalog) {
    if (
      !fixture ||
      typeof fixture.id !== 'string' ||
      typeof fixture.name !== 'string' ||
      typeof fixture.path !== 'string' ||
      typeof fixture.editMarker !== 'string' ||
      (
        fixture.selectionStressMarker !== undefined &&
        typeof fixture.selectionStressMarker !== 'string'
      ) ||
      (
        (fixture.semanticHitStartMarker === undefined) !==
        (fixture.semanticHitEndMarker === undefined)
      ) ||
      (
        fixture.semanticHitStartMarker !== undefined &&
        (
          typeof fixture.semanticHitStartMarker !== 'string' ||
          typeof fixture.semanticHitEndMarker !== 'string'
        )
      ) ||
      (
        fixture.standaloneCopyMarker !== undefined &&
        typeof fixture.standaloneCopyMarker !== 'string'
      ) ||
      !validSemanticInteractionTargets(fixture.semanticInteractionTargets) ||
      !validDocumentCopyTargets(fixture.documentCopyTargets) ||
      !validSelectionLadder(fixture.selectionLadder) ||
      (
        (fixture.customTableCellMarker === undefined) !==
        (fixture.customTableCellReplacement === undefined)
      ) ||
      (
        fixture.customTableCellMarker !== undefined &&
        (
          typeof fixture.customTableCellMarker !== 'string' ||
          fixture.customTableCellMarker.length === 0 ||
          typeof fixture.customTableCellReplacement !== 'string' ||
          fixture.customTableCellMarker === fixture.customTableCellReplacement
        )
      ) ||
      (
        fixture.customTablePreservedMarkers !== undefined &&
        (
          fixture.customTableCellMarker === undefined ||
          !Array.isArray(fixture.customTablePreservedMarkers) ||
          fixture.customTablePreservedMarkers.length === 0 ||
          fixture.customTablePreservedMarkers.some((marker) =>
            typeof marker !== 'string' || marker.length === 0
          )
        )
      ) ||
      (
        fixture.customTableCellMarker !== undefined &&
        (
          typeof fixture.customTableExpandedColumnsMarker !== 'string' ||
          fixture.customTableExpandedColumnsMarker.length === 0
        )
      ) ||
      (
        fixture.customTableCellMarker === undefined &&
        fixture.customTableExpandedColumnsMarker !== undefined
      ) ||
      (
        (fixture.customTableReplacementStartMarker === undefined) !==
        (fixture.customTableReplacementEndMarker === undefined)
      ) ||
      (
        fixture.customTableReplacementStartMarker !== undefined &&
        (
          typeof fixture.customTableReplacementStartMarker !== 'string' ||
          fixture.customTableReplacementStartMarker.length === 0 ||
          typeof fixture.customTableReplacementEndMarker !== 'string' ||
          fixture.customTableReplacementEndMarker.length === 0
        )
      ) ||
      (
        fixture.customTableCaptionEditable !== undefined &&
        typeof fixture.customTableCaptionEditable !== 'boolean'
      ) ||
      (
        fixture.expectedCompileInputVariant !== undefined &&
        !compileInputVariants.has(fixture.expectedCompileInputVariant)
      ) ||
      !Number.isInteger(fixture.minimumPages) ||
      typeof fixture.mappingKind !== 'string'
    ) {
      throw new Error('Benchmark fixture catalog contains an invalid entry')
    }
    if (ids.has(fixture.id)) {
      throw new Error(`Benchmark fixture catalog contains duplicate id: ${fixture.id}`)
    }
    ids.add(fixture.id)
  }
}

function validSelectionLadder(ladder) {
  if (ladder === undefined) return true
  if (
    !ladder ||
    typeof ladder.marker !== 'string' ||
    ladder.marker.length === 0 ||
    !Array.isArray(ladder.ranges) ||
    ladder.ranges.length === 0
  ) {
    return false
  }
  return ladder.ranges.every((range) => {
    if (!range) return false
    if (range.file === true) {
      return Object.keys(range).length === 1
    }
    return (
      range.file === undefined &&
      typeof range.startMarker === 'string' &&
      range.startMarker.length > 0 &&
      typeof range.endMarker === 'string' &&
      range.endMarker.length > 0
    )
  })
}

function loadSelectionLadder(source, fixtureId, ladder) {
  const markerOffset = uniqueMarkerOffset(
    source,
    fixtureId,
    'selection ladder caret',
    ladder.marker
  )
  const ranges = ladder.ranges.map((range, index) => {
    if (range.file === true) {
      return { startOffset: 0, endOffset: source.length }
    }
    const startOffset = uniqueMarkerOffset(
      source,
      fixtureId,
      `selection ladder ${index + 1} start`,
      range.startMarker
    )
    const endOffset = uniqueMarkerOffset(
      source,
      fixtureId,
      `selection ladder ${index + 1} end`,
      range.endMarker
    )
    if (startOffset >= endOffset) {
      throw new Error(
        `${fixtureId} has an invalid selection ladder range at ${index + 1}`
      )
    }
    return { startOffset, endOffset }
  })
  return {
    markerOffset,
    markerLength: ladder.marker.length,
    ranges
  }
}

function validSemanticInteractionTargets(targets) {
  if (targets === undefined) return true
  if (!Array.isArray(targets)) return false
  const ids = new Set()
  const memoryCheckpoints = new Set()
  for (const target of targets) {
    if (
      !target ||
      typeof target.id !== 'string' ||
      target.id.length === 0 ||
      typeof target.startMarker !== 'string' ||
      typeof target.endMarker !== 'string' ||
      (
        target.repeatCount !== undefined &&
        (
          !Number.isInteger(target.repeatCount) ||
          target.repeatCount < 1 ||
          target.repeatCount > 10
        )
      ) ||
      (
        target.memoryCheckpoint !== undefined &&
        (
          typeof target.memoryCheckpoint !== 'string' ||
          !/^[A-Za-z][A-Za-z0-9]*$/u.test(target.memoryCheckpoint) ||
          memoryCheckpoints.has(target.memoryCheckpoint)
        )
      ) ||
      ids.has(target.id)
    ) {
      return false
    }
    ids.add(target.id)
    if (target.memoryCheckpoint) {
      memoryCheckpoints.add(target.memoryCheckpoint)
    }
  }
  return true
}

function validDocumentCopyTargets(targets) {
  if (targets === undefined) return true
  if (!Array.isArray(targets)) return false
  const ids = new Set()
  for (const target of targets) {
    if (
      !target ||
      typeof target.id !== 'string' ||
      target.id.length === 0 ||
      ids.has(target.id) ||
      typeof target.startMarker !== 'string' ||
      target.startMarker.length === 0 ||
      typeof target.endMarker !== 'string' ||
      target.endMarker.length === 0
    ) {
      return false
    }
    ids.add(target.id)
  }
  return true
}

function uniqueMarkerOffset(source, fixtureId, label, marker) {
  const firstOffset = source.indexOf(marker)
  if (firstOffset < 0) {
    throw new Error(`${fixtureId} is missing its ${label} marker: ${marker}`)
  }
  if (source.indexOf(marker, firstOffset + 1) >= 0) {
    throw new Error(`${fixtureId} contains its ${label} marker more than once`)
  }
  return firstOffset
}
