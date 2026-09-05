import type * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import type { SourceEditorDiagnosticMarker } from '../../source-editor/language-service/bridge'
import type { SourceEditorLanguageServiceSession } from '../../source-editor/language-service/session'
import type { SourceLensLanguageContext } from '../language-context'
import { registerSourceLensMonacoLanguageProviders } from './language-providers'

interface SourceLensLanguageProviderBinding {
  modelRef: { current: monaco.editor.ITextModel | null }
  languageContextRef: { current: SourceLensLanguageContext | null }
  languageServiceSessionRef: { current: SourceEditorLanguageServiceSession | null }
  diagnosticMarkersRef: { current: SourceEditorDiagnosticMarker[] }
}

let activeBinding: SourceLensLanguageProviderBinding | null = null
let providerDisposables: monaco.IDisposable[] | null = null

const activeModelRef = {
  get current(): monaco.editor.ITextModel | null {
    return activeBinding?.modelRef.current ?? null
  }
}
const activeLanguageContextRef = {
  get current(): SourceLensLanguageContext | null {
    return activeBinding?.languageContextRef.current ?? null
  }
}
const activeLanguageServiceSessionRef = {
  get current(): SourceEditorLanguageServiceSession | null {
    return activeBinding?.languageServiceSessionRef.current ?? null
  }
}
const activeDiagnosticMarkersRef = {
  get current(): SourceEditorDiagnosticMarker[] {
    return activeBinding?.diagnosticMarkersRef.current ?? []
  }
}

export function bindSourceLensMonacoLanguageProviders({
  languageId,
  binding
}: {
  languageId: string
  binding: SourceLensLanguageProviderBinding
}): monaco.IDisposable {
  if (!providerDisposables) {
    providerDisposables = registerSourceLensMonacoLanguageProviders({
      languageId,
      modelRef: activeModelRef,
      languageContextRef: activeLanguageContextRef,
      languageServiceSessionRef: activeLanguageServiceSessionRef,
      diagnosticMarkersRef: activeDiagnosticMarkersRef
    })
  }

  activeBinding = binding
  return {
    dispose() {
      if (activeBinding === binding) {
        activeBinding = null
      }
    }
  }
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    activeBinding = null
    for (const disposable of providerDisposables ?? []) {
      disposable.dispose()
    }
    providerDisposables = null
  })
}
