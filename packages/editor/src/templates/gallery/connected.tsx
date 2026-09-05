import { useMemo, type ComponentProps, type Dispatch, type MutableRefObject, type SetStateAction } from 'react'
import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import type { EditorState } from '../../editor/state'
import type { MonacoWorkspaceSourceRepository } from '../../editor/source-repository/monaco-workspace-source-repository'
import { captureTemplateInsertion } from '../insertion'
import { TemplateGalleryModal } from './ui'

export function ConnectedTemplateGallery({ stateRef, setState, repository, provider, ...props }:
  ComponentProps<typeof TemplateGalleryModal> & {
    stateRef: MutableRefObject<EditorState>
    setState: Dispatch<SetStateAction<EditorState>>
    repository(): MonacoWorkspaceSourceRepository
    provider: TylinaApi['documentIntelligence'] | undefined
  }) {
  // Capture before the modal takes focus, once for each open lifetime.
  const insert = useMemo(() => props.isOpen && provider ? captureTemplateInsertion({
    repository, provider, setState, getState: () => stateRef.current
  }) : null, [props.isOpen])
  return <TemplateGalleryModal {...props} onInsert={insert ? (template, signal) => insert(props.api, template, signal) : null} />
}
