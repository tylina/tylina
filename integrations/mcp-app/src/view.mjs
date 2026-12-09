import { App, applyDocumentTheme, applyHostStyleVariables } from '@modelcontextprotocol/ext-apps'

const app = new App({ name: 'Tylina document preview', version: '0.1.0' })
const byId = id => document.getElementById(id)
const el = Object.fromEntries(['file','prev','next','minus','plus','zoom','page-label','refresh','validate','fullscreen','share-context','stage','empty','page','status','diagnostics','diagnostic-heading','diagnostic-text','destination','destination-label','export'].map(id => [id, byId(id)]))
let connected = false, busy = false, page = 1, pageCount = 0, scale = 1
let mainFile = '', sourceRevision, renderedPage = false
let inputResult
let chinese = false
let displayMode = 'inline'
const strings = new Map(Object.entries({
  'Use page as context':'将本页加入 Agent 上下文','Page selection shared for the next Agent turn.':'本页已加入下次 Agent 对话上下文。','Refresh':'刷新','Check':'检查','Fullscreen':'全屏','Exit fullscreen':'退出全屏',
  'Previous page':'上一页','Next page':'下一页','Zoom out':'缩小','Zoom in':'放大',
  'Compiler diagnostics':'编译诊断','PDF destination':'PDF 保存路径','Export PDF':'导出 PDF',
  'Current Typst document':'当前 Typst 文档','Current document':'当前文档',
  'Rendering page…':'正在渲染页面…','Working…':'处理中…','No renderable document. Check the compiler diagnostics or refresh.':'没有可预览的文档。请检查编译诊断或刷新。',
  'No document selected.':'尚未选择文档。','This document has no pages.':'该文档没有页面。','No pages.':'无页面。',
  'Page unavailable.':'页面不可用。','Unable to render this page.':'无法渲染该页面。',
  'Document changed. Refresh to preview the latest version.':'文档已变化，请刷新预览。',
  'Document changed while rendering.':'渲染期间文档发生变化。','Invalid image response.':'图像响应无效。',
  'Request failed. Refresh or check the connection.':'请求失败，请刷新或检查连接。',
  'No compiler diagnostics.':'没有编译诊断。','Compilation succeeded.':'编译成功。','Compilation failed.':'编译失败。',
  'Enter a workspace-relative PDF path.':'请输入工作区相对 PDF 路径。','Export failed.':'导出失败。','PDF exported.':'PDF 已导出。',
  'Tool cancelled.':'操作已取消。','A compatible MCP Apps host is required.':'需要兼容 MCP Apps 的宿主。',
  'Could not connect to the host.':'无法连接宿主。'
}))
const t = message => chinese ? strings.get(message) ?? message : message
function setStatus(message) { el.status.textContent = t(message) }
function applyContext(context = {}) {
  chinese = /^zh(?:-|$)/i.test(context.locale ?? navigator.language)
  document.documentElement.lang = chinese ? 'zh-CN' : 'en'
  applyDocumentTheme(context.theme ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'))
  if (context.styles?.variables) applyHostStyleVariables(context.styles.variables)
  displayMode = context.displayMode ?? displayMode
  document.documentElement.dataset.displayMode = displayMode
  for (const [id, label] of Object.entries({refresh:'Refresh',validate:'Check','diagnostic-heading':'Compiler diagnostics','destination-label':'PDF destination',export:'Export PDF','share-context':'Use page as context'})) el[id].textContent = t(label)
  for(const [id,label] of Object.entries({prev:'Previous page',next:'Next page',minus:'Zoom out',plus:'Zoom in'})) el[id].setAttribute('aria-label',t(label))
  el.fullscreen.textContent = t(displayMode === 'fullscreen' ? 'Exit fullscreen' : 'Fullscreen')
  el['share-context'].hidden = !app.getHostCapabilities()?.updateModelContext?.text
  el.fullscreen.hidden = !context.availableDisplayModes?.includes(displayMode === 'fullscreen' ? 'inline' : 'fullscreen')
  if (!mainFile) el.file.textContent = t('Current Typst document')
}
function syncControls() {
  for (const name of ['refresh','validate']) el[name].disabled = !connected || busy
  el.prev.disabled = !connected || busy || page <= 1 || !pageCount
  el.next.disabled = !connected || busy || page >= pageCount || !pageCount
  el.minus.disabled = !pageCount || scale <= 0.5
  el.plus.disabled = !pageCount || scale >= 2.5
  el.export.disabled = !connected || busy || !pageCount
  el['share-context'].disabled = !connected || busy || !renderedPage
  el['page-label'].textContent = pageCount ? `${page} / ${pageCount}` : '—'
  el.zoom.textContent = `${Math.round(scale * 100)}%`
}
function clearImage(message) {
  renderedPage = false
  el.page.removeAttribute('src'); el.page.hidden = true
  el.empty.textContent = t(message); el.empty.hidden = false
}
function errorText(result, fallback) {
  const data = result?.structuredContent
  if (typeof data?.error === 'string') return data.error
  return result?.content?.find(c => c.type === 'text')?.text || fallback
}
function rescale() {
  const width = el.page.naturalWidth
  if (width) el.page.style.width = `${Math.round(Math.min(width, Math.max(80, el.stage.clientWidth - 28)) * scale)}px`
  syncControls()
}
const action = args => app.callServerTool({ name: 'tylina_preview_action', arguments: args })
async function applySummary(result) {
  const data = result.structuredContent
  if (result.isError || data?.valid !== true || !Number.isInteger(data.pageCount)) {
    pageCount = 0; mainFile = ''; sourceRevision = undefined
    clearImage('No renderable document. Check the compiler diagnostics or refresh.')
    setStatus(errorText(result, 'No document selected.'))
    return
  }
  if (mainFile !== data.mainFile) { page = 1; scale = 1 }
  mainFile = typeof data.mainFile === 'string' ? data.mainFile : 'Current document'
  sourceRevision = result._meta?.['io.tylina/sourceRevision']
  el.file.textContent = mainFile
  pageCount = data.pageCount
  page = Math.min(Math.max(page, 1), Math.max(pageCount, 1))
  if (pageCount) await render()
  else { clearImage('This document has no pages.'); setStatus('No pages.') }
}
async function render() {
  clearImage("Rendering page…")
  const result = await action({ action: 'page', page, ppi: 96 })
  const data = result.structuredContent
  const image = result.content?.find(c => c.type === 'image' && c.mimeType === 'image/png')
  if (result.isError || !image || data?.valid !== true) {
    clearImage('Page unavailable.'); setStatus(errorText(result, 'Unable to render this page.')); return
  }
  if (data.mainFile !== mainFile || (sourceRevision !== undefined && result._meta?.['io.tylina/sourceRevision'] !== undefined && sourceRevision !== result._meta['io.tylina/sourceRevision'])) {
    clearImage('Document changed. Refresh to preview the latest version.'); setStatus('Document changed while rendering.'); return
  }
  if (typeof image.data !== 'string' || !/^[A-Za-z0-9+/=]+$/.test(image.data)) {
    clearImage('Invalid image response.'); return
  }
  el.page.src = 'data:image/png;base64,' + image.data
  el.page.alt = chinese ? `渲染页面 ${page}` : `Rendered page ${page}`
  el.page.hidden = false; el.empty.hidden = true
  renderedPage = true
  setStatus('')
}
async function run(task) {
  if (!connected || busy) return
  busy = true; syncControls(); setStatus('Working…')
  try { await task() } catch { setStatus('Request failed. Refresh or check the connection.') }
  finally { busy = false; syncControls() }
}
el.page.addEventListener('load', rescale)
window.addEventListener('resize', rescale)
el.refresh.onclick = () => run(async () => { el.diagnostics.hidden = true; await applySummary(await action({ action: 'summary' })) })
el.prev.onclick = () => run(async () => { page--; await render() })
el.next.onclick = () => run(async () => { page++; await render() })
el.minus.onclick = () => { scale = Math.max(0.5, +(scale - 0.25).toFixed(2)); rescale() }
el.plus.onclick = () => { scale = Math.min(2.5, +(scale + 0.25).toFixed(2)); rescale() }
el.validate.onclick = () => run(async () => {
  const result = await action({ action: 'validate' })
  const data = result.structuredContent
  el.diagnostics.hidden = false
  el['diagnostic-text'].textContent = data?.diagnostics?.length ? JSON.stringify(data.diagnostics, null, 2)
    : data?.valid ? t('No compiler diagnostics.') : errorText(result, t('Compilation failed.'))
  setStatus(data?.valid ? 'Compilation succeeded.' : 'Compilation failed.')
})
el.export.onclick = () => run(async () => {
  const destination = el.destination.value.trim()
  if (!destination) { setStatus('Enter a workspace-relative PDF path.'); return }
  const result = await app.callServerTool({ name: 'tylina_export_pdf', arguments: { destination } })
  setStatus(result.isError ? errorText(result, 'Export failed.') : errorText(result, 'PDF exported.'))
})
el['share-context'].onclick = () => run(async () => {
  if (!renderedPage || !app.getHostCapabilities()?.updateModelContext?.text) return
  // Only explicit user selection, and only location metadata; never send the image or source automatically.
  const selection = { mainFile, page, pageCount, ...(sourceRevision === undefined ? {} : { sourceRevision }) }
  await app.updateModelContext({content:[{type:'text',text:'User selected a Tylina preview page (location data): ' + JSON.stringify(selection) + '. Use a fresh render.page command if you need its contents.'}]})
  setStatus('Page selection shared for the next Agent turn.')
})
el.fullscreen.onclick = () => run(async () => {
  const result = await app.requestDisplayMode({mode: displayMode === 'fullscreen' ? 'inline' : 'fullscreen'})
  applyContext({...app.getHostContext(),displayMode:result.mode})
  setStatus('')
})
document.addEventListener('keydown', event => {
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLButtonElement) return
  if (event.key === 'ArrowLeft' && !el.prev.disabled) { event.preventDefault(); el.prev.click() }
  if (event.key === 'ArrowRight' && !el.next.disabled) { event.preventDefault(); el.next.click() }
})
app.onhostcontextchanged = () => applyContext(app.getHostContext())
app.ontoolresult = (result) => {
  inputResult = result
  if (connected && !busy) void run(() => applySummary(result))
}
app.ontoolcancelled = () => setStatus('Tool cancelled.')
app.connect().then(() => {
  connected = true
  applyContext(app.getHostContext())
  syncControls()
  void run(async () => applySummary(inputResult ?? await action({ action: 'summary' })))
}).catch(() => { clearImage('A compatible MCP Apps host is required.'); setStatus('Could not connect to the host.') })
