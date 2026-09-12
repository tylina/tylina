import { createBrowserLanguageService } from '../../../../../packages/wasm-runtime/src/language-service'
import { createSourceEditorLanguageServiceInitializeParams } from '../../../../../packages/editor/src/source-editor/language-service/ipc-transport'
import { createSourceEditorLanguageServiceWorkspace } from '../../../../../packages/editor/src/source-editor/language-service/bridge'
import type { WorkspaceState } from '@tylina/document-intelligence'
import { createWorkspaceFileUri } from '@tylina/editor-host/workspace-path'
import { manifestUrl, fontUrls } from '../../../../../packages/wasm-runtime/generated/asset-urls.js'
import { encodeBase64 } from '../../../../../packages/browser-host/src/workspace/bytes'
import { createSourceEditorLanguageServiceClient } from '../../../../../packages/editor/src/source-editor/language-service/client'

function check(value: unknown, message: string): asserts value { if (!value) throw new Error(message) }

export async function verifyLanguageService() {
  const api = createBrowserLanguageService()
  const diagnostics: Array<{ uri: string; diagnostics: Array<{ message: string }> }> = []
  api.onNotification((notification) => {
    if (notification.method === 'textDocument/publishDiagnostics') diagnostics.push(notification.params as typeof diagnostics[number])
  })
  const root = '/workspaces/language'
  const uri = `file://${root}/main.typ`
  const dependency = createWorkspaceFileUri(`${root}/chapters/中文 #? %25.typ`)
  const text = '#import "chapters/中文 #? %25.typ": value\n#let x = value\n#text(fill: rgb("#123456"))[你好]\n#x'
  const workspace: WorkspaceState = { rootPath: root, mainFilePath: `${root}/main.typ`, rootAccess: 'memory',
    files: {}, resources: {}, sourceRevision: 1, renderGeneration: 1 }
  const request = (method: string, params: unknown) => api.request({ method, params }) as Promise<any>
  const notify = (method: string, params: unknown) => api.notify({ method, params })
  const open = (uri: string, text: string) => notify('textDocument/didOpen', { textDocument: { uri, text, languageId: 'typst', version: 1 } })
  try {
    const params = createSourceEditorLanguageServiceInitializeParams(createSourceEditorLanguageServiceWorkspace(workspace))
    const initial = await request('initialize', params)
    check(initial.capabilities.completionProvider, 'Missing real completion capability')
    check((await request('initialize', params)).capabilities, 'Shared clients could not reuse initialize')
    await notify('initialized', {})
    await open(dependency, '#let value = 42')
    await open(uri, text)
    await request('workspace/executeCommand', { command: 'tinymist.pinMain', arguments: [`${root}/main.typ`] })
    const position = { textDocument: { uri }, position: { line: 1, character: 11 } }
    const definition = await request('textDocument/definition', position)
    check(JSON.stringify(definition)?.includes(dependency), `Cross-file definition failed: ${JSON.stringify(definition)}`)
    check((await request('textDocument/hover', position))?.contents, 'Missing inferred hover')
    check((await request('textDocument/semanticTokens/full', { textDocument: { uri } }))?.data.length > 0, 'Missing semantic tokens')
    const renamed = await request('textDocument/rename', { ...position, newName: 'renamed' })
    check(JSON.stringify(renamed).includes('renamed') && JSON.stringify(renamed).includes('main.typ'), `Rename did not return workspace edits: ${JSON.stringify(renamed)}`)
    const client = createSourceEditorLanguageServiceClient({ transport: {
      request: (method, params) => api.request({ method, params }),
      notify: (method, params) => api.notify({ method, params })
    } })
    const fileRename = await client.requestWillRenameFiles<any>({ files: [{ oldUri: dependency,
      newUri: createWorkspaceFileUri(`${root}/chapters/renamed.typ`) }] })
    check(fileRename?.documentChanges?.length === 1, `File rename did not return one source edit: ${JSON.stringify(fileRename)}`)
    const change = fileRename.documentChanges[0]
    check(change.textDocument.uri === uri && change.edits.length === 1, 'File rename changed an unrelated document')
    const edit = change.edits[0]
    check(edit.range.start.line === 0 && edit.range.end.line === 0, 'File rename changed unrelated lines')
    const rewritten = text.slice(0, edit.range.start.character) + edit.newText + text.slice(edit.range.end.character)
    check(rewritten === '#import "chapters/renamed.typ": value\n#let x = value\n#text(fill: rgb("#123456"))[你好]\n#x',
      `File rename did not preserve the remaining source: ${JSON.stringify(fileRename)}`)
    const colors = await request('textDocument/documentColor', { textDocument: { uri } })
    check(colors.length === 1 && Math.abs(colors[0].color.red - 0x12 / 255) < 0.001, 'Color query did not use the source')
    const fonts = await request('workspace/executeCommand', { command: 'tinymist.getResources', arguments: ['/fonts'] })
    check(fonts.families.some((font: { name: string }) => font.name === 'Noto Serif CJK SC'), `LSP is missing the preview font catalog: ${JSON.stringify(fonts.families.map((font: any) => font.name))}`)
    const scratch = `file://${root}/scratch.typ`
    await open(scratch, '#tex')
    const completion = await request('textDocument/completion', { textDocument: { uri: scratch }, position: { line: 0, character: 4 }, context: { triggerKind: 1 } })
    check((Array.isArray(completion) ? completion : completion?.items)?.some((item: { label: string }) => item.label === 'text'), `Real Typst completion is missing text: ${JSON.stringify(completion)}`)
    await notify('textDocument/didClose', { textDocument: { uri: scratch } })
    await notify('textDocument/didChange', { textDocument: { uri, version: 2 }, contentChanges: [{ text: '#let  x=42\n#x' }] })
    const formatted = await request('textDocument/formatting', { textDocument: { uri }, options: { tabSize: 2, insertSpaces: true } })
    check(formatted?.length && formatted.some((edit: { newText: string }) => edit.newText.includes('x = 42')), 'WASM formatting did not use the pinned formatter')
    await notify('textDocument/didChange', { textDocument: { uri, version: 3 }, contentChanges: [{ text: '#missing_browser_symbol' }] })
    await request('textDocument/hover', { textDocument: { uri }, position: { line: 0, character: 2 } })
    check(diagnostics.some((entry) => entry.uri === uri && entry.diagnostics.some((diag) => diag.message.includes('missing_browser_symbol'))), `Expected real diagnostic: ${JSON.stringify(diagnostics)}`)
    await notify('textDocument/didChange', { textDocument: { uri, version: 4 }, contentChanges: [{ text }] })
    await request('textDocument/hover', position)
    check(diagnostics.filter((entry) => entry.uri === uri).at(-1)?.diagnostics.length === 0, 'Recovered source retained stale diagnostics')
    const other = { ...workspace, rootPath: '/workspaces/other', mainFilePath: '/workspaces/other/main.typ' }
    await request('initialize', createSourceEditorLanguageServiceInitializeParams(createSourceEditorLanguageServiceWorkspace(other)))
    await notify('initialized', {})
    await open('file:///workspaces/other/main.typ', '#let new_workspace = 7\n#new_workspace')
    check((await request('textDocument/hover', { textDocument: { uri: 'file:///workspaces/other/main.typ' }, position: { line: 1, character: 5 } }))?.contents, 'New workspace could not initialize its language service')
    return { completion: true, definition: true, hover: true, rename: true, tokens: true, colors: true, fonts: true, formatting: true, diagnostics: true, workspaceSwitch: true }
  } finally { api.dispose() }
}

export async function verifyLanguageResources() {
  const api = createBrowserLanguageService()
  const diagnostics: any[] = []
  api.onNotification((notification) => { if (notification.method === 'textDocument/publishDiagnostics') diagnostics.push(notification.params) })
  const root = '/workspaces/resources'
  const uri = createWorkspaceFileUri(`${root}/main.typ`)
  const request = (method: string, params: unknown) => api.request({ method, params }) as Promise<any>
  const workspace: WorkspaceState = { rootPath: root, mainFilePath: `${root}/main.typ`, rootAccess: 'memory',
    files: {}, resources: {}, sourceRevision: 1, renderGeneration: 1 }
  const fonts = () => request('workspace/executeCommand', { command: 'tinymist.getResources', arguments: ['/fonts'] })
  try {
    await request('initialize', createSourceEditorLanguageServiceInitializeParams(createSourceEditorLanguageServiceWorkspace(workspace)))
    await api.notify({ method: 'initialized', params: {} })
    await api.notify({ method: 'textDocument/didOpen', params: { textDocument: { uri, text: '中文字体', languageId: 'typst', version: 1 } } })
    const manifest = await (await fetch(manifestUrl)).json()
    const asset = manifest.fontAssets.find((font: { file: string }) => font.file === 'fonts/LibertinusSerif-Regular.otf')
    const family = asset.faces[0].family
    const count = (result: any) => result.families.find((font: { name: string }) => font.name === family).infos.length
    const before = count(await fonts())
    const fontUri = createWorkspaceFileUri(`${root}/fonts/自定义字体.otf`)
    const bytes = new Uint8Array(await (await fetch(fontUrls[asset.id])).arrayBuffer())
    await request('tinymist/fsChange', { inserts: [{ uri: fontUri, content: { type: 'ok', content: encodeBase64(bytes) } }], removes: [], isSync: false })
    check(count(await fonts()) === before + asset.faces.length, 'Imported font was not added to the language font book')
    await request('tinymist/fsChange', { inserts: [], removes: [fontUri], isSync: false })
    check(count(await fonts()) === before, 'Removed font leaked into the language font book')
    const dataUri = createWorkspaceFileUri(`${root}/data #.json`)
    await request('tinymist/fsChange', { inserts: [{ uri: dataUri, content: { type: 'ok', content: encodeBase64(new TextEncoder().encode('{"message":"资源"}')) } }], removes: [], isSync: false })
    const text = '#let package = "@preview/tylina-browser-package:1.0.0"\n#import package: answer\n#answer\n#json("data #.json").message'
    await api.notify({ method: 'textDocument/didChange', params: { textDocument: { uri, version: 2 }, contentChanges: [{ text }] } })
    const hover = await request('textDocument/hover', { textDocument: { uri }, position: { line: 2, character: 4 } })
    check(JSON.stringify(hover)?.includes('42'), `Computed transitive package import was not resolved: ${JSON.stringify({ hover, diagnostics })}`)
    // Pinned Tinymist also returns no constant definition for computed imports natively.
    // Exercise package navigation with the statically resolved import it supports.
    const literalText = '#import "@preview/tylina-browser-package:1.0.0": answer\n#answer\n#json("data #.json").message'
    await api.notify({ method: 'textDocument/didChange', params: { textDocument: { uri, version: 3 }, contentChanges: [{ text: literalText }] } })
    const literalDefinition = await request('textDocument/definition', { textDocument: { uri }, position: { line: 1, character: 4 } })
    check(JSON.stringify(literalDefinition)?.includes('/tylina-packages/preview/tylina-browser-package/1.0.0/lib.typ'), `Package definition has an invalid virtual URI: ${JSON.stringify({ literalDefinition, diagnostics })}`)
    check(!diagnostics.filter((entry) => entry.uri === uri).at(-1)?.diagnostics.length, 'Valid package and byte resources left diagnostics')
    await request('tinymist/fsChange', { inserts: [], removes: [dataUri], isSync: false })
    await request('textDocument/hover', { textDocument: { uri }, position: { line: 2, character: 4 } })
    check(diagnostics.filter((entry) => entry.uri === uri).at(-1)?.diagnostics.length > 0, 'Deleted resource was not invalidated')
    return { importedFonts: true, removedFonts: true, byteResources: true, packages: true, transitive: true, invalidation: true }
  } finally { api.dispose() }
}

export async function verifyLanguageCancellation() {
  const { createSourceEditorLanguageServiceSession } = await import('../../../../../packages/editor/src/source-editor/language-service/session')
  const { createSourceEditorDocument } = await import('../../../../../packages/editor/src/source-editor/model')
  let cancel: (() => void) | undefined
  let observe = false
  const api = createBrowserLanguageService({ observeOperation(operation) {
    if (observe) cancel = operation.cancel
    return () => {}
  } })
  const session = createSourceEditorLanguageServiceSession({ api })
  const rootPath = '/workspaces/cancel-language', mainFilePath = `${rootPath}/main.typ`
  const workspace: WorkspaceState = { rootPath, mainFilePath, rootAccess: 'memory', files: {
    [mainFilePath]: { path: mainFilePath, contents: '#let x = 41\n#x' }
  }, resources: {}, sourceRevision: 1, renderGeneration: 1 }
  try {
    await session.syncDocument({ workspace, document: createSourceEditorDocument({ workspace, filePath: mainFilePath }) })
    observe = true
    const pending = api.request({ method: 'textDocument/hover', params: {
      textDocument: { uri: createWorkspaceFileUri(mainFilePath) }, position: { line: 1, character: 1 }
    } }).then(() => { throw new Error('Cancelled query unexpectedly succeeded') }, (error: Error) => {
      check(error.name === 'AbortError', 'Cancellation was not explicit')
    })
    cancel!()
    await pending
    observe = false
    const next = { ...workspace, sourceRevision: 2, files: {
      [mainFilePath]: { path: mainFilePath, contents: '#let y = 42\n#y' }
    } }
    await session.syncDocument({ workspace: next, document: createSourceEditorDocument({ workspace: next, filePath: mainFilePath }) })
    const hover = await api.request({ method: 'textDocument/hover', params: {
      textDocument: { uri: createWorkspaceFileUri(mainFilePath) }, position: { line: 1, character: 1 }
    } })
    check(JSON.stringify(hover).includes('42'), `Restarted LSP did not receive the latest source: ${JSON.stringify(hover)}`)
    const otherRoot = '/workspaces/other-language', otherMain = `${otherRoot}/main.typ`
    const other = { ...next, rootPath: otherRoot, mainFilePath: otherMain, files: {
      [otherMain]: { path: otherMain, contents: '#let z = 43\n#z' }
    } }
    await session.syncDocument({ workspace: other, document: createSourceEditorDocument({ workspace: other, filePath: otherMain }) })
    const otherHover = await api.request({ method: 'textDocument/hover', params: {
      textDocument: { uri: createWorkspaceFileUri(otherMain) }, position: { line: 1, character: 1 }
    } })
    check(JSON.stringify(otherHover).includes('43'), `Workspace switch lost its first source sync: ${JSON.stringify(otherHover)}`)
    return true
  } finally { session.dispose(); api.dispose() }
}
