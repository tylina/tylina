import { useState } from 'react'

export type ReferenceSidebarView = 'bibliography' | 'labels'
const key = 'tylina.referenceSidebarView'

export function useReferenceSidebarView() {
  const [view, updateView] = useState<ReferenceSidebarView>(() => {
    try { return localStorage.getItem(key) === 'labels' ? 'labels' : 'bibliography' }
    catch { return 'bibliography' }
  })
  return { view, setView(next: ReferenceSidebarView) {
    updateView(next)
    try { localStorage.setItem(key, next) } catch { /* Keep the view usable without preferences storage. */ }
  } }
}
