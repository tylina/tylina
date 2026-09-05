import { createBrowserCompiler, createBrowserLanguageService } from '../../../../../packages/wasm-runtime/src/index'
import { createSourceEditorLanguageServiceInitializeParams } from '../../../../../packages/editor/src/source-editor/language-service/ipc-transport'
import { createSourceEditorLanguageServiceWorkspace } from '../../../../../packages/editor/src/source-editor/language-service/bridge'
import type { WorkspaceState } from '@tylina/document-intelligence'

export async function verifyDependencyRecovery(mode: 'compiler' | 'language', dependency: 'font' | 'package', retry = false) {
  const root = '/workspaces/recovery'
  const path = `${root}/main.typ`
  const uri = `file://${path}`
  const workspace: WorkspaceState = { rootPath: root, mainFilePath: path, rootAccess: 'memory',
    files: {}, resources: {}, sourceRevision: 1, renderGeneration: 1 }
  const broken = dependency === 'package'
    ? '#import "@preview/tylina-browser-package:1.0.0": answer\n#answer'
    : '#set text(font: "Noto Serif CJK SC")\n#let recovered = 42\n#recovered\n中文字体'
  const repaired = '#let recovered = 42\n#recovered'
  const compiler = mode === 'compiler' ? createBrowserCompiler() : null
  const language = mode === 'language' ? createBrowserLanguageService() : null
  try {
    if (language) {
      await language.request({ method: 'initialize', params: createSourceEditorLanguageServiceInitializeParams(createSourceEditorLanguageServiceWorkspace(workspace)) })
      await language.notify({ method: 'initialized', params: {} })
    }
    let failure: unknown
    try {
      if (compiler) await compiler.compileToSvgPages({ workspace: { ...workspace, files: { [path]: { path, contents: broken } } } })
      else await language!.notify({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'typst', version: 1, text: broken } } })
    } catch (error) { failure = error }
    if (!String(failure).includes('HTTP 503')) throw new Error(`Expected the actual failed dependency download: ${String(failure)}`)
    if (compiler) {
      const pages = await compiler.compileToSvgPages({ workspace: { ...workspace, sourceRevision: retry ? 1 : 2,
        files: { [path]: { path, contents: retry ? broken : repaired } } } })
      if (pages.length !== 1) throw new Error('Repaired source did not compile')
    } else {
      if (!retry) await language!.notify({ method: 'textDocument/didChange', params: { textDocument: { uri, version: 2 }, contentChanges: [{ text: repaired }] } })
      const hover = await language!.request({ method: 'textDocument/hover', params: { textDocument: { uri }, position: { line: retry && dependency === 'font' ? 2 : 1, character: 4 } } })
      if (!JSON.stringify(hover)?.includes('42')) throw new Error(`Repaired language source was not applied: ${JSON.stringify(hover)}`)
    }
    return true
  } finally { compiler?.dispose(); language?.dispose() }
}
