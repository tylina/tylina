import IconCheck from '@tabler/icons-react/dist/esm/icons/IconCheck.mjs'
import IconFile from '@tabler/icons-react/dist/esm/icons/IconFile.mjs'
import IconFolder from '@tabler/icons-react/dist/esm/icons/IconFolder.mjs'
import IconSearch from '@tabler/icons-react/dist/esm/icons/IconSearch.mjs'
import {
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import type { JSX, KeyboardEvent as ReactKeyboardEvent } from 'react'

import type { WorkspaceAgentPromptAttachment } from '@tylina/editor-host/workspace-agent'
import { useI18n } from '../app/locale'
import {
  filterWorkspaceAgentAttachmentCandidates,
  type WorkspaceAgentAttachmentCandidate
} from './attachments'

export function WorkspaceAgentAttachmentPicker({
  candidates,
  attachments,
  onAttach,
  onRequestClose
}: {
  candidates: WorkspaceAgentAttachmentCandidate[]
  attachments: WorkspaceAgentPromptAttachment[]
  onAttach(candidate: WorkspaceAgentAttachmentCandidate): void
  onRequestClose(restorePromptFocus: boolean): void
}): JSX.Element {
  const { t } = useI18n()
  const rootRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const resultsRef = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const results = useMemo(
    () => filterWorkspaceAgentAttachmentCandidates(candidates, query),
    [candidates, query]
  )
  const attachedPaths = useMemo(
    () => new Set(
      attachments
        .filter((attachment) => attachment.kind === 'workspace-entry')
        .map((attachment) => `${attachment.entryKind}:${attachment.path}`)
    ),
    [attachments]
  )

  useEffect(() => {
    searchRef.current?.focus()
  }, [])

  useEffect(() => {
    setActiveIndex(0)
  }, [query])

  useEffect(() => {
    const list = resultsRef.current
    const item = list?.children.item(activeIndex)
    if (!(list && item instanceof HTMLElement)) return
    const itemTop = item.offsetTop
    const itemBottom = itemTop + item.offsetHeight
    if (itemTop < list.scrollTop) {
      list.scrollTop = itemTop
    } else if (itemBottom > list.scrollTop + list.clientHeight) {
      list.scrollTop = itemBottom - list.clientHeight
    }
  }, [activeIndex, results])

  useEffect(() => {
    const handleOutsidePointer = (event: PointerEvent): void => {
      if (
        event.target instanceof Node &&
        !(event.target instanceof Element &&
          event.target.closest('[data-agent-attachment-picker-trigger]')) &&
        !rootRef.current?.contains(event.target)
      ) {
        onRequestClose(false)
      }
    }
    document.addEventListener('pointerdown', handleOutsidePointer)
    return () => document.removeEventListener('pointerdown', handleOutsidePointer)
  }, [onRequestClose])

  const attachActiveResult = (): void => {
    const candidate = results[Math.min(activeIndex, results.length - 1)]
    if (!candidate) return
    onAttach(candidate)
    window.requestAnimationFrame(() => searchRef.current?.focus())
  }

  const handleSearchKeyDown = (
    event: ReactKeyboardEvent<HTMLInputElement>
  ): void => {
    if (event.key === 'Escape') {
      event.preventDefault()
      onRequestClose(true)
      return
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (results.length === 0) return
      const direction = event.key === 'ArrowDown' ? 1 : -1
      setActiveIndex((current) =>
        (current + direction + results.length) % results.length
      )
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      attachActiveResult()
    }
  }

  return (
    <div
      ref={rootRef}
      className="workspaceAgentAttachmentPicker"
      role="dialog"
      aria-label={t('agent.attachmentPickerTitle')}
    >
      <label className="workspaceAgentAttachmentSearch">
        <IconSearch size={15} stroke={1.7} aria-hidden="true" />
        <input
          ref={searchRef}
          value={query}
          aria-label={t('agent.attachmentSearch')}
          aria-controls="workspace-agent-attachment-results"
          aria-activedescendant={
            results[activeIndex]
              ? `workspace-agent-attachment-result-${activeIndex}`
              : undefined
          }
          placeholder={t('agent.attachmentSearch')}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={handleSearchKeyDown}
        />
        <kbd>Esc</kbd>
      </label>
      <div className="workspaceAgentAttachmentPickerHeading">
        <strong>{t('agent.attachmentPickerTitle')}</strong>
        <span>{t('agent.attachmentPickerHint')}</span>
      </div>
      <div
        ref={resultsRef}
        id="workspace-agent-attachment-results"
        className="workspaceAgentAttachmentResults"
        role="listbox"
      >
        {results.length > 0 ? results.map((candidate, index) => {
          const isAttached = attachedPaths.has(
            `${candidate.entryKind}:${candidate.path}`
          )
          const isActive = index === activeIndex
          return (
            <button
              key={`${candidate.entryKind}:${candidate.path}`}
              id={`workspace-agent-attachment-result-${index}`}
              type="button"
              role="option"
              aria-selected={isAttached}
              data-active={isActive ? 'true' : undefined}
              data-agent-attachment-candidate={candidate.path}
              onPointerEnter={() => setActiveIndex(index)}
              onClick={() => onAttach(candidate)}
            >
              <span className="workspaceAgentAttachmentResultIcon" aria-hidden="true">
                {candidate.entryKind === 'folder'
                  ? <IconFolder size={15} stroke={1.7} />
                  : <IconFile size={15} stroke={1.7} />}
              </span>
              <span className="workspaceAgentAttachmentResultText">
                <strong>{candidate.name}</strong>
                <small>{candidate.path}</small>
              </span>
              {isAttached ? (
                <IconCheck
                  className="workspaceAgentAttachmentResultCheck"
                  size={14}
                  stroke={2}
                  aria-hidden="true"
                />
              ) : null}
            </button>
          )
        }) : (
          <div className="workspaceAgentAttachmentEmpty">
            {t(candidates.length === 0
              ? 'agent.attachmentPickerUnavailable'
              : 'agent.attachmentPickerNoResults')}
          </div>
        )}
      </div>
    </div>
  )
}
