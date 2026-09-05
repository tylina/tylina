import { mountEditorWindow } from '@tylina/editor'

const editor = mountEditorWindow(document.getElementById('root') as HTMLElement, window.tylina ?? {})
if (import.meta.hot) import.meta.hot.dispose(() => editor.dispose())
