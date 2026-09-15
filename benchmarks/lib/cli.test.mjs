import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { test } from 'node:test'

import {
  formatBenchmarkHelp,
  parseBenchmarkArguments
} from './cli.mjs'

test('parses a focused Electron trace configuration', () => {
  assert.deepEqual(
    parseBenchmarkArguments([
      '--',
      '--suites=electron',
      '--fixtures=paper,touying',
      '--samples=8',
      '--electron-mode=dev',
      '--trace-dir=.benchmarks/custom-traces'
    ]),
    {
      help: false,
      suites: ['electron'],
      fixtureIds: ['paper', 'touying'],
      samples: '8',
      profile: 'release',
      outputPath: undefined,
      update: false,
      agentEdit: false,
      lens: false,
      lensKind: 'code',
      trace: true,
      traceDirectory: '.benchmarks/custom-traces',
      electronMode: 'dev',
      workspaceModes: undefined
    }
  )
})

test('parses the focused Agent edit comparison', () => {
  const options = parseBenchmarkArguments([
    '--suites=electron',
    '--agent-edit',
    '--fixtures=small',
    '--samples=10'
  ])
  assert.equal(options.agentEdit, true)
  assert.deepEqual(options.suites, ['electron'])
  assert.deepEqual(options.fixtureIds, ['small'])
  assert.equal(options.samples, '10')
})

test('parses the focused Source Lens lifecycle benchmark', () => {
  const options = parseBenchmarkArguments([
    '--suites=electron',
    '--lens',
    '--fixtures=small',
    '--samples=5'
  ])
  assert.equal(options.lens, true)
  assert.deepEqual(options.suites, ['electron'])
  assert.deepEqual(options.fixtureIds, ['small'])
  assert.equal(options.samples, '5')
  assert.equal(options.lensKind, 'code')
})

test('parses the Typst math Source Lens lifecycle benchmark', () => {
  const options = parseBenchmarkArguments([
    '--suites=electron',
    '--lens',
    '--lens-kind=math'
  ])
  assert.equal(options.lensKind, 'math')
})

test('rejects unknown, missing-value, duplicate, and unsupported options', () => {
  assert.throws(
    () => parseBenchmarkArguments(['--wat']),
    /Unknown benchmark option/u
  )
  assert.throws(
    () => parseBenchmarkArguments(['--samples']),
    /requires a value/u
  )
  assert.throws(
    () => parseBenchmarkArguments(['--fixtures=paper,paper']),
    /must not contain duplicates/u
  )
  assert.throws(
    () => parseBenchmarkArguments(['--workspace-modes=memory,remote']),
    /unsupported values: remote/u
  )
  assert.throws(
    () => parseBenchmarkArguments(['--agent-edit']),
    /requires the electron suite/u
  )
  assert.throws(
    () => parseBenchmarkArguments(['--lens']),
    /requires the electron suite/u
  )
  assert.throws(
    () => parseBenchmarkArguments(['--lens-kind=math']),
    /requires --lens/u
  )
  assert.throws(
    () => parseBenchmarkArguments([
      '--suites=electron',
      '--lens',
      '--lens-kind=latex'
    ]),
    /must be code or math/u
  )
  assert.throws(
    () => parseBenchmarkArguments([
      '--suites=electron',
      '--agent-edit',
      '--lens'
    ]),
    /cannot be combined/u
  )
})

test('formats discoverable help without starting a benchmark suite', () => {
  const formatted = formatBenchmarkHelp({ fixtureIds: ['small', 'paper'] })
  assert.match(formatted, /--suites=LIST/u)
  assert.match(formatted, /--agent-edit/u)
  assert.match(formatted, /--lens/u)
  assert.match(formatted, /available: small, paper/u)

  const output = execFileSync(
    process.execPath,
    ['benchmarks/run.mjs', '--help'],
    {
      cwd: new URL('../..', import.meta.url),
      encoding: 'utf8'
    }
  )
  assert.match(output, /Tylina performance benchmark runner/u)
  assert.doesNotMatch(output, /\[sidecar\]/u)
})
