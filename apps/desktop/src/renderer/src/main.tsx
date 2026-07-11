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

const initialEditorState = window.tylina?.documentIntelligence
  ? createInitialLoadingEditorState()
  : createInitialEditorState()
const editorSourceRuntime = new EditorSourceRuntime({
  workspace: initialEditorState.workspace
})

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App
      initialEditorState={initialEditorState}
      editorSourceRuntime={editorSourceRuntime}
    />
  </React.StrictMode>
)

if (import.meta.hot) {
  import.meta.hot.dispose(() => editorSourceRuntime.dispose())
}
