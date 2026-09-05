import { createContext, useContext, type ReactNode } from 'react'
import type { EditorHost } from '@tylina/editor-host'

const HostContext = createContext<EditorHost | undefined>(undefined)

export function EditorHostProvider({ host, children }: {
  host: EditorHost | undefined
  children: ReactNode
}) {
  return <HostContext.Provider value={host}>{children}</HostContext.Provider>
}

export function useEditorHost(): EditorHost | undefined {
  return useContext(HostContext)
}
