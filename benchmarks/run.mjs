#!/usr/bin/env node
import { resolve } from 'node:path'

import crossSpawn from 'cross-spawn'

import {
  formatBenchmarkHelp,
  parseBenchmarkArguments
} from './lib/cli.mjs'
import { readBenchmarkCatalog } from './lib/catalog.mjs'
import {
  createBenchmarkReport,
  formatBenchmarkComparison,
  formatReportPath,
  readBenchmarkReportIfPresent,
  resolveBenchmarkReportPath,
  writeBenchmarkReport
} from './lib/report.mjs'
import { parseSampleCount } from './lib/statistics.mjs'
import { createBenchmarkSuiteOutputParser } from './lib/suite-output.mjs'
import { createBenchmarkSuiteCommand } from './lib/suite-command.mjs'

const options = parseBenchmarkArguments(process.argv.slice(2))
if (options.help) {
  const fixtureIds = readBenchmarkCatalog().map((fixture) => fixture.id)
  console.log(formatBenchmarkHelp({ fixtureIds }))
  process.exit(0)
}
if (options.trace && !options.suites.includes('electron')) {
  throw new Error('Benchmark tracing requires the electron suite')
}
const sampleCount = parseSampleCount(options.samples)
const catalog = readBenchmarkCatalog({ fixtureIds: options.fixtureIds })
const fixtureIds = catalog.map((fixture) => fixture.id)
const reportPath = resolveBenchmarkReportPath({
  outputPath: options.outputPath,
  update: options.update,
  profile: options.profile
})
const previousReport = readBenchmarkReportIfPresent(reportPath)
const startedAt = Date.now()
const results = []

for (const suite of options.suites) {
  const command = createBenchmarkSuiteCommand(suite)
  console.log(`\n[${suite}] ${command.command} ${command.args.join(' ')}`)
  results.push(...await runSuite(command, {
    TYLINA_BENCH_SAMPLES: String(sampleCount),
    TYLINA_BENCH_FIXTURES: fixtureIds.join(','),
    TYLINA_BENCH_PROFILE: options.profile,
    TYLINA_BENCH_ELECTRON_MODE: options.electronMode,
    ...(options.agentEdit ? { TYLINA_BENCH_AGENT_EDIT: '1' } : {}),
    ...(options.lens ? { TYLINA_BENCH_LENS: '1' } : {}),
    ...(options.lens ? { TYLINA_BENCH_LENS_KIND: options.lensKind } : {}),
    ...(options.workspaceModes
      ? { TYLINA_BENCH_WORKSPACE_MODES: options.workspaceModes.join(',') }
      : {}),
    ...(options.trace
      ? {
          TYLINA_BENCH_TRACE_DIR: resolve(
            options.traceDirectory ?? '.benchmarks/traces'
          )
        }
      : {})
  }))
}

const report = createBenchmarkReport({
  suites: options.suites,
  fixtureIds,
  sampleCount,
  profile: options.profile,
  agentEdit: options.agentEdit,
  lens: options.lens,
  trace: options.trace,
  startedAt,
  results
})
writeBenchmarkReport(reportPath, report)

console.log(`\nreport: ${formatReportPath(reportPath)}`)
for (const line of formatBenchmarkComparison(report, previousReport)) {
  console.log(`compare: ${line}`)
}
if (options.update) {
  console.log('baseline updated explicitly; benchmark reports are diagnostic, not CI pass/fail gates')
}

function runSuite({ command, args }, extraEnv) {
  return new Promise((resolve, reject) => {
    const child = crossSpawn(command, args, {
      cwd: process.cwd(),
      env: {
        ...process.env,
        ...extraEnv,
        TYLINA_RENDER_BENCHMARK: '1'
      },
      stdio: ['ignore', 'pipe', 'inherit']
    })
    const results = []
    const output = createBenchmarkSuiteOutputParser({
      onOutput: (chunk) => process.stdout.write(chunk),
      onResult: (result) => results.push(result)
    })

    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      output.push(chunk)
    })
    child.on('error', reject)
    child.on('close', (code, signal) => {
      output.finish()
      if (code !== 0) {
        reject(new Error(
          `Benchmark suite exited with code ${code ?? 'null'} and signal ${signal ?? 'null'}`
        ))
        return
      }
      if (results.length === 0) {
        reject(new Error('Benchmark suite did not emit any structured results'))
        return
      }
      resolve(results)
    })
  })
}
