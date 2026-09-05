import {
  useCallback,
  useEffect,
  useRef,
  useState
} from 'react'
import type {
  DragEvent as ReactDragEvent,
  RefObject
} from 'react'

import type {
  WorkspaceAgentPromptAttachment
} from '@tylina/editor-host/workspace-agent'
import { useI18n } from '../app/locale'
import {
  TYLINA_WORKSPACE_ENTRY_DRAG_TYPE
} from '../workspace/file-tree-model'
import {
  isWorkspaceAgentAttachmentDrag,
  resolveWorkspaceAgentAttachmentDrop,
  type WorkspaceAgentAttachmentCandidate
} from './attachments'

export function useWorkspaceAgentComposerAttachments({
  sessionId,
  canCompose,
  sessionWorkspaceRootPath,
  isSessionForCurrentWorkspace,
  candidates,
  attachments,
  inputRef,
  appendAttachment,
  setLocalError
}: {
  sessionId: string | null
  canCompose: boolean
  sessionWorkspaceRootPath: string
  isSessionForCurrentWorkspace: boolean
  candidates: WorkspaceAgentAttachmentCandidate[]
  attachments: WorkspaceAgentPromptAttachment[]
  inputRef: RefObject<HTMLTextAreaElement | null>
  appendAttachment(attachment: WorkspaceAgentPromptAttachment): void
  setLocalError(error: string | null): void
}) {
  const { t } = useI18n()
  const dragDepthRef = useRef(0)
  const [isDropActive, setIsDropActive] = useState(false)
  const [isPickerOpen, setIsPickerOpen] = useState(false)

  const closePicker = useCallback((restorePromptFocus = false): void => {
    setIsPickerOpen(false)
    if (restorePromptFocus) {
      window.requestAnimationFrame(() => inputRef.current?.focus())
    }
  }, [inputRef])

  useEffect(() => {
    dragDepthRef.current = 0
    setIsDropActive(false)
    setIsPickerOpen(false)
  }, [sessionId])

  useEffect(() => {
    if (!isSessionForCurrentWorkspace) setIsPickerOpen(false)
  }, [isSessionForCurrentWorkspace])

  const attachCandidate = useCallback((
    candidate: WorkspaceAgentAttachmentCandidate
  ): void => {
    if (!isSessionForCurrentWorkspace) {
      setLocalError(t('agent.attachmentWrongWorkspace'))
      return
    }
    appendAttachment({
      kind: 'workspace-entry',
      path: candidate.path,
      entryKind: candidate.entryKind
    })
    setLocalError(null)
  }, [
    appendAttachment,
    isSessionForCurrentWorkspace,
    setLocalError,
    t
  ])

  const handleDragEnter = (
    event: ReactDragEvent<HTMLFormElement>
  ): void => {
    if (!isWorkspaceAgentAttachmentDrag(event.dataTransfer.types)) return
    event.preventDefault()
    setIsPickerOpen(false)
    dragDepthRef.current += 1
    setIsDropActive(true)
  }

  const handleDragOver = (
    event: ReactDragEvent<HTMLFormElement>
  ): void => {
    if (!isWorkspaceAgentAttachmentDrag(event.dataTransfer.types)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  }

  const handleDragLeave = (): void => {
    if (dragDepthRef.current === 0) return
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
    if (dragDepthRef.current === 0) setIsDropActive(false)
  }

  const handleDrop = (
    event: ReactDragEvent<HTMLFormElement>
  ): void => {
    if (!isWorkspaceAgentAttachmentDrag(event.dataTransfer.types)) return
    event.preventDefault()
    event.stopPropagation()
    dragDepthRef.current = 0
    setIsDropActive(false)
    const result = resolveWorkspaceAgentAttachmentDrop({
      data: event.dataTransfer.getData(TYLINA_WORKSPACE_ENTRY_DRAG_TYPE),
      workspaceRootPath: sessionWorkspaceRootPath
    })
    if (result.status !== 'resolved') {
      setLocalError(t(
        result.status === 'wrong-workspace'
          ? 'agent.attachmentWrongWorkspace'
          : 'agent.attachmentInvalid'
      ))
      return
    }
    appendAttachment(result.attachment)
    setLocalError(null)
    window.requestAnimationFrame(() => inputRef.current?.focus())
  }

  return {
    attachments,
    candidates,
    isDropActive,
    isPickerOpen,
    openPicker: () => setIsPickerOpen(true),
    togglePicker: () => setIsPickerOpen((current) => !current),
    closePicker,
    attachCandidate,
    handleDragEnter,
    handleDragOver,
    handleDragLeave,
    handleDrop,
    canOpenPicker: canCompose && isSessionForCurrentWorkspace
  }
}
