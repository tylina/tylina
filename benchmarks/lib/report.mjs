import { execFileSync } from 'node:child_process'
import { cpus, freemem, platform, release, totalmem } from 'node:os'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'

import { getBenchmarkRepoRootPath } from './catalog.mjs'
import { roundMetric } from './statistics.mjs'

export const BENCHMARK_RESULT_PREFIX = 'TYLINA_BENCHMARK_RESULT '
export const BENCHMARK_REPORT_SCHEMA_VERSION = 1

export function createBenchmarkReport({
  suites,
  fixtureIds,
  sampleCount,
  profile,
  agentEdit = false,
  lens = false,
  trace = false,
  startedAt,
  results
}) {
  return {
    schemaVersion: BENCHMARK_REPORT_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    durationMs: Date.now() - startedAt,
    source: readGitSourceMetadata(),
    environment: readEnvironmentMetadata(),
    configuration: {
      suites,
      fixtureIds,
      sampleCount,
      profile,
      agentEdit,
      lens,
      trace
    },
    results
  }
}

export function readBenchmarkResultLine(line) {
  const markerIndex = line.indexOf(BENCHMARK_RESULT_PREFIX)
  if (markerIndex < 0) return null
  const payload = line.slice(markerIndex + BENCHMARK_RESULT_PREFIX.length).trim()
  return JSON.parse(payload)
}

export function resolveBenchmarkReportPath({ outputPath, update, profile }) {
  const repoRootPath = getBenchmarkRepoRootPath()
  if (outputPath) return resolve(outputPath)
  if (update) {
    return resolve(
      repoRootPath,
      'benchmarks/results',
      `${platform()}-${process.arch}-${profile}.json`
    )
  }
  return resolve(repoRootPath, '.benchmarks', 'current.json')
}

export function readBenchmarkReportIfPresent(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch (error) {
    if (error?.code === 'ENOENT') return null
    throw error
  }
}

export function writeBenchmarkReport(path, report) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, `${JSON.stringify(report, null, 2)}\n`)
}

export function formatBenchmarkComparison(currentReport, baselineReport) {
  if (!baselineReport) return []
  if (baselineReport.schemaVersion !== currentReport.schemaVersion) {
    return ['baseline schema differs; skipping comparison']
  }
  if (currentReport.configuration?.trace || baselineReport.configuration?.trace) {
    return ['trace capture changes timing; skipping comparison']
  }

  const baselineResults = new Map(
    baselineReport.results.map((result) => [createResultIdentity(result), result])
  )
  const lines = []
  for (const current of currentReport.results) {
    const baseline = baselineResults.get(createResultIdentity(current))
    if (!baseline || baseline.sourceSha256 !== current.sourceSha256) continue
    for (const [metricName, summary] of Object.entries(current.metrics ?? {})) {
      const baselineSummary = baseline.metrics?.[metricName]
      if (!isDurationSummary(summary) || !isDurationSummary(baselineSummary)) continue
      lines.push(
        `${current.suite}/${current.fixture}/${metricName}: ` +
        `p50 ${formatDelta(summary.p50, baselineSummary.p50)}, ` +
        `p95 ${formatDelta(summary.p95, baselineSummary.p95)}`
      )
    }
  }
  return lines
}

export function formatReportPath(path) {
  const repoRootPath = getBenchmarkRepoRootPath()
  const relativePath = relative(repoRootPath, path)
  return relativePath.startsWith('..') ? path : relativePath
}

function createResultIdentity(result) {
  return [
    result.suite,
    result.fixture,
    result.variant ?? '',
    result.profile ?? ''
  ].join(':')
}

function isDurationSummary(value) {
  return Boolean(
    value &&
    value.unit === 'ms' &&
    Number.isFinite(value.p50) &&
    Number.isFinite(value.p95)
  )
}

function formatDelta(current, baseline) {
  if (baseline === 0) return 'n/a'
  const ratio = ((current - baseline) / baseline) * 100
  const sign = ratio > 0 ? '+' : ''
  return `${sign}${roundMetric(ratio).toFixed(1)}%`
}

function readGitSourceMetadata() {
  const repoRootPath = getBenchmarkRepoRootPath()
  return {
    commit: runGit(['rev-parse', 'HEAD'], repoRootPath),
    branch: runGit(['branch', '--show-current'], repoRootPath),
    dirty: runGit(['status', '--porcelain'], repoRootPath).length > 0
  }
}

function runGit(args, cwd) {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim()
  } catch {
    return 'unknown'
  }
}

function readEnvironmentMetadata() {
  const cpuInfo = cpus()
  return {
    platform: platform(),
    architecture: process.arch,
    osRelease: release(),
    logicalCpuCount: cpuInfo.length,
    cpuModel: cpuInfo[0]?.model ?? 'unknown',
    totalMemoryBytes: totalmem(),
    freeMemoryBytesAtStart: freemem(),
    node: process.version,
    versions: {
      v8: process.versions.v8,
      uv: process.versions.uv
    }
  }
}
