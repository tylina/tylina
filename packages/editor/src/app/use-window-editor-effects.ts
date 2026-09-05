import { useEffect } from 'react'
import type { Dispatch, SetStateAction } from 'react'

import type { TemplateGalleryApi } from '@tylina/editor-host/template-gallery'
import {
  createRenderedEventDetail,
  emitRenderedEvent,
  subscribeRenderedSnapshotRequests,
  type EditorState
} from '../editor/state'
import { createWindowDocumentTitle } from './chrome'

export function useWindowEditorEffects({
  activeWorkspaceTitle,
  editorState,
  templateGallery,
  setTemplateGalleryInitialSelectedSpec,
  setIsTemplateGalleryOpen
}: {
  activeWorkspaceTitle: string
  editorState: EditorState
  templateGallery: TemplateGalleryApi | undefined
  setTemplateGalleryInitialSelectedSpec: Dispatch<SetStateAction<string | null>>
  setIsTemplateGalleryOpen: Dispatch<SetStateAction<boolean>>
}): void {
  useEffect(() => {
    document.title = createWindowDocumentTitle(activeWorkspaceTitle)
  }, [activeWorkspaceTitle])

  useEffect(() => {
    if (!templateGallery) return
    return templateGallery.onShowBrowser((payload) => {
      setTemplateGalleryInitialSelectedSpec(payload?.spec ?? null)
      setIsTemplateGalleryOpen(true)
    })
  }, [
    setIsTemplateGalleryOpen,
    setTemplateGalleryInitialSelectedSpec,
    templateGallery
  ])

  useEffect(() => {
    emitRenderedEvent(window, createRenderedEventDetail(editorState))
  }, [editorState])

  useEffect(() => subscribeRenderedSnapshotRequests(
    window,
    () => createRenderedEventDetail(editorState)
  ), [editorState])
}
