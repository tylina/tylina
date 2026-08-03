import { useEffect, useRef, type JSX, type KeyboardEvent } from 'react'
import type { DocumentNode } from '@tylina/document-intelligence'

import { useI18n } from '../app/locale'
import { isSameSourceRange } from '../editor/source-range'
import { isInlineFunctionArgumentDraft } from '../source-lens/inline-function-argument'
import type { SourceLensDraft } from '../source-lens/model'
import { documentNodeIcon, documentNodeKindLabel } from './document-node-tree-model'
import type {
  DocumentNodeArgumentEditOutcome
} from './use-document-node-argument-editor'
import { isDocumentNodeArgumentInlineEditable } from './use-document-node-argument-editor'

const EDITABLE_ARGUMENT_SINGLE_CLICK_DELAY_MS = 300

export interface DocumentNodeArgumentEditing {
  draft: SourceLensDraft | null
  open(node: DocumentNode): DocumentNodeArgumentEditOutcome
  change(value: string): void
  finish(): void
  cancel(): void
}

export function DocumentNodeSelectControl({
  node,
  nodeName,
  editing,
  onNavigate
}: {
  node: DocumentNode
  nodeName: string
  editing?: DocumentNodeArgumentEditing
  onNavigate(node: DocumentNode): void
}): JSX.Element {
  const { t } = useI18n()
  const NodeIcon = documentNodeIcon(node.kind)
  const editable = Boolean(editing && isDocumentNodeArgumentInlineEditable(node))
  const activeDraft = editing && isActiveNodeArgumentDraft(editing.draft, node)
    ? editing.draft
    : null
  const inputRef = useRef<HTMLInputElement | null>(null)
  const skipFinishRef = useRef(false)
  const pendingNavigationRef = useRef<number | null>(null)
  const sessionKey = activeDraft
    ? [
        activeDraft.sessionId ?? 'pending',
        activeDraft.sourceRevision,
        activeDraft.range.filePath,
        activeDraft.range.start.offset,
        activeDraft.range.end.offset
      ].join(':')
    : null

  useEffect(() => {
    skipFinishRef.current = false
    if (!sessionKey) return
    const input = inputRef.current
    input?.focus()
    input?.select()
  }, [sessionKey])

  useEffect(() => () => {
    if (pendingNavigationRef.current !== null) {
      window.clearTimeout(pendingNavigationRef.current)
    }
  }, [])

  if (activeDraft && editing) {
    return (
      <div
        className="documentNodeSelect documentNodeArgumentEdit"
        data-node-argument-editing="true"
        title={t('nodes.argumentDraftHint')}
      >
        <NodeIcon size={14} stroke={1.7} aria-hidden="true" />
        <span>
          <label className="documentNodeArgumentField">
            {node.argument?.kind === 'named' ? (
              <span className="documentNodeArgumentName">{node.argument.name}:</span>
            ) : null}
            <input
              ref={inputRef}
              data-node-argument-input
              value={activeDraft.value}
              aria-label={t('nodes.argumentValue', { name: nodeName })}
              spellCheck={false}
              onChange={(event) => editing.change(event.currentTarget.value)}
              onBlur={() => {
                if (skipFinishRef.current) {
                  skipFinishRef.current = false
                  return
                }
                editing.finish()
              }}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => event.stopPropagation()}
              onDoubleClick={(event) => event.stopPropagation()}
              onKeyDown={(event) => handleArgumentInputKeyDown({
                event,
                onCancel: () => {
                  skipFinishRef.current = true
                  editing.cancel()
                }
              })}
            />
          </label>
          <small>{t('nodes.argumentDraftHint')}</small>
        </span>
      </div>
    )
  }

  return (
    <button
      className="documentNodeSelect"
      type="button"
      data-node-argument-editable={editable ? 'true' : undefined}
      title={editable ? t('nodes.editArgument', { name: nodeName }) : node.preview}
      onClick={(event) => {
        if (!editable || event.detail === 0) {
          onNavigate(node)
          return
        }
        if (pendingNavigationRef.current !== null) {
          window.clearTimeout(pendingNavigationRef.current)
          pendingNavigationRef.current = null
        }
        if (event.detail !== 1) return
        pendingNavigationRef.current = window.setTimeout(() => {
          pendingNavigationRef.current = null
          onNavigate(node)
        }, EDITABLE_ARGUMENT_SINGLE_CLICK_DELAY_MS)
      }}
      onDoubleClick={(event) => {
        if (!editable || !editing) return
        event.preventDefault()
        event.stopPropagation()
        if (pendingNavigationRef.current !== null) {
          window.clearTimeout(pendingNavigationRef.current)
          pendingNavigationRef.current = null
        }
        editing.open(node)
      }}
    >
      <NodeIcon size={14} stroke={1.7} aria-hidden="true" />
      <span>
        <strong>{nodeName}</strong>
        <small>
          {documentNodeKindLabel(node.kind, t)}
          <span aria-hidden="true"> · </span>
          {t('nodes.line', { line: node.range.start.line + 1 })}
        </small>
      </span>
    </button>
  )
}

function isActiveNodeArgumentDraft(
  draft: SourceLensDraft | null,
  node: DocumentNode
): boolean {
  return Boolean(
    node.argument &&
    isInlineFunctionArgumentDraft(draft) &&
    isSameSourceRange(draft.ownerRange, node.range) &&
    isSameSourceRange(draft.range, node.argument.valueRange)
  )
}

function handleArgumentInputKeyDown({
  event,
  onCancel
}: {
  event: KeyboardEvent<HTMLInputElement>
  onCancel(): void
}): void {
  event.stopPropagation()
  if (event.key === 'Escape') {
    event.preventDefault()
    onCancel()
    return
  }
  if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
    event.preventDefault()
    event.currentTarget.blur()
  }
}
