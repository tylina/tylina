/// <reference path="./vite-env.d.ts" />
/// <reference path="./global.d.ts" />
/// <reference path="./tabler-icons.d.ts" />
import React from 'react'
import { createRoot } from 'react-dom/client'
import type { EditorHost } from '@tylina/editor-host'
import { useAppViewModel } from './App'
import { useEditorHost } from './app/editor-host'
import { useInterfaceTextScale } from './app/typography'
import { AppSurface } from './app/app-surface'
import { EditorHostProvider } from './app/editor-host'
import { LocaleProvider } from './app/locale'
import { RootErrorBoundary } from './app/root-error-boundary'
import { createInitialEditorState, createInitialLoadingEditorState } from './editor/state'
import { EditorSourceRuntime } from './editor/source-repository/editor-source-runtime'
import './styles.css'
import './templates/gallery/styles.css'
import './export/styles.css'
import './symbols/styles.css'
import './images/styles.css'

function EditorApplication(props: Parameters<typeof useAppViewModel>[0]) {
  useInterfaceTextScale(useEditorHost()?.editorSettings)
  return <AppSurface {...useAppViewModel(props)} />
}

/** Each editor browsing context owns its host, source models, and React lifecycle. */
export function mountEditorWindow(element: HTMLElement, host: EditorHost) {
  const initialEditorState = host.documentIntelligence
    ? createInitialLoadingEditorState()
    : createInitialEditorState()
  const editorSourceRuntime = new EditorSourceRuntime({ workspace: initialEditorState.workspace })
  const root = createRoot(element)
  let disposed = false
  root.render(
    <React.StrictMode>
      <EditorHostProvider host={host}>
        <LocaleProvider>
          <RootErrorBoundary>
            <EditorApplication initialEditorState={initialEditorState} editorSourceRuntime={editorSourceRuntime} />
          </RootErrorBoundary>
        </LocaleProvider>
      </EditorHostProvider>
    </React.StrictMode>
  )
  const initialization = requestAnimationFrame(() => {
    void import('./source-editor/monaco/typst-config')
      .then(({ configureMonaco, TYLINA_TYPST_LANGUAGE_ID }) => {
        if (disposed) return
        configureMonaco()
        editorSourceRuntime.setLanguageId(TYLINA_TYPST_LANGUAGE_ID)
      })
      .catch((error: unknown) => console.error('Failed to initialize Typst highlighting', error))
  })
  return {
    dispose() {
      if (disposed) return
      disposed = true
      cancelAnimationFrame(initialization)
      root.unmount()
      editorSourceRuntime.dispose()
    }
  }
}
