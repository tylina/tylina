export function createBenchmarkSuiteCommand(suite) {
  if (suite === 'sidecar') {
    return {
      command: process.execPath,
      args: ['benchmarks/sidecar/run.mjs']
    }
  }
  if (suite === 'renderer') {
    return createPnpmCommand([
      '--filter',
      '@tylina/desktop',
      'exec',
      'vitest',
      'run',
      '--disableConsoleIntercept',
      'benchmarks/incremental-svg-dom-renderer.test.ts',
      'benchmarks/workspace-model-performance.test.ts'
    ])
  }
  if (suite === 'electron') {
    return {
      command: process.execPath,
      args: ['benchmarks/electron/run.mjs']
    }
  }
  throw new Error(`Unknown benchmark suite: ${suite}`)
}

export function createPnpmCommand(args) {
  return {
    command: 'pnpm',
    args
  }
}
