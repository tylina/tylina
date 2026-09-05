import type * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import type { SourceEditorDiagnosticMarker } from '../language-service/bridge'
import type { SourceEditorLanguageServiceSession } from '../language-service/session'
import type { SourceEditorDocument } from '../model'
import { registerMonacoSourceEditorLanguageProviders } from './language-providers'

export interface SourceEditorLanguageProviderBinding {
  sourceDocumentRef: { current: SourceEditorDocument }
  languageServiceSessionRef: { current: SourceEditorLanguageServiceSession | null }
  diagnosticMarkersRef: { current: SourceEditorDiagnosticMarker[] }
}

export interface SourceEditorLanguageProviderHandle extends monaco.IDisposable {
  activate(): void
}

const bindings: SourceEditorLanguageProviderBinding[] = []
let activeBinding: SourceEditorLanguageProviderBinding | null = null
let providerDisposables: monaco.IDisposable[] | null = null

const activeSourceDocumentRef = {
  get current(): SourceEditorDocument {
    if (!activeBinding) throw new Error('No active source editing surface')
    return activeBinding.sourceDocumentRef.current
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

export function bindSourceEditorLanguageProviders({
  languageId,
  binding
}: {
  languageId: string
  binding: SourceEditorLanguageProviderBinding
}): SourceEditorLanguageProviderHandle {
  if (!providerDisposables) {
    providerDisposables = registerMonacoSourceEditorLanguageProviders({
      languageId,
      sourceDocumentRef: activeSourceDocumentRef,
      languageServiceSessionRef: activeLanguageServiceSessionRef,
      diagnosticMarkersRef: activeDiagnosticMarkersRef
    })
  }
  bindings.push(binding)
  activeBinding ??= binding

  return {
    activate() {
      activeBinding = binding
    },
    dispose() {
      const index = bindings.indexOf(binding)
      if (index >= 0) bindings.splice(index, 1)
      if (activeBinding === binding) activeBinding = bindings.at(-1) ?? null
      if (bindings.length > 0) return
      for (const disposable of providerDisposables ?? []) disposable.dispose()
      providerDisposables = null
    }
  }
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    bindings.length = 0
    activeBinding = null
    for (const disposable of providerDisposables ?? []) disposable.dispose()
    providerDisposables = null
  })
}
