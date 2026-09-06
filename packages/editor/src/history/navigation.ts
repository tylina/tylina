import { createContext, useContext } from 'react'

/** App-owned navigation lets Git and Agent open the same version review surface. */
export const HistoryNavigationContext = createContext<((rootPath: string, oid?: string) => void) | null>(null)
export const useGitHistoryNavigation = () => useContext(HistoryNavigationContext)
