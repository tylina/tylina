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
  externalWorkspaceRoot,
  externalProjectRoot
} = {}) {
  if (externalFixturePath) {
    if (!externalEditMarker) {
      throw new Error('An external benchmark fixture requires an explicit edit marker')
    }
    const path = resolve(externalFixturePath)
    return [{
      id: 'external',
      name: externalFixtureName ?? (basename(path) || 'External fixture'),
      path,
      editMarker: externalEditMarker,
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

  return {
    ...fixture,
    path,
    source,
    editOffset: firstMarkerOffset,
    selectionStressOffset,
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
