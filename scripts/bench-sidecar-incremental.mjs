#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'

const repoRoot = resolve(import.meta.dirname, '..')
const sidecarCommand =
  process.env.TYLINA_TINYMIST_SIDECAR ?? resolve(repoRoot, 'target/debug/tylina-tinymist')

const fixtures = [
  {
    name: 'lilaq typst-bake with packages',
    path: 'local/github/compiled/lilaq/elgar328__typst-bake/examples__with-package__templates__main.typ'
  },
  {
    name: 'fletcher/showybox non_determinismo',
    path: 'local/github/compiled/fletcher/alem1105__UniNotes/Terzo Anno__Primo Semestre__Automi__non_determinismo.typ'
  },
  {
    name: 'touying simpl cau example',
    path: 'local/github/compiled/templates/maxchang3__touying-simpl-cau/examples/main.typ'
  }
]

function createRustWorkspace(source, sourceRevision = 0) {
  return {
    rootPath: '/workspace',
    mainFilePath: '/workspace/main.typ',
    sourceRevision,
    files: [{ path: '/workspace/main.typ', contents: source }],
    resources: []
  }
}

function utf16OffsetToUtf8Offset(source, offset) {
  return Buffer.byteLength(source.slice(0, offset), 'utf8')
}

function firstLikelyTextOffset(source) {
  const matches = source.matchAll(/[A-Za-z\u4e00-\u9fff]/gu)
  for (const match of matches) {
    const index = match.index ?? 0
    const lineStart = source.lastIndexOf('\n', index - 1) + 1
    const nextLineBreak = source.indexOf('\n', index)
    const line = source.slice(lineStart, nextLineBreak < 0 ? source.length : nextLineBreak)
    if (!line.trimStart().startsWith('#') && !line.trimStart().startsWith('//')) {
      return index
    }
  }

  return 0
}

function createSidecar() {
  const child = spawn(sidecarCommand, ['--serve'], {
    cwd: repoRoot,
    stdio: ['pipe', 'pipe', 'pipe']
  })
  let buffer = ''
  let stderr = ''
  let closed = false
  let nextId = 1
  const pending = new Map()

  function rejectAll(error) {
    for (const request of pending.values()) {
      request.reject(error)
    }
    pending.clear()
  }

  child.stdout.setEncoding('utf8')
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', (chunk) => {
    stderr += chunk
  })
  child.on('error', (error) => {
    closed = true
    rejectAll(error)
  })
  child.on('close', (code, signal) => {
    closed = true
    if (pending.size === 0) {
      return
    }

    rejectAll(
      new Error(
        `Tinymist sidecar exited with code ${code ?? 'null'} signal ${signal ?? 'null'}\n${stderr.trim()}`
      )
    )
  })
  child.stdout.on('data', (chunk) => {
    buffer += chunk
    for (;;) {
      const lineEnd = buffer.indexOf('\n')
      if (lineEnd < 0) {
        return
      }

      const line = buffer.slice(0, lineEnd)
      buffer = buffer.slice(lineEnd + 1)
      if (!line.trim()) {
        continue
      }

      const response = JSON.parse(line)
      const request = pending.get(response.id)
      if (!request) {
        continue
      }

      pending.delete(response.id)
      if (response.error) {
        request.reject(new Error(response.error))
      } else {
        request.resolve(response.result)
      }
    }
  })

  function run(source, query, sourceRevision = 0) {
    if (closed || child.stdin.destroyed) {
      return Promise.reject(new Error('Tinymist sidecar is not running'))
    }

    const id = nextId++
    const payload = {
      id,
      workspace: createRustWorkspace(source, sourceRevision),
      query
    }
    const startedAt = performance.now()

    return new Promise((resolve, reject) => {
      pending.set(id, {
        resolve: (result) => resolve({ result, durationMs: performance.now() - startedAt }),
        reject
      })
      child.stdin.write(`${JSON.stringify(payload)}\n`, (error) => {
        if (error) {
          pending.delete(id)
          reject(error)
        }
      })
    })
  }

  function dispose() {
    child.stdin.end()
    child.kill()
  }

  return {
    run,
    dispose,
    stderr: () => stderr.trim()
  }
}

async function measureCompileToIncrementalSvgFrame(source) {
  const sidecar = createSidecar()
  const edited = `${source}\nTylina perf edit.\n`
  const runs = [
    { source, label: 'initial', sourceRevision: 0, full: true },
    { source, label: 'unchanged', sourceRevision: 0, full: false },
    { source: edited, label: 'append text', sourceRevision: 1, full: false },
    { source, label: 'backspace/remove append', sourceRevision: 2, full: false }
  ]

  try {
    const rows = []
    for (const run of runs) {
      rows.push(
        await compileToIncrementalSvgFrame(
          sidecar,
          run.source,
          run.label,
          run.sourceRevision,
          run.full
        )
      )
    }
    return rows
  } finally {
    sidecar.dispose()
  }
}

async function compileToIncrementalSvgFrame(sidecar, source, label, sourceRevision, full) {
  const { result, durationMs } = await sidecar.run(
    source,
    { kind: 'compileToIncrementalSvgFrame', full },
    sourceRevision
  )
  const frame = result.incrementalSvgFrame ?? {
    sourceRevision,
    frameKind: 'missing',
    byteLength: 0,
    frameBase64: ''
  }

  return {
    label,
    durationMs,
    sourceRevision: frame.sourceRevision,
    frameKind: frame.frameKind,
    frameBytes: frame.byteLength,
    frameBase64Bytes: Buffer.byteLength(frame.frameBase64, 'utf8')
  }
}

async function measurePositionQuery(source) {
  const sidecar = createSidecar()
  const edited = `${source}\nTylina perf edit.\n`
  const offset = utf16OffsetToUtf8Offset(source, firstLikelyTextOffset(source))
  try {
    return [
      await renderedPosition(sidecar, source, offset, 'initial compile+position'),
      await renderedPosition(sidecar, source, offset, 'unchanged position'),
      await renderedPosition(sidecar, edited, offset, 'append compile+position'),
      await renderedPosition(sidecar, source, offset, 'backspace compile+position')
    ]
  } finally {
    sidecar.dispose()
  }
}

async function renderedPosition(sidecar, source, offset, label) {
  const { result, durationMs } = await sidecar.run(source, {
    kind: 'sourceOffsetToRenderedPositions',
    filePath: '/workspace/main.typ',
    offset
  })
  return { label, durationMs, positions: result.positions?.length ?? 0 }
}

function formatMs(value) {
  return `${value.toFixed(1)}ms`
}

for (const fixture of fixtures) {
  const fixturePath = resolve(repoRoot, fixture.path)
  if (!existsSync(fixturePath)) {
    console.log(`\n${fixture.name}`)
    console.log(`missing ${fixture.path}`)
    continue
  }

  const source = readFileSync(fixturePath, 'utf8')
  console.log(`\n${fixture.name}`)
  console.log(`path=${relative(repoRoot, fixturePath)}`)
  console.log(`sourceBytes=${Buffer.byteLength(source, 'utf8')}`)

  try {
    const frameRows = await measureCompileToIncrementalSvgFrame(source)
    for (const row of frameRows) {
      console.log(
        `compileToIncrementalSvgFrame ${row.label}: ${formatMs(row.durationMs)}, frameKind=${row.frameKind}, sourceRevision=${row.sourceRevision}, frameBytes=${row.frameBytes}, frameBase64Bytes=${row.frameBase64Bytes}`
      )
    }

    const positionRows = await measurePositionQuery(source)
    for (const row of positionRows) {
      console.log(
        `sourcePosition ${row.label}: ${formatMs(row.durationMs)}, positions=${row.positions}`
      )
    }
  } catch (error) {
    console.log(error instanceof Error ? error.stack : String(error))
  }
}
