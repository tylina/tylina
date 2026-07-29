import {
  mkdtemp,
  rm,
  writeFile
} from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import {
  join,
  resolve
} from 'node:path'
import { pathToFileURL } from 'node:url'

import { resolvePackagedRuntime } from './packaged-runtime.mjs'

const repoRootPath = resolve(import.meta.dirname, '../..')
const requireFromDesktop = createRequire(
  join(repoRootPath, 'apps', 'desktop', 'package.json')
)
const { Client } = await import(pathToFileURL(
  requireFromDesktop.resolve('@modelcontextprotocol/client')
).href)
const { StdioClientTransport } = await import(pathToFileURL(
  requireFromDesktop.resolve('@modelcontextprotocol/client/stdio')
).href)
const temporaryRootPath = await mkdtemp(
  join(tmpdir(), 'tylina-packaged-mcp-smoke-')
)
const mainFilePath = join(temporaryRootPath, 'main.typ')
const packaged = resolvePackagedRuntime({ repoRootPath })
const transport = new StdioClientTransport({
  command: packaged.executablePath,
  args: [join(
    packaged.resourcesPath,
    'app.asar',
    'out',
    'main',
    'tylina-mcp.js'
  )],
  cwd: temporaryRootPath,
  env: {
    ...stringEnvironment(process.env),
    ELECTRON_RUN_AS_NODE: '1',
    TYLINA_MCP_WORKSPACE_ROOT: temporaryRootPath,
    TYLINA_MCP_MAIN_FILE: mainFilePath,
    TYLINA_MCP_SIDECAR_COMMAND: join(
      packaged.resourcesPath,
      'runtime',
      process.platform === 'win32'
        ? 'tylina-tinymist.exe'
        : 'tylina-tinymist'
    ),
    TYLINA_MCP_SIDECAR_ARGS: JSON.stringify(['--serve'])
  },
  stderr: 'pipe'
})
const client = new Client({
  name: 'tylina-packaged-mcp-smoke',
  version: '1.0.0'
})
let stderr = ''
transport.stderr?.setEncoding('utf8')
transport.stderr?.on('data', (chunk) => {
  stderr = `${stderr}${chunk}`.slice(-20_000)
})

try {
  await writeFile(
    mainFilePath,
    '= Packaged MCP smoke\n\nThe bundled sidecar is available.\n' +
      '#pagebreak()\n\nSecond overview page.\n',
    'utf8'
  )
  await withTimeout(
    client.connect(transport),
    20_000,
    'packaged MCP initialization'
  )
  const pid = transport.pid
  const listed = await withTimeout(
    client.listTools(),
    10_000,
    'packaged MCP tools/list'
  )
  const toolNames = listed.tools.map((tool) => tool.name)
  assertToolNames(toolNames)
  const workspace = await callStructuredTool('tylina_workspace_info')
  const validation = await callStructuredTool('tylina_validate_document')
  const outline = await callStructuredTool('tylina_document_outline')
  const targets = await callStructuredTool('tylina_semantic_targets', {
    kinds: ['heading']
  })
  const render = await callStructuredTool('tylina_render_summary')
  const overview = assertOverviewResult(await callTool(
    'tylina_render_overview',
    { startPage: 1, pageCount: 6, ppi: 48 }
  ))
  const pageImage = assertPageImageResult(await callTool(
    'tylina_render_page',
    { page: 1, ppi: 144 }
  ))
  assertPackagedMcpResult({
    workspace,
    validation,
    outline,
    targets,
    render,
    overview,
    pageImage
  })

  await client.close()
  if (pid !== null) {
    await waitForProcessExit(pid)
  }
  console.log(JSON.stringify({
    executablePath: packaged.executablePath,
    resourcesPath: packaged.resourcesPath,
    tools: toolNames,
    workspace,
    validation,
    outline,
    targets,
    render,
    overview,
    pageImage,
    processExited: pid === null ? null : true
  }, null, 2))
} catch (error) {
  if (stderr.trim()) {
    process.stderr.write(`${stderr.trim()}\n`)
  }
  throw error
} finally {
  await client.close().catch(() => undefined)
  await removeTemporaryRoot(temporaryRootPath)
}

async function callTool(name, args = {}) {
  const response = await withTimeout(
    client.callTool({ name, arguments: args }),
    30_000,
    `packaged MCP ${name}`
  )
  return response
}

async function callStructuredTool(name) {
  return (await callTool(name)).structuredContent
}

function assertToolNames(names) {
  const expected = [
    'tylina_workspace_info',
    'tylina_list_templates',
    'tylina_validate_document',
    'tylina_document_outline',
    'tylina_semantic_targets',
    'tylina_render_summary',
    'tylina_render_overview',
    'tylina_render_page'
  ]
  if (
    names.length !== expected.length ||
    names.some((name, index) => name !== expected[index])
  ) {
    throw new Error(`Unexpected packaged MCP tools: ${JSON.stringify(names)}`)
  }
}

function assertPackagedMcpResult({
  workspace,
  validation,
  outline,
  targets,
  render,
  overview,
  pageImage
}) {
  if (
    workspace?.mainFile !== 'main.typ' ||
    workspace.mainFileAvailable !== true ||
    validation?.valid !== true ||
    validation.mainFile !== 'main.typ' ||
    outline?.valid !== true ||
    outline.scope !== 'main-file' ||
    outline.headingCount !== 1 ||
    outline.headings?.[0]?.title !== 'Packaged MCP smoke' ||
    targets?.valid !== true ||
    targets.scope !== 'source-file' ||
    targets.sourceFile !== 'main.typ' ||
    targets.targetCount !== 1 ||
    targets.targets?.[0]?.kind !== 'heading' ||
    render?.valid !== true ||
    render.mainFile !== 'main.typ' ||
    render.pageCount !== 2 ||
    overview?.valid !== true ||
    overview.totalPageCount !== 2 ||
    overview.returnedPageCount !== 2 ||
    pageImage?.valid !== true ||
    pageImage.mainFile !== 'main.typ' ||
    pageImage.page !== 1 ||
    pageImage.ppi !== 144
  ) {
    throw new Error(
      'Unexpected packaged MCP result: ' +
      JSON.stringify({
        workspace,
        validation,
        outline,
        targets,
        render,
        overview,
        pageImage
      })
    )
  }
}

function assertOverviewResult(response) {
  const metadata = response.structuredContent
  const images = response.content?.filter((item) => item.type === 'image') ?? []
  if (
    metadata?.valid !== true ||
    metadata.totalPageCount !== 2 ||
    metadata.returnedPageCount !== 2 ||
    metadata.ppi !== 48 ||
    metadata.pages?.length !== 2 ||
    metadata.pages.some((page) =>
      page.mimeType !== 'image/png' ||
      typeof page.imageSha256 !== 'string' ||
      'pngBase64' in page
    ) ||
    images.length !== 2 ||
    images.some((image) =>
      image.mimeType !== 'image/png' ||
      typeof image.data !== 'string' ||
      Buffer.from(image.data, 'base64')
        .subarray(0, 8)
        .toString('hex') !== '89504e470d0a1a0a'
    )
  ) {
    throw new Error(
      'Unexpected packaged MCP overview: ' +
      JSON.stringify({ metadata, imageCount: images.length })
    )
  }
  return metadata
}

function assertPageImageResult(response) {
  const metadata = response.structuredContent
  const image = response.content?.find((item) => item.type === 'image')
  const bytes = typeof image?.data === 'string'
    ? Buffer.from(image.data, 'base64')
    : null
  if (
    metadata?.valid !== true ||
    metadata.mimeType !== 'image/png' ||
    typeof metadata.mainFileSha256 !== 'string' ||
    typeof metadata.imageSha256 !== 'string' ||
    metadata.imageSizePixels?.width <= 0 ||
    metadata.imageSizePixels?.height <= 0 ||
    'pngBase64' in metadata ||
    image?.mimeType !== 'image/png' ||
    !bytes ||
    bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a'
  ) {
    throw new Error(
      'Unexpected packaged MCP page image: ' +
      JSON.stringify({ metadata, imageType: image?.type })
    )
  }
  return metadata
}

function stringEnvironment(environment) {
  return Object.fromEntries(
    Object.entries(environment).filter(
      (entry) => typeof entry[1] === 'string'
    )
  )
}

async function waitForProcessExit(pid) {
  const deadline = Date.now() + 3_000
  while (Date.now() < deadline) {
    try {
      process.kill(pid, 0)
    } catch (error) {
      if (error?.code === 'ESRCH') return
      throw error
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 25))
  }
  throw new Error(`Packaged MCP process ${pid} remained after client close`)
}

async function withTimeout(promise, timeoutMs, label) {
  let timeout
  try {
    return await Promise.race([
      promise,
      new Promise((_resolve, reject) => {
        timeout = setTimeout(
          () => reject(new Error(`${label} timed out`)),
          timeoutMs
        )
      })
    ])
  } finally {
    clearTimeout(timeout)
  }
}

async function removeTemporaryRoot(path) {
  const expectedPrefix = join(tmpdir(), 'tylina-packaged-mcp-smoke-')
  if (!path.startsWith(expectedPrefix)) {
    throw new Error(`Refusing to remove unexpected smoke path: ${path}`)
  }
  await rm(path, { recursive: true, force: true })
}
