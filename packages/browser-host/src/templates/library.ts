import type { TemplateCatalogPackage, TemplateGalleryState } from '@tylina/editor-host/template-gallery'
import { createDefaultTemplateGalleryState, createTemplateRecentEntry, mergeTemplateRecents,
  normalizeTemplateGalleryState } from '@tylina/templates/state'
import { createEvent } from '../events'

export function createTemplateLibrary() {
  const changed = createEvent<TemplateGalleryState>()
  let state = createDefaultTemplateGalleryState(Date.now())
  const key = 'tylina.templateLibrary'
  try {
    const stored = localStorage.getItem(key)
    if (stored) state = normalizeTemplateGalleryState(stored, Date.now())
  } catch { /* Preferences remain usable for embeddings without browser storage. */ }
  const save = (next: TemplateGalleryState) => {
    state = normalizeTemplateGalleryState(next, Date.now())
    try { localStorage.setItem(key, JSON.stringify(state)) } catch { /* Session-local preferences. */ }
    changed.emit(state)
    return structuredClone(state)
  }
  return {
    read: () => structuredClone(state), subscribe: changed.subscribe,
    favorite(template: TemplateCatalogPackage, favorite: boolean) {
      const favorites = new Set(state.favoriteTemplateSpecs)
      if (favorite) favorites.add(template.spec); else favorites.delete(template.spec)
      return save({ ...state, updatedAt: Date.now(), favoriteTemplateSpecs: [...favorites],
        favoriteTemplates: favorite ? mergeTemplateRecents([createTemplateRecentEntry(template, Date.now()), ...state.favoriteTemplates], 24)
          : state.favoriteTemplates.filter((item) => item.spec !== template.spec) })
    },
    recent(template: TemplateCatalogPackage) {
      save({ ...state, updatedAt: Date.now(), recentTemplates: mergeTemplateRecents([
        createTemplateRecentEntry(template, Date.now()), ...state.recentTemplates
      ]) })
    }, dispose: changed.clear
  }
}
