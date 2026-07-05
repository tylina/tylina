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

function createRustWorkspace(source) {
  return {
    rootPath: '/workspace',
    mainFilePath: '/workspace/main.typ',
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

  function run(source, query) {
    if (closed || child.stdin.destroyed) {
      return Promise.reject(new Error('Tinymist sidecar is not running'))
    }

    const id = nextId++
    const payload = {
      id,
      workspace: createRustWorkspace(source),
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

async function measureCompileToSvgPages(source) {
  const sidecar = createSidecar()
  const edited = `${source}\nTylina perf edit.\n`
  const runs = [
    { source, label: 'initial' },
    { source, label: 'unchanged' },
    { source: edited, label: 'append text' },
    { source, label: 'backspace/remove append' }
  ]

  try {
    const rows = []
    let previousPages = null
    for (const run of runs) {
      const { pages, row } = await compileToSvgPages(sidecar, run.source, run.label, previousPages)
      rows.push(row)
      previousPages = pages
    }
    return rows
  } finally {
    sidecar.dispose()
  }
}

async function compileToSvgPages(sidecar, source, label, previousPages) {
  const { result, durationMs } = await sidecar.run(source, { kind: 'compileToSvgPages' })
  const pages = result.pages ?? []
  const svgBytes = pages.reduce((sum, page) => sum + Buffer.byteLength(page.svg ?? '', 'utf8'), 0)
  const pageDiff = createSvgPageDiff(previousPages, pages)
  return {
    pages,
    row: {
      label,
      durationMs,
      pages: pages.length,
      svgBytes,
      ...pageDiff
    }
  }
}

function createSvgPageDiff(previousPages, pages) {
  if (!previousPages) {
    const changedSvgBytes = pages.reduce(
      (sum, page) => sum + Buffer.byteLength(page.svg ?? '', 'utf8'),
      0
    )
    return {
      changedPages: pages.length,
      unchangedPages: 0,
      removedPages: 0,
      changedSvgBytes
    }
  }

  const previousPageByIndex = new Map(previousPages.map((page) => [page.pageIndex, page]))
  const currentPageIndexes = new Set(pages.map((page) => page.pageIndex))
  let changedPages = 0
  let changedSvgBytes = 0
  let unchangedPages = 0

  for (const page of pages) {
    const previousPage = previousPageByIndex.get(page.pageIndex)
    if (previousPage && isSameSvgPage(previousPage, page)) {
      unchangedPages += 1
      continue
    }

    changedPages += 1
    changedSvgBytes += Buffer.byteLength(page.svg ?? '', 'utf8')
  }

  let removedPages = 0
  for (const page of previousPages) {
    if (!currentPageIndexes.has(page.pageIndex)) {
      removedPages += 1
    }
  }

  return { changedPages, unchangedPages, removedPages, changedSvgBytes }
}

function isSameSvgPage(left, right) {
  return (
    left.pageIndex === right.pageIndex &&
    left.pageSize?.width === right.pageSize?.width &&
    left.pageSize?.height === right.pageSize?.height &&
    left.svg === right.svg
  )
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
    const renderRows = await measureCompileToSvgPages(source)
    for (const row of renderRows) {
      console.log(
        `compileToSvgPages ${row.label}: ${formatMs(row.durationMs)}, pages=${row.pages}, svgBytes=${row.svgBytes}, changedPages=${row.changedPages}, unchangedPages=${row.unchangedPages}, removedPages=${row.removedPages}, changedSvgBytes=${row.changedSvgBytes}`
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
