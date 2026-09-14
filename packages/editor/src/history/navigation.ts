import { createContext, useContext } from 'react'
import type { GitParagraphHistoryAnchor } from '../git/paragraph-history'

/** App-owned navigation lets Git and Agent open the same version review surface. */
export const HistoryNavigationContext = createContext<((
  rootPath: string,
  oid?: string,
  paragraph?: GitParagraphHistoryAnchor
) => void) | null>(null)
export const useGitHistoryNavigation = () => useContext(HistoryNavigationContext)
