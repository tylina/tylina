import React from 'react'
import ReactDOM from 'react-dom/client'
import { App } from './App'
import {
  createInitialEditorState,
  createInitialLoadingEditorState
} from './editor/state'
import { EditorSourceRuntime } from './editor/source-repository/editor-source-runtime'
import './styles.css'
import './templates/gallery/styles.css'
import './export/styles.css'
import './symbols/styles.css'
import './images/styles.css'
import { LocaleProvider } from './app/locale'
import { RootErrorBoundary } from './app/root-error-boundary'

const initialEditorState = window.tylina?.documentIntelligence
  ? createInitialLoadingEditorState()
  : createInitialEditorState()
const editorSourceRuntime = new EditorSourceRuntime({
  workspace: initialEditorState.workspace
})

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <LocaleProvider>
      <RootErrorBoundary>
        <App
          initialEditorState={initialEditorState}
          editorSourceRuntime={editorSourceRuntime}
        />
      </RootErrorBoundary>
    </LocaleProvider>
  </React.StrictMode>
)

window.requestAnimationFrame(() => {
  void import('./source-editor/monaco/typst-config')
    .then(({ configureMonaco, TYLINA_TYPST_LANGUAGE_ID }) => {
      configureMonaco()
      editorSourceRuntime.setLanguageId(TYLINA_TYPST_LANGUAGE_ID)
    })
    .catch((error: unknown) => {
      console.error('Failed to initialize Typst source highlighting', error)
    })
})

if (import.meta.hot) {
  import.meta.hot.dispose(() => editorSourceRuntime.dispose())
}
