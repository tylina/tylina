import IconAt from '@tabler/icons-react/dist/esm/icons/IconAt.mjs'
import IconCheck from '@tabler/icons-react/dist/esm/icons/IconCheck.mjs'
import IconFile from '@tabler/icons-react/dist/esm/icons/IconFile.mjs'
import IconFolder from '@tabler/icons-react/dist/esm/icons/IconFolder.mjs'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import type {
  JSX,
  KeyboardEvent as ReactKeyboardEvent,
  RefObject
} from 'react'

import type {
  WorkspaceAgentPromptAttachment
} from '@tylina/editor-host/workspace-agent'
import { useI18n } from '../app/locale'
import {
  filterWorkspaceAgentAttachmentCandidates,
  type WorkspaceAgentAttachmentCandidate
} from './attachments'

const CONTEXT_MENTION_PICKER_ID = 'workspace-agent-context-mention'
const MAX_CONTEXT_MENTION_RESULTS = 40
const MAX_CONTEXT_MENTION_QUERY_LENGTH = 256

export interface WorkspaceAgentContextMention {
  start: number
  end: number
  query: string
}

export function useWorkspaceAgentContextMention({
  sessionId,
  prompt,
  candidates,
  attachments,
  disabled,
  inputRef,
  setPrompt,
  onAttach,
  onOpen
}: {
  sessionId: string | null
  prompt: string
  candidates: WorkspaceAgentAttachmentCandidate[]
  attachments: WorkspaceAgentPromptAttachment[]
  disabled: boolean
  inputRef: RefObject<HTMLTextAreaElement | null>
  setPrompt(prompt: string): void
  onAttach(candidate: WorkspaceAgentAttachmentCandidate): void
  onOpen(): void
}) {
  const [caretOffset, setCaretOffset] = useState<number | null>(null)
  const [dismissedKey, setDismissedKey] = useState<string | null>(null)
  const [activeIndex, setActiveIndex] = useState(0)
  const mention = useMemo(
    () => caretOffset === null
      ? null
      : findWorkspaceAgentContextMention(prompt, caretOffset),
    [caretOffset, prompt]
  )
  const mentionKey = mention
    ? `${prompt}\u0000${caretOffset ?? ''}`
    : null
  const results = useMemo(
    () => mention
      ? filterWorkspaceAgentAttachmentCandidates(
          candidates,
          mention.query,
          MAX_CONTEXT_MENTION_RESULTS
        )
      : [],
    [candidates, mention]
  )
  const attachedKeys = useMemo(
    () => new Set(attachments.flatMap((attachment) =>
      attachment.kind === 'workspace-entry'
        ? [`${attachment.entryKind}:${attachment.path}`]
        : []
    )),
    [attachments]
  )
  const isOpen =
    !disabled &&
    mention !== null &&
    mentionKey !== dismissedKey

  useEffect(() => {
    setCaretOffset(null)
    setDismissedKey(null)
    setActiveIndex(0)
  }, [sessionId])

  useEffect(() => {
    setActiveIndex(0)
  }, [mention?.query])

  useEffect(() => {
    if (isOpen) onOpen()
  }, [isOpen, onOpen])

  const dismiss = useCallback(() => {
    if (mentionKey) setDismissedKey(mentionKey)
  }, [mentionKey])

  useEffect(() => {
    if (!isOpen) return
    const handlePointerDown = (event: PointerEvent): void => {
      const target = event.target
      if (!(target instanceof Element)) return
      if (
        target.closest('[data-agent-context-mention]') ||
        target === inputRef.current
      ) {
        return
      }
      dismiss()
    }
    document.addEventListener('pointerdown', handlePointerDown)
    return () => document.removeEventListener('pointerdown', handlePointerDown)
  }, [dismiss, inputRef, isOpen])

  const trackSelection = useCallback((
    value: string,
    selectionStart: number | null,
    selectionEnd: number | null
  ) => {
    const nextOffset =
      selectionStart !== null &&
      selectionEnd !== null &&
      selectionStart === selectionEnd
        ? selectionStart
        : null
    setCaretOffset(nextOffset)
    const nextKey = `${value}\u0000${nextOffset ?? ''}`
    setDismissedKey((current) => current === nextKey ? current : null)
  }, [])

  const selectCandidate = useCallback((
    candidate: WorkspaceAgentAttachmentCandidate
  ) => {
    if (!mention) return
    const replacement = removeWorkspaceAgentContextMention(prompt, mention)
    onAttach(candidate)
    setPrompt(replacement.prompt)
    setCaretOffset(null)
    setDismissedKey(null)
    window.requestAnimationFrame(() => {
      inputRef.current?.focus()
      inputRef.current?.setSelectionRange(
        replacement.caretOffset,
        replacement.caretOffset
      )
    })
  }, [inputRef, mention, onAttach, prompt, setPrompt])

  const handlePromptKeyDown = useCallback((
    event: ReactKeyboardEvent<HTMLTextAreaElement>
  ): boolean => {
    if (!isOpen) return false
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      dismiss()
      return true
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      event.stopPropagation()
      const offset = event.key === 'ArrowDown' ? 1 : -1
      setActiveIndex((current) => results.length === 0
        ? 0
        : (current + offset + results.length) % results.length)
      return true
    }
    if (
      (event.key === 'Enter' || event.key === 'Tab') &&
      !event.shiftKey &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault()
      event.stopPropagation()
      const candidate = results[activeIndex]
      if (candidate) selectCandidate(candidate)
      return true
    }
    return false
  }, [
    activeIndex,
    dismiss,
    isOpen,
    results,
    selectCandidate
  ])

  return {
    activeIndex,
    activeOptionId: results[activeIndex]
      ? `${CONTEXT_MENTION_PICKER_ID}-option-${activeIndex}`
      : undefined,
    attachedKeys,
    dismiss,
    handlePromptKeyDown,
    isOpen,
    pickerId: CONTEXT_MENTION_PICKER_ID,
    query: mention?.query ?? '',
    results,
    selectCandidate,
    setActiveIndex,
    trackSelection
  }
}

export function WorkspaceAgentContextMentionPicker({
  results,
  query,
  activeIndex,
  attachedKeys,
  onActiveIndexChange,
  onSelect
}: {
  results: WorkspaceAgentAttachmentCandidate[]
  query: string
  activeIndex: number
  attachedKeys: Set<string>
  onActiveIndexChange(index: number): void
  onSelect(candidate: WorkspaceAgentAttachmentCandidate): void
}): JSX.Element {
  const { t } = useI18n()
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([])

  useLayoutEffect(() => {
    itemRefs.current[activeIndex]?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex])

  return (
    <section
      id={CONTEXT_MENTION_PICKER_ID}
      className="workspaceAgentContextMention"
      data-agent-context-mention
      role="listbox"
      aria-label={t('agent.contextMentionTitle')}
    >
      <header>
        <span aria-hidden="true">
          <IconAt size={15} stroke={1.8} />
        </span>
        <span>
          <strong>{t('agent.contextMentionTitle')}</strong>
          <small>{query
            ? t('agent.contextMentionQuery', { query })
            : t('agent.contextMentionDescription')}</small>
        </span>
        <kbd>{t('agent.contextMentionHint')}</kbd>
      </header>
      <div className="workspaceAgentContextMentionResults">
        {results.length === 0 ? (
          <p>{t('agent.contextMentionNoResults')}</p>
        ) : results.map((candidate, index) => {
          const isAttached = attachedKeys.has(
            `${candidate.entryKind}:${candidate.path}`
          )
          return (
            <button
              id={`${CONTEXT_MENTION_PICKER_ID}-option-${index}`}
              key={`${candidate.entryKind}:${candidate.path}`}
              ref={(element) => {
                itemRefs.current[index] = element
              }}
              type="button"
              role="option"
              aria-selected={index === activeIndex}
              data-active={index === activeIndex ? 'true' : undefined}
              data-agent-context-candidate={candidate.path}
              onPointerMove={() => onActiveIndexChange(index)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onSelect(candidate)}
            >
              <span className="workspaceAgentContextMentionIcon" aria-hidden="true">
                {candidate.entryKind === 'folder'
                  ? <IconFolder size={15} stroke={1.7} />
                  : <IconFile size={15} stroke={1.7} />}
              </span>
              <span className="workspaceAgentContextMentionText">
                <strong>{candidate.name}</strong>
                <small>{candidate.path}</small>
              </span>
              {isAttached ? (
                <IconCheck size={14} stroke={2} aria-hidden="true" />
              ) : null}
            </button>
          )
        })}
      </div>
    </section>
  )
}

export function findWorkspaceAgentContextMention(
  prompt: string,
  caretOffset: number
): WorkspaceAgentContextMention | null {
  if (
    !Number.isInteger(caretOffset) ||
    caretOffset < 0 ||
    caretOffset > prompt.length
  ) {
    return null
  }
  let start = caretOffset
  while (start > 0 && !isPromptWhitespace(prompt[start - 1] ?? '')) start -= 1
  if (prompt[start] !== '@') return null
  const query = prompt.slice(start + 1, caretOffset)
  if (query.length > MAX_CONTEXT_MENTION_QUERY_LENGTH) return null
  let end = caretOffset
  while (end < prompt.length && !isPromptWhitespace(prompt[end] ?? '')) end += 1
  return { start, end, query }
}

function removeWorkspaceAgentContextMention(
  prompt: string,
  mention: WorkspaceAgentContextMention
): { prompt: string; caretOffset: number } {
  const before = prompt.slice(0, mention.start)
  let after = prompt.slice(mention.end)
  if (
    after.length > 0 &&
    isHorizontalPromptWhitespace(after[0] ?? '') &&
    (before.length === 0 ||
      isHorizontalPromptWhitespace(before[before.length - 1] ?? ''))
  ) {
    after = after.slice(1)
  }
  return {
    prompt: `${before}${after}`,
    caretOffset: before.length
  }
}

function isPromptWhitespace(character: string): boolean {
  return character.trim().length === 0
}

function isHorizontalPromptWhitespace(character: string): boolean {
  return character === ' ' || character === '\t'
}
