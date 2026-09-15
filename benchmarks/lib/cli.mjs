const SUITES = new Set(['sidecar', 'renderer', 'electron'])
const PROFILES = new Set(['release', 'debug'])
const ELECTRON_MODES = new Set(['preview', 'dev'])
const LENS_KINDS = new Set(['code', 'math'])
const WORKSPACE_MODES = new Set(['memory', 'filesystem'])
const FLAG_OPTIONS = new Set(['agent-edit', 'help', 'lens', 'update', 'trace'])
const VALUE_OPTIONS = new Set([
  'suites',
  'fixtures',
  'samples',
  'profile',
  'output',
  'trace-dir',
  'electron-mode',
  'lens-kind',
  'workspace-modes'
])

export function parseBenchmarkArguments(args) {
  const values = new Map()
  const flags = new Set()
  for (const argument of args) {
    if (argument === '--') continue
    if (!argument.startsWith('--')) {
      throw new Error(`Unexpected benchmark argument: ${argument}`)
    }
    const separator = argument.indexOf('=')
    if (separator < 0) {
      const name = argument.slice(2)
      if (!FLAG_OPTIONS.has(name)) {
        if (VALUE_OPTIONS.has(name)) {
          throw new Error(`Benchmark option --${name} requires a value`)
        }
        throw new Error(`Unknown benchmark option: --${name}`)
      }
      if (flags.has(name)) {
        throw new Error(`Duplicate benchmark option: --${name}`)
      }
      flags.add(name)
      continue
    }

    const name = argument.slice(2, separator)
    const value = argument.slice(separator + 1)
    if (!VALUE_OPTIONS.has(name)) {
      if (FLAG_OPTIONS.has(name)) {
        throw new Error(`Benchmark option --${name} does not accept a value`)
      }
      throw new Error(`Unknown benchmark option: --${name}`)
    }
    if (values.has(name)) {
      throw new Error(`Duplicate benchmark option: --${name}`)
    }
    if (value.length === 0) {
      throw new Error(`Benchmark option --${name} requires a non-empty value`)
    }
    values.set(name, value)
  }

  const suites = parseUniqueList(values.get('suites') ?? 'sidecar,renderer', 'suite')
  validateMembers(suites, SUITES, 'Benchmark suites')
  const fixtureIds = values.has('fixtures')
    ? parseUniqueList(values.get('fixtures'), 'fixture')
    : undefined
  const workspaceModes = values.has('workspace-modes')
    ? parseUniqueList(values.get('workspace-modes'), 'workspace mode')
    : undefined
  if (workspaceModes) {
    validateMembers(workspaceModes, WORKSPACE_MODES, 'Sidecar workspace modes')
  }

  const profile = values.get('profile') ?? 'release'
  if (!PROFILES.has(profile)) {
    throw new Error('Benchmark profile must be release or debug')
  }
  const electronMode = values.get('electron-mode') ?? 'preview'
  if (!ELECTRON_MODES.has(electronMode)) {
    throw new Error('Electron benchmark mode must be preview or dev')
  }
  if (flags.has('agent-edit') && !suites.includes('electron')) {
    throw new Error('Agent edit benchmarking requires the electron suite')
  }
  if (flags.has('lens') && !suites.includes('electron')) {
    throw new Error('Source Lens benchmarking requires the electron suite')
  }
  if (flags.has('agent-edit') && flags.has('lens')) {
    throw new Error(
      'Agent edit and Source Lens benchmark modes cannot be combined'
    )
  }
  const lensKind = values.get('lens-kind') ?? 'code'
  if (!LENS_KINDS.has(lensKind)) {
    throw new Error('Source Lens kind must be code or math')
  }
  if (values.has('lens-kind') && !flags.has('lens')) {
    throw new Error('Source Lens kind requires --lens')
  }

  return {
    help: flags.has('help'),
    suites,
    fixtureIds,
    samples: values.get('samples'),
    profile,
    outputPath: values.get('output'),
    update: flags.has('update'),
    agentEdit: flags.has('agent-edit'),
    lens: flags.has('lens'),
    lensKind,
    trace: flags.has('trace') || values.has('trace-dir'),
    traceDirectory: values.get('trace-dir'),
    electronMode,
    workspaceModes
  }
}

export function formatBenchmarkHelp({ fixtureIds = [] } = {}) {
  return [
    'Tylina performance benchmark runner',
    '',
    'Usage:',
    '  pnpm bench -- [options]',
    '  node benchmarks/run.mjs [options]',
    '',
    'Options:',
    '  --suites=LIST            sidecar, renderer, and/or electron',
    '                           default: sidecar,renderer',
    '  --fixtures=LIST          fixture ids to measure',
    `                           available: ${fixtureIds.join(', ') || '(read from fixtures.json)'}`,
    '  --samples=N              samples per fixture; minimum 5',
    '  --profile=PROFILE        release or debug; default: release',
    '  --workspace-modes=LIST   sidecar modes: memory,filesystem',
    '  --electron-mode=MODE     preview or dev; default: preview',
    '  --agent-edit             compare Document editing with Agent closed,',
    '                           visible, streaming, and running in background',
    '  --lens                   measure Source Lens open, draft, cancel,',
    '                           commit, focus return, and canonical undo',
    '  --lens-kind=KIND         code or math; default: code',
    '  --trace                  capture an Electron performance trace',
    '  --trace-dir=PATH         trace output directory; implies --trace',
    '  --output=PATH            write the report to an explicit path',
    '  --update                 explicitly update the platform baseline',
    '  --help                   show this help',
    '',
    'Examples:',
    '  pnpm bench -- --fixtures=paper --samples=10',
    '  pnpm bench:electron -- --fixtures=touying --trace',
    '  pnpm bench:electron:agent -- --fixtures=small --samples=10',
    '  pnpm bench:electron:lens -- --fixtures=small --samples=10',
    '  pnpm bench:electron:lens -- --fixtures=small --samples=10 --lens-kind=math',
    '  pnpm bench:update -- --fixtures=paper,paper-generated',
    '',
    'Reports are diagnostic. --update never turns benchmark deltas into CI pass/fail gates.'
  ].join('\n')
}

function parseUniqueList(value, label) {
  const entries = value
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
  if (entries.length === 0) {
    throw new Error(`Benchmark ${label} list must not be empty`)
  }
  if (new Set(entries).size !== entries.length) {
    throw new Error(`Benchmark ${label} list must not contain duplicates`)
  }
  return entries
}

function validateMembers(entries, supported, label) {
  const unknown = entries.filter((entry) => !supported.has(entry))
  if (unknown.length > 0) {
    throw new Error(`${label} contain unsupported values: ${unknown.join(', ')}`)
  }
}
