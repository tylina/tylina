#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, relative, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'

import {
  createDurationSummary,
  formatDurationSummary,
  parseSampleCount
} from './bench-sidecar-incremental-utils.mjs'

const repoRoot = resolve(import.meta.dirname, '..')
const requireFromDesktop = createRequire(resolve(repoRoot, 'apps/desktop/package.json'))
const sidecarProcess = createSidecarProcess()
const rendererWasmPath = resolve(
  repoRoot,
  'local/typst.ts/packages/renderer/pkg/typst_ts_renderer_bg.wasm'
)

const defaultFixtures = [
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
const fixtures = createBenchmarkFixtures()
const sampleCount = parseSampleCount(process.env.TYLINA_BENCH_SAMPLES)

function createBenchmarkFixtures() {
  const fixturePath = process.env.TYLINA_BENCH_FIXTURE
  if (!fixturePath) {
    return defaultFixtures
  }

  const resolvedFixturePath = resolve(fixturePath)
  return [
    {
      name: process.env.TYLINA_BENCH_FIXTURE_NAME ?? basename(resolvedFixturePath),
      path: resolvedFixturePath,
      workspaceRoot: resolve(process.env.TYLINA_BENCH_WORKSPACE_ROOT ?? dirname(resolvedFixturePath))
    }
  ]
}

function createSidecarProcess() {
  const explicitSidecar = process.env.TYLINA_TINYMIST_SIDECAR?.trim()
  if (explicitSidecar) {
    return {
      command: explicitSidecar,
      args: ['--serve']
    }
  }

  return {
    command: 'cargo',
    args: ['run', '--quiet', '--release', '-p', 'tylina-tinymist', '--', '--serve']
  }
}

function createRustWorkspace(source, sourceRevision = 0, fixture) {
  if (fixture?.workspaceRoot) {
    return createWorkspaceFixture(source, sourceRevision, fixture)
  }

  return {
    rootPath: '/workspace',
    mainFilePath: '/workspace/main.typ',
    sourceRevision,
    files: [{ path: '/workspace/main.typ', contents: source }],
    resources: []
  }
}

function createWorkspaceFixture(source, sourceRevision, fixture) {
  const rootPath = '/workspace'
  const rootDir = fixture.workspaceRoot
  const mainFilePath = `${rootPath}/${relative(rootDir, fixture.resolvedPath).replaceAll('\\', '/')}`
  const files = listTypstFiles(rootDir).map((filePath) => {
    const workspacePath = `${rootPath}/${relative(rootDir, filePath).replaceAll('\\', '/')}`
    return {
      path: workspacePath,
      contents: filePath === fixture.resolvedPath ? source : readFileSync(filePath, 'utf8')
    }
  })

  if (!files.some((file) => file.path === mainFilePath)) {
    files.push({ path: mainFilePath, contents: source })
  }

  return {
    rootPath,
    mainFilePath,
    sourceRevision,
    files,
    resources: []
  }
}

function listTypstFiles(rootDir) {
  const files = []
  const stack = [rootDir]
  while (stack.length > 0) {
    const currentDir = stack.pop()
    if (!currentDir) {
      continue
    }

    for (const entry of readdirSync(currentDir)) {
      if (entry === '.git' || entry === 'node_modules' || entry === 'target') {
        continue
      }

      const entryPath = resolve(currentDir, entry)
      const stat = statSync(entryPath)
      if (stat.isDirectory()) {
        stack.push(entryPath)
      } else if (stat.isFile() && entryPath.endsWith('.typ')) {
        files.push(entryPath)
      }
    }
  }

  return files.sort()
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

function benchmarkEditOffset(source) {
  const marker = process.env.TYLINA_BENCH_EDIT_MARKER
  if (!marker) {
    return firstLikelyTextOffset(source)
  }

  const offset = source.indexOf(marker)
  if (offset < 0) {
    throw new Error(`Cannot find TYLINA_BENCH_EDIT_MARKER in fixture source: ${marker}`)
  }

  return offset
}

function createSidecar() {
  const child = spawn(sidecarProcess.command, sidecarProcess.args, {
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

  function run(source, query, sourceRevision = 0, fixture) {
    if (closed || child.stdin.destroyed) {
      return Promise.reject(new Error('Tinymist sidecar is not running'))
    }

    const id = nextId++
    const payload = {
      id,
      workspace: createRustWorkspace(source, sourceRevision, fixture),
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

let rendererModulePromise = null

async function loadRendererModules() {
  rendererModulePromise ??= (async () => {
    const [{ Window }, typstRendererModule, patchModule] = await Promise.all([
      import(requireFromDesktop.resolve('happy-dom')),
      import(requireFromDesktop.resolve('@myriaddreamin/typst-ts-renderer')),
      import(requireFromDesktop.resolve('@myriaddreamin/typst.ts/render/svg/patch'))
    ])
    const window = new Window()
    globalThis.window = window
    globalThis.document = window.document
    globalThis.SVGElement = window.SVGElement
    globalThis.Node = window.Node

    await typstRendererModule.default({
      module_or_path: readFileSync(rendererWasmPath)
    })

    const patchRoot = patchModule.patchRoot ?? patchModule.default?.patchRoot
    if (typeof patchRoot !== 'function') {
      throw new Error('Cannot load typst.ts SVG patchRoot for renderer benchmark')
    }

    return {
      TypstRenderer: typstRendererModule.TypstRenderer,
      patchRoot
    }
  })()

  return rendererModulePromise
}

async function createRendererBenchSession() {
  const { TypstRenderer, patchRoot } = await loadRendererModules()
  const typstRenderer = new TypstRenderer()
  const rootElement = document.createElement('div')
  const session = typstRenderer.create_session()
  let initialized = false
  let lastPageCount = null
  let lastDocumentWidth = null
  let lastDocumentHeight = null

  function renderFrame(frame) {
    const startedAt = performance.now()
    const payload = decodeIncrementalSvgFramePayload(frame)
    if (frame.frameKind === 'new') {
      typstRenderer.reset(session)
      rootElement.replaceChildren()
      initialized = false
      lastPageCount = null
      lastDocumentWidth = null
      lastDocumentHeight = null
    } else if (!initialized) {
      throw new Error('Cannot render diff-v1 before a new frame')
    }

    typstRenderer.manipulate_data(session, 'merge', payload)
    initialized = true
    const renderWindow = hasDocumentLayoutChanged(session)
      ? { loX: 0, loY: 0, hiX: 1e33, hiY: 1e33 }
      : { loX: 0, loY: 0, hiX: session.doc_width, hiY: Math.min(session.doc_height, 900) }
    const patchSvg = typstRenderer.render_svg_diff(
      session,
      renderWindow.loX,
      renderWindow.loY,
      renderWindow.hiX,
      renderWindow.hiY
    )
    applySvgPatch(rootElement, patchRoot, patchSvg)
    rememberDocumentLayout(session)

    return {
      durationMs: performance.now() - startedAt,
      pageCount: session.pages_info.page_count,
      documentHeight: session.doc_height,
      domBytes: Buffer.byteLength(rootElement.innerHTML, 'utf8')
    }
  }

  function dispose() {
    session.free()
    rootElement.replaceChildren()
  }

  function hasDocumentLayoutChanged(currentSession) {
    return (
      lastPageCount !== null &&
      (lastPageCount !== currentSession.pages_info.page_count ||
        lastDocumentWidth !== currentSession.doc_width ||
        lastDocumentHeight !== currentSession.doc_height)
    )
  }

  function rememberDocumentLayout(currentSession) {
    lastPageCount = currentSession.pages_info.page_count
    lastDocumentWidth = currentSession.doc_width
    lastDocumentHeight = currentSession.doc_height
  }

  return { renderFrame, dispose }
}

function decodeIncrementalSvgFramePayload(frame) {
  const bytes = decodeBase64Bytes(frame.frameBase64)
  const separatorIndex = bytes.indexOf(','.charCodeAt(0))
  if (separatorIndex <= 0) {
    throw new Error('Incremental SVG frame is missing its protocol prefix')
  }
  return bytes.slice(separatorIndex + 1)
}

function decodeBase64Bytes(base64) {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes
}

function applySvgPatch(rootElement, patchRoot, patchSvg) {
  const template = document.createElement('template')
  template.innerHTML = patchSvg.trim()
  const nextSvg = template.content.firstElementChild
  if (!(nextSvg instanceof SVGElement)) {
    throw new Error('Typst incremental SVG renderer did not return an SVG element')
  }

  const previousSvg = rootElement.firstElementChild
  if (previousSvg instanceof SVGElement) {
    patchRoot(previousSvg, nextSvg)
  } else {
    rootElement.replaceChildren(nextSvg)
  }
}

async function measureCompileToIncrementalSvgFrame(source, fixture) {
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
          run.full,
          fixture
        )
      )
    }
    return rows
  } finally {
    sidecar.dispose()
  }
}

async function measureRendererViewportPatch(source, fixture) {
  const sidecar = createSidecar()
  const renderer = await createRendererBenchSession()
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
      const { result } = await sidecar.run(
        run.source,
        { kind: 'compileToIncrementalSvgFrame', full: run.full },
        run.sourceRevision,
        fixture
      )
      const frame = result.incrementalSvgFrame
      rows.push({
        label: run.label,
        frameKind: frame.frameKind,
        sourceRevision: frame.sourceRevision,
        ...renderer.renderFrame(frame)
      })
    }
    return rows
  } finally {
    renderer.dispose()
    sidecar.dispose()
  }
}

async function measureIncrementalTyping(source, fixture) {
  const sidecar = createSidecar()
  const editOffset = benchmarkEditOffset(source)
  const typedCharacters = ['t', 'e', 's', 't']
  const rows = []
  let currentSource = source

  try {
    await compileToIncrementalSvgFrame(sidecar, currentSource, 'typing baseline', 0, true, fixture)
    await compileToIncrementalSvgFrame(sidecar, currentSource, 'typing warm unchanged', 0, false, fixture)
    for (let index = 0; index < typedCharacters.length; index += 1) {
      const typedText = typedCharacters.slice(0, index + 1).join('')
      currentSource = `${source.slice(0, editOffset)}${typedText}${source.slice(editOffset)}`
      rows.push(
        await compileToIncrementalSvgFrame(
          sidecar,
          currentSource,
          `type ${typedText}`,
          index + 1,
          false,
          fixture
        )
      )
    }

    return rows
  } finally {
    sidecar.dispose()
  }
}

async function measureTypingRendererPatch(source, fixture) {
  const sidecar = createSidecar()
  const renderer = await createRendererBenchSession()
  const editOffset = benchmarkEditOffset(source)
  const typedCharacters = ['t', 'e', 's', 't']
  const rows = []
  let currentSource = source

  try {
    const { result: baselineResult } = await sidecar.run(
      currentSource,
      { kind: 'compileToIncrementalSvgFrame', full: true },
      0,
      fixture
    )
    renderer.renderFrame(baselineResult.incrementalSvgFrame)
    const { result: warmResult } = await sidecar.run(
      currentSource,
      { kind: 'compileToIncrementalSvgFrame', full: false },
      0,
      fixture
    )
    renderer.renderFrame(warmResult.incrementalSvgFrame)

    for (let index = 0; index < typedCharacters.length; index += 1) {
      const typedText = typedCharacters.slice(0, index + 1).join('')
      currentSource = `${source.slice(0, editOffset)}${typedText}${source.slice(editOffset)}`
      const { result } = await sidecar.run(
        currentSource,
        { kind: 'compileToIncrementalSvgFrame', full: false },
        index + 1,
        fixture
      )
      const frame = result.incrementalSvgFrame
      rows.push({
        label: `type ${typedText}`,
        frameKind: frame.frameKind,
        sourceRevision: frame.sourceRevision,
        ...renderer.renderFrame(frame)
      })
    }

    return rows
  } finally {
    renderer.dispose()
    sidecar.dispose()
  }
}

async function measureTypingPositionQuery(source, fixture) {
  const sidecar = createSidecar()
  const editOffset = benchmarkEditOffset(source)
  const renderedOffset = utf16OffsetToUtf8Offset(source, editOffset)
  const typedCharacters = ['t', 'e', 's', 't']
  const rows = []
  let currentSource = source

  try {
    await sidecar.run(
      currentSource,
      {
        kind: 'sourceOffsetToRenderedPositions',
        filePath: fixture?.workspaceRoot ? fixture.mainFilePath : '/workspace/main.typ',
        offset: renderedOffset
      },
      0,
      fixture
    )
    for (let index = 0; index < typedCharacters.length; index += 1) {
      const typedText = typedCharacters.slice(0, index + 1).join('')
      currentSource = `${source.slice(0, editOffset)}${typedText}${source.slice(editOffset)}`
      rows.push(
        await renderedPosition(
          sidecar,
          currentSource,
          renderedOffset,
          `type ${typedText}`,
          fixture,
          index + 1
        )
      )
    }

    return rows
  } finally {
    sidecar.dispose()
  }
}

async function measureCompileThenPositionTyping(source, fixture) {
  const sidecar = createSidecar()
  const editOffset = benchmarkEditOffset(source)
  const renderedOffset = utf16OffsetToUtf8Offset(source, editOffset)
  const typedCharacters = ['t', 'e', 's', 't']
  const rows = []
  let currentSource = source

  try {
    await compileToIncrementalSvgFrame(sidecar, currentSource, 'typing baseline', 0, true, fixture)
    await compileToIncrementalSvgFrame(sidecar, currentSource, 'typing warm unchanged', 0, false, fixture)
    for (let index = 0; index < typedCharacters.length; index += 1) {
      const typedText = typedCharacters.slice(0, index + 1).join('')
      currentSource = `${source.slice(0, editOffset)}${typedText}${source.slice(editOffset)}`
      const compileRow = await compileToIncrementalSvgFrame(
        sidecar,
        currentSource,
        `type ${typedText}`,
        index + 1,
        false,
        fixture
      )
      const positionRow = await renderedPosition(
        sidecar,
        currentSource,
        renderedOffset,
        `type ${typedText}`,
        fixture,
        index + 1
      )
      rows.push({
        label: `type ${typedText}`,
        durationMs: compileRow.durationMs + positionRow.durationMs,
        compileDurationMs: compileRow.durationMs,
        positionDurationMs: positionRow.durationMs,
        positions: positionRow.positions
      })
    }

    return rows
  } finally {
    sidecar.dispose()
  }
}

async function compileToIncrementalSvgFrame(sidecar, source, label, sourceRevision, full, fixture) {
  const { result, durationMs } = await sidecar.run(
    source,
    { kind: 'compileToIncrementalSvgFrame', full },
    sourceRevision,
    fixture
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

async function measurePositionQuery(source, fixture) {
  const sidecar = createSidecar()
  const edited = `${source}\nTylina perf edit.\n`
  const offset = utf16OffsetToUtf8Offset(source, benchmarkEditOffset(source))
  try {
    return [
      await renderedPosition(sidecar, source, offset, 'initial compile+position', fixture),
      await renderedPosition(sidecar, source, offset, 'unchanged position', fixture),
      await renderedPosition(sidecar, edited, offset, 'append compile+position', fixture, 1),
      await renderedPosition(sidecar, source, offset, 'backspace compile+position', fixture, 2)
    ]
  } finally {
    sidecar.dispose()
  }
}

async function renderedPosition(sidecar, source, offset, label, fixture, sourceRevision = 0) {
  const { result, durationMs } = await sidecar.run(source, {
    kind: 'sourceOffsetToRenderedPositions',
    filePath: fixture?.workspaceRoot ? fixture.mainFilePath : '/workspace/main.typ',
    offset
  }, sourceRevision, fixture)
  return { label, durationMs, positions: result.positions?.length ?? 0 }
}

async function measureSamples(count, measure) {
  const rowsByLabel = new Map()
  for (let sampleIndex = 0; sampleIndex < count; sampleIndex += 1) {
    const rows = await measure()
    for (const row of rows) {
      const rowsWithSameLabel = rowsByLabel.get(row.label) ?? []
      rowsWithSameLabel.push(row)
      rowsByLabel.set(row.label, rowsWithSameLabel)
    }
  }

  return Array.from(rowsByLabel.values(), summarizeBenchmarkRows)
}

function summarizeBenchmarkRows(rows) {
  const firstRow = rows[0]
  if (!firstRow) {
    throw new Error('Cannot summarize an empty benchmark row set')
  }

  return {
    ...firstRow,
    samples: rows,
    durationSummary: createDurationSummary(rows.map((row) => row.durationMs))
  }
}

for (const fixture of fixtures) {
  const fixturePath = resolve(repoRoot, fixture.path)
  fixture.resolvedPath = fixturePath
  fixture.mainFilePath = fixture.workspaceRoot
    ? `/workspace/${relative(fixture.workspaceRoot, fixturePath).replaceAll('\\', '/')}`
    : '/workspace/main.typ'
  if (!existsSync(fixturePath)) {
    console.log(`\n${fixture.name}`)
    console.log(`missing ${fixture.path}`)
    continue
  }

  const source = readFileSync(fixturePath, 'utf8')
  console.log(`\n${fixture.name}`)
  console.log(`path=${relative(repoRoot, fixturePath)}`)
  console.log(`sourceBytes=${Buffer.byteLength(source, 'utf8')}`)
  console.log(`editOffset=${benchmarkEditOffset(source)}`)
  console.log(`samples=${sampleCount}`)

  try {
    const frameRows = await measureSamples(sampleCount, () =>
      measureCompileToIncrementalSvgFrame(source, fixture)
    )
    for (const row of frameRows) {
      console.log(
        `compileToIncrementalSvgFrame ${row.label}: ${formatDurationSummary(row.durationSummary)}, frameKind=${row.frameKind}, sourceRevision=${row.sourceRevision}, frameBytes=${row.frameBytes}, frameBase64Bytes=${row.frameBase64Bytes}`
      )
    }

    const renderRows = await measureSamples(sampleCount, () =>
      measureRendererViewportPatch(source, fixture)
    )
    for (const row of renderRows) {
      console.log(
        `rendererViewportPatch ${row.label}: ${formatDurationSummary(row.durationSummary)}, frameKind=${row.frameKind}, sourceRevision=${row.sourceRevision}, pageCount=${row.pageCount}, documentHeight=${row.documentHeight.toFixed(1)}, domBytes=${row.domBytes}`
      )
    }

    const typingRows = await measureSamples(sampleCount, () => measureIncrementalTyping(source, fixture))
    for (const row of typingRows) {
      console.log(
        `compileTyping ${row.label}: ${formatDurationSummary(row.durationSummary)}, frameKind=${row.frameKind}, sourceRevision=${row.sourceRevision}, frameBytes=${row.frameBytes}, frameBase64Bytes=${row.frameBase64Bytes}`
      )
    }

    const typingRenderRows = await measureSamples(sampleCount, () =>
      measureTypingRendererPatch(source, fixture)
    )
    for (const row of typingRenderRows) {
      console.log(
        `rendererTypingPatch ${row.label}: ${formatDurationSummary(row.durationSummary)}, frameKind=${row.frameKind}, sourceRevision=${row.sourceRevision}, pageCount=${row.pageCount}, documentHeight=${row.documentHeight.toFixed(1)}, domBytes=${row.domBytes}`
      )
    }

    const typingPositionRows = await measureSamples(sampleCount, () =>
      measureTypingPositionQuery(source, fixture)
    )
    for (const row of typingPositionRows) {
      console.log(
        `sourcePositionTyping ${row.label}: ${formatDurationSummary(row.durationSummary)}, positions=${row.positions}`
      )
    }

    const compileThenPositionRows = await measureSamples(sampleCount, () =>
      measureCompileThenPositionTyping(source, fixture)
    )
    for (const row of compileThenPositionRows) {
      const compileSummary = createDurationSummary(
        row.samples.map((sample) => sample.compileDurationMs)
      )
      const positionSummary = createDurationSummary(
        row.samples.map((sample) => sample.positionDurationMs)
      )
      console.log(
        `compileThenPositionTyping ${row.label}: total=${formatDurationSummary(row.durationSummary)}, compile=${formatDurationSummary(compileSummary)}, positionAfterCompile=${formatDurationSummary(positionSummary)}, positions=${row.positions}`
      )
    }

    const positionRows = await measureSamples(sampleCount, () => measurePositionQuery(source, fixture))
    for (const row of positionRows) {
      console.log(
        `sourcePosition ${row.label}: ${formatDurationSummary(row.durationSummary)}, positions=${row.positions}`
      )
    }
  } catch (error) {
    console.log(error instanceof Error ? error.stack : String(error))
  }
}
