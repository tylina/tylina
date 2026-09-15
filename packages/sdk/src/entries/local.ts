import { createHash } from 'node:crypto'
import { lstat, realpath } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { createTinymistClient } from '@tylina/document-intelligence/protocol'
import { createRestartingSidecarTransport } from '@tylina/document-intelligence/node'
import { createNodeWorkspaceFileCommands, loadTylinaMcpWorkspaceSnapshot, nativeWorkspacePath } from '@tylina/node-runtime/workspace'
import type { LspProcessOptions } from '@tylina/node-runtime/lsp-transport'
import { createTylinaMcpToolService } from '@tylina/agent-tools/tools'
import { createTylinaToolRegistry } from '@tylina/agent-tools/catalog'
import { createWorkspaceFileToolRegistry } from '@tylina/agent-tools/files'
import { createTylinaCommandClient, createTylinaCommandRegistry, TYLINA_COMMANDS } from '@tylina/agent-tools/commands'
import { createTylinaMcpSkillResourceReader, loadTylinaMcpCoreSkillInstructions } from '@tylina/agent-tools/node/skills'
import { createTylinaMcpSessionInstructions } from '@tylina/agent-tools/instructions'
import type { ToolInvocationContext, ToolResult } from '@tylina/agent-tools/registry'
import type { TylinaMcpSnapshotRequest } from '@tylina/agent-tools/ports'
import type { TylinaCommandConnection, TylinaCommandEndpoint } from './commands'
import { createLocalExport } from '../local-export'
import { createLocalTemplates } from '../local-templates'
import { createNodePdfOcrRuntimeAssets } from '@tylina/document-formats/node-ocr'

export interface LocalTylinaOptions {
  workspace: string
  /** Canonical relative path. No main file is guessed from repository contents. */
  mainFile?: string | null
  runtime?: { sidecar: LspProcessOptions; lsp: LspProcessOptions }
  /** Undefined discovers installed tylina-web-assets; null disables bundled resources. */
  skillsRoot?: string | null
  /** Disable catalog access and template commands when the host does not need them. */
  templates?: false
  /** Optional template-previews directory; defaults to installed Web assets. */
  templatePreviewsRoot?: string
  /** Per-command deadline, default 120 seconds. Expiry cancels the actual operation owner. */
  timeoutMs?: number
  signal?: AbortSignal
}

/** Bind a standalone Agent to one explicit disk workspace, using the same command schemas as the editor. */
export async function openTylinaWorkspace(options: LocalTylinaOptions): Promise<TylinaCommandConnection> {
  options.signal?.throwIfAborted()
  const timeoutMs = options.timeoutMs ?? 120_000
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2_147_483_647) throw new Error('Invalid command timeout')
  const root = await realpath(resolve(options.workspace))
  if (!(await lstat(root)).isDirectory()) throw new Error('Choose a workspace directory')
  let main = options.mainFile ? nativeWorkspacePath(root, options.mainFile) : null
  const runtime = options.runtime ?? installedRuntime()
  const assets = installedAssets()
  const skillsRoot = options.skillsRoot === undefined ? installedSkills() : options.skillsRoot
  const core = skillsRoot ? await loadTylinaMcpCoreSkillInstructions({ skillsRootPath: skillsRoot }) : ''
  options.signal?.throwIfAborted()
  const lifetime = new AbortController()
  const signal = options.signal ? AbortSignal.any([options.signal, lifetime.signal]) : lifetime.signal
  const transport = createRestartingSidecarTransport(runtime.sidecar)
  const intelligence = createTinymistClient(transport)
  const files = createNodeWorkspaceFileCommands(root)
  const fileOperations = createWorkspaceFileToolRegistry(files, {
    includeResourceWrite: true,
    includeDocumentImport: true
  })
  const fileCommand = async (
    request: import('@tylina/editor-host/workspace-file-commands').WorkspaceFileCommand,
    requestSignal?: AbortSignal
  ) => {
    const result = await fileOperations.call(request.tool, request.args, {
      signal: requestSignal
    })
    if (result.isError || !result.structuredContent) {
      throw new Error('The workspace file command returned no receipt')
    }
    return result.structuredContent as Record<string, unknown>
  }
  const sha256 = (bytes: string | Uint8Array) => createHash('sha256').update(bytes).digest('hex')
  const loadSnapshot = (request: TylinaMcpSnapshotRequest) =>
    loadTylinaMcpWorkspaceSnapshot({ ...request, sha256 })
  const service = createTylinaMcpToolService({ rootPath: root, mainFilePath: main, intelligence, sha256,
    loadSnapshot,
    ...(assets
      ? { pdfOcrRuntimeAssets: createNodePdfOcrRuntimeAssets(join(assets, 'web')) }
      : {}),
    skillsRootPath: skillsRoot, readSkillResource: skillsRoot ? createTylinaMcpSkillResourceReader({ skillsRootPath: skillsRoot }) : undefined,
    appControl: {
      fileCommand,
      ...(options.templates === false ? {} : createLocalTemplates(root, runtime.lsp, skillsRoot,
        options.templatePreviewsRoot ?? (assets ? join(assets, 'web/template-previews') : undefined), files)),
      async getCurrentMainFile() { return { kind: 'get-current-main-file', mainFile: main ? relativeMain() : null } },
      async setMainFile(request, signal) {
        signal?.throwIfAborted()
        const previousMainFile = main ? relativeMain() : null
        main = nativeWorkspacePath(root, request.mainFile)
        return { kind: 'set-main-file', previousMainFile, mainFile: request.mainFile }
      },
      exportDocument: createLocalExport({
        root,
        process: runtime.lsp,
        files,
        intelligence,
        loadSnapshot
      })
    }
  })
  function relativeMain() { return relative(root, main!).split(sep).join('/') }
  const operations = createTylinaToolRegistry(service)
  const available = ['workspace.info', 'document.setMain', 'document.export', 'document.validate', 'document.eval', 'document.outline',
    'document.import', 'document.targets', 'render.summary', 'render.page', 'render.overview', ...(skillsRoot ? ['skill.read'] : []),
    'package.list', 'image.search', 'image.import',
    ...(options.templates === false ? [] : ['template.list', 'template.inspect', 'template.create'])]
  const names = new Set(available.map((command) => TYLINA_COMMANDS[command]))
  const definitions = operations.definitions().filter(({ name }) => names.has(name))
  const registry = createTylinaCommandRegistry(definitions, operations.call.bind(operations))
  const pending = new Set<Promise<ToolResult>>()
  const call = (name: string, input: unknown, context?: ToolInvocationContext) => {
    const current = AbortSignal.any([signal, AbortSignal.timeout(timeoutMs), ...(context?.signal ? [context.signal] : [])])
    const result: Promise<ToolResult> = Promise.resolve()
      .then(() => { current.throwIfAborted(); return registry.call(name, input, { signal: current }) })
      .catch((error: unknown) => {
        current.throwIfAborted()
        return { isError: true, content: [{ type: 'text', text: error instanceof Error ? error.message.slice(0, 8192) : 'Workspace command failed' }] }
      })
    pending.add(result)
    void result.finally(() => pending.delete(result)).catch(() => undefined)
    return result
  }
  let closing: Promise<void> | undefined
  const close = () => closing ??= (async () => {
    options.signal?.removeEventListener('abort', abort)
    lifetime.abort(); transport.dispose()
    await Promise.allSettled([...pending]); await files.close()
  })()
  const abort = () => { void close().catch(() => undefined) }
  options.signal?.addEventListener('abort', abort, { once: true })
  return { ...createTylinaCommandClient(call), close,
    async describe(): Promise<TylinaCommandEndpoint> {
      signal.throwIfAborted()
      const tool = registry.definitions()[0]
      return { tool: { ...tool, name: 'tylina' }, instructions: createTylinaMcpSessionInstructions(core, 'standalone') }
    }
  }
}

function installedRuntime(): NonNullable<LocalTylinaOptions['runtime']> {
  const require = createRequire(import.meta.url), name = `tylina-native-${process.platform}-${process.arch}`
  let root: string
  try { root = dirname(require.resolve(`${name}/package.json`)) }
  catch { throw new Error(`Install ${name} to use a standalone native workspace, or supply runtime paths through the SDK`) }
  const extension = process.platform === 'win32' ? '.exe' : ''
  return { sidecar: { command: join(root, 'runtime', `tylina-tinymist${extension}`), args: ['--serve'] },
    lsp: { command: join(root, 'runtime', `tinymist${extension}`), args: ['lsp'] } }
}
function installedSkills(): string | null {
  const assets = installedAssets()
  return assets ? join(assets, 'skills') : null
}
function installedAssets(): string | null {
  try { return dirname(createRequire(import.meta.url).resolve('tylina-web-assets/package.json')) }
  catch (error) { if (error && typeof error === 'object' && 'code' in error && error.code === 'MODULE_NOT_FOUND') return null; throw error }
}
