import type { EditorCommandsApi, FormatCommand, InsertImageCommand, InsertMarkupCommand } from '@tylina/editor-host/editor-commands'
import type { ClipboardPasteMode, EditorPasteCommand, EditorClipboardPayload } from '@tylina/editor-host/clipboard'
import type { BrowserWorkspaceSurface } from './workspace/surface'
import { createBrowserImageCommand, readBrowserClipboard, readBrowserClipboardImage, copyBrowserTypst } from './clipboard'
import { showBrowserContextMenu } from './context-menu'
import { createEvent } from './events'
import { translateBrowser as t } from './locale'

export function createBrowserEditorCommands(surface: BrowserWorkspaceSurface, onError: (error: unknown) => void) {
  const commands = { undo: createEvent(), redo: createEvent(), selectAll: createEvent(), format: createEvent<FormatCommand>(),
    formatDocument: createEvent(), insertMarkup: createEvent<InsertMarkupCommand>(), insertImage: createEvent<InsertImageCommand>(),
    paste: createEvent<EditorPasteCommand>(), togglePreambleArea: createEvent(), importContent: createEvent() }
  const lifetime = new AbortController()
  let context: AbortController | undefined
  let pasteRequest: AbortController | undefined
  let point = { x: 8, y: 42 }
  const capturePoint = (event: MouseEvent) => { point = { x: event.clientX, y: event.clientY } }
  document.addEventListener('contextmenu', capturePoint, true)
  const readPaste = async (mode: ClipboardPasteMode) => {
    pasteRequest?.abort()
    const request = new AbortController()
    pasteRequest = request
    const cancel = () => request.abort()
    // Moving focus or editing while permission is pending must not paste into a different target.
    document.addEventListener('pointerdown', cancel, { capture: true, once: true })
    document.addEventListener('keydown', cancel, { capture: true, once: true })
    try {
      return await readBrowserClipboard(mode, request.signal)
    } finally {
      document.removeEventListener('pointerdown', cancel, true)
      document.removeEventListener('keydown', cancel, true)
      if (pasteRequest === request) pasteRequest = undefined
    }
  }
  const api: EditorCommandsApi = {
    onUndo: commands.undo.subscribe, onRedo: commands.redo.subscribe, onSelectAll: commands.selectAll.subscribe,
    onFormat: commands.format.subscribe, onFormatDocument: commands.formatDocument.subscribe,
    onInsertMarkup: commands.insertMarkup.subscribe, onInsertImage: commands.insertImage.subscribe,
    onPaste: commands.paste.subscribe, onTogglePreambleArea: commands.togglePreambleArea.subscribe,
    async showDocumentContextMenu(request) {
      if (lifetime.signal.aborted) return null
      context?.abort(); context = new AbortController()
      const value = await showBrowserContextMenu([
        { label: t('copy'), value: 'copy' as const, disabled: !request.selectedText },
        { label: t('cut'), value: 'cut' as const, disabled: !request.canEdit || !request.selectedText },
        { label: t('paste'), value: 'paste' as const, disabled: !request.canEdit }
      ], point, context.signal)
      if (!value || lifetime.signal.aborted) return null
      try {
        if (value === 'paste') return { command: 'paste', paste: await readPaste('smart') }
        await copyBrowserTypst(request.selectedText)
        return lifetime.signal.aborted ? null : { command: value }
      } catch (error) { if (!(error instanceof DOMException && error.name === 'AbortError')) onError(error); return null }
    }
  }
  return { api, commands,
    contentImport: { onShowTool: commands.importContent.subscribe,
      async readClipboard(eventPayload?: EditorClipboardPayload) {
        lifetime.signal.throwIfAborted()
        return eventPayload ?? (await readBrowserClipboard('smart', lifetime.signal)).payload
      } },
    async paste(mode: ClipboardPasteMode = 'smart') {
      if (lifetime.signal.aborted) return
      try { const result = await readPaste(mode); if (!lifetime.signal.aborted) commands.paste.emit(result) }
      catch (error) { if (!(error instanceof DOMException && error.name === 'AbortError')) onError(error) }
    },
    copy(cut = false) {
      if (lifetime.signal.aborted) return
      if (!document.execCommand(cut ? 'cut' : 'copy')) onError(new Error(t('clipboardFailed')))
    },
    async insertImage(clipboard = false) {
      if (lifetime.signal.aborted) return
      try {
        const file = clipboard ? null : (await surface.chooseFiles({ accept: 'image/*', multiple: false }))?.[0]
        if (!clipboard && !file) return
        const command = clipboard ? await readBrowserClipboardImage() : await createBrowserImageCommand(file!, file!.name)
        if (!lifetime.signal.aborted) commands.insertImage.emit(command)
      } catch { if (!lifetime.signal.aborted) commands.insertImage.emit({ kind: 'error', reason: 'read-failed' }) }
    },
    dispose() { lifetime.abort(); context?.abort(); pasteRequest?.abort();
      document.removeEventListener('contextmenu', capturePoint, true); Object.values(commands).forEach((event) => event.clear()) }
  }
}
