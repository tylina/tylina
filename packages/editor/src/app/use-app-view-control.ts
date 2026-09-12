import type { Dispatch, MutableRefObject, SetStateAction } from 'react'
import type { TylinaViewState } from '@tylina/editor-host/view-control'
import { useEditorHost } from './editor-host'
import { useViewControl } from '../document-tools/use-view-control'
import { setEditorMode, type EditorState } from '../editor/state'

export function useAppViewControl(options: {
  scope: string
  state: TylinaViewState
  editorStateRef: MutableRefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  hasTransientEditor(): boolean
  setSlidesModeEnabled(value: boolean): void
  setWorkspaceSidebarCollapsed(value: boolean): void
  setIsTemplateGalleryOpen(value: boolean): void
  setTemplateGalleryInitialSelectedSpec(value: string | null): void
}) {
  const sourceNavigation = useEditorHost()?.sourceNavigation
  const control = useViewControl({ scope: options.scope, state: options.state, apply(change) {
    if (change.target === 'mode' || change.target === 'slides' ||
      (change.target === 'history' && change.value !== 'closed') ||
      (change.target === 'sidebarTool' && change.value === 'git') ||
      (['templates', 'agent', 'terminal'].includes(change.target) && change.value === true)) {
      const editor = options.editorStateRef.current
      if (options.hasTransientEditor() || editor.documentComposition || editor.documentNodeDragPreview ||
        editor.activeEditingSurface === 'preamble') {
        throw new Error('Finish the active composition or temporary editor before changing document views')
      }
    }
    switch (change.target) {
      case 'mode':
        if (change.value === 'split' && sourceNavigation) { sourceNavigation.open({}); break }
        options.setEditorState((state) => setEditorMode(state, change.value)); break
      case 'slides': options.setSlidesModeEnabled(change.value); break
      case 'workspace': options.setWorkspaceSidebarCollapsed(!change.value); break
      case 'templates':
        if (change.value) options.setTemplateGalleryInitialSelectedSpec(null)
        options.setIsTemplateGalleryOpen(change.value)
        break
      case 'agent': case 'terminal': case 'workspaceView': case 'sidebarTool': case 'history': case 'zoom':
        control.applyOwned(change.target, change.value); break
    }
  } })
  return control
}
