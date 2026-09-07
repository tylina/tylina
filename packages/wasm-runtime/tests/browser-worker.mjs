import init, { WasmCompiler, manifestUrl } from '../generated/asset-urls.js'

self.onmessage = async () => {
  let compiler
  try {
    await init()
    compiler = new WasmCompiler()
    const font = await fetch(new URL('./fonts/LibertinusSerif-Regular.otf', manifestUrl))
    if (!font.ok) throw new Error(`Font request failed: ${font.status}`)
    compiler.add_font(new Uint8Array(await font.arrayBuffer()))
    const source = '= Tylina in a browser\n\nCompiled locally in a Web Worker.\n\n*Document semantics* and $1 + 2 = 3$.'
    const run = (text, query, revision = 1) => {
      const response = JSON.parse(compiler.request(JSON.stringify({
        id: revision,
        workspace: { rootPath: '/project', mainFilePath: '/project/main.typ', sourceRevision: revision,
          files: [{ path: '/project/main.typ', contents: text }] },
        query,
      })))
      if (response.error) throw new Error(response.error)
      return response.result
    }
    const pages = run(source, { kind: 'compileToSvgPages' }).pages
    const first = run(source, { kind: 'compileToIncrementalSvgFrame', full: true }).incrementalSvgFrame
    const next = run(source + '\n\nAn edit.', { kind: 'compileToIncrementalSvgFrame', full: false }, 2).incrementalSvgFrame
    const target = run(source, { kind: 'documentTargetForSourceOffset', filePath: '/project/main.typ', offset: source.indexOf('Compiled') + 2 }).target
    const invalid = run('#let x =', { kind: 'validateWorkspace' }, 3).workspaceValidation
    if (pages.length !== 1 || first.frameKind !== 'new' || next.frameKind !== 'diff-v1' || target.kind !== 'text' || invalid.valid) {
      throw new Error('Unexpected compiler response')
    }
    self.postMessage({ done: true, status: 'PASS: Worker WASM compilation, source mapping, incremental frames, and diagnostics.', svg: pages[0].svg })
  } catch (error) {
    self.postMessage({ done: true, status: `FAILED: ${error instanceof Error ? error.stack : error}` })
  } finally { compiler?.free() }
}
