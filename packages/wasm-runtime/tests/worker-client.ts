import { createBrowserCompiler } from '../src/index'
import type { WorkspaceState } from '@tylina/document-intelligence'

const client = createBrowserCompiler()
window.addEventListener('pagehide', () => client.dispose())
const source = '= 浏览器文档\n\n中文验证，*粗体文字*，$x^2 + y^2 = z^2$。'
const workspace: WorkspaceState = {
  rootPath: '/drafts/worker', mainFilePath: '/drafts/worker/main.typ', rootAccess: 'memory',
  files: { '/drafts/worker/main.typ': { path: '/drafts/worker/main.typ', contents: source } },
  resources: {}, sourceRevision: 1, renderGeneration: 1
}
document.querySelector('#run')!.addEventListener('click', async () => {
  const status = document.querySelector('#status')!
  status.textContent = 'Compiling'
  try {
    const pages = await client.compileToSvgPages({ workspace })
    const first = await client.compileToIncrementalSvgFrame({ workspace, full: true })
    const target = await client.documentTargetForSourceOffset({ workspace, filePath: workspace.mainFilePath, offset: 3 })
    if (!target || first.pageCount !== 1) throw new Error('Missing compiler mapping or frame')
    document.querySelector('#preview')!.innerHTML = pages[0].svg
    status.textContent = `PASS: ${target.kind}, ${first.frameKind}`
  } catch (error) { status.textContent = `FAILED: ${String(error)}` }
})
