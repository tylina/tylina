import { withDesktopModelConnections } from './model-connections'
import { prepareMonacoLocale } from '@tylina/editor/monaco-locale-bootstrap'

try {
  await prepareMonacoLocale()
} catch (error) {
  // A missing locale asset must not prevent the document editor from opening.
  console.warn('Could not load the Monaco locale; using default labels', error)
}
const { mountEditorWindow } = await import('@tylina/editor')
const editor = mountEditorWindow(document.getElementById('root') as HTMLElement, window.tylina ? withDesktopModelConnections(window.tylina) : {})
if (import.meta.hot) import.meta.hot.dispose(() => editor.dispose())
