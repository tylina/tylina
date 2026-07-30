import IconFunction from '@tabler/icons-react/dist/esm/icons/IconFunction.mjs'
import IconPlus from '@tabler/icons-react/dist/esm/icons/IconPlus.mjs'
import IconSitemap from '@tabler/icons-react/dist/esm/icons/IconSitemap.mjs'
import IconTable from '@tabler/icons-react/dist/esm/icons/IconTable.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type JSX,
  type KeyboardEvent,
  type PointerEvent
} from 'react'
import type {
  DocumentContext,
  DocumentFunctionArgument
} from '@tylina/document-intelligence'

import { useI18n } from '../app/locale'
import {
  createSourceLensOverlayAnchor,
  type EditorState
} from '../editor/state'
import {
  isInlineFunctionArgumentDraft
} from '../source-lens/inline-function-argument'
import {
  createSourceLensEditorLayout,
  SOURCE_LENS_DOCUMENT_GAP_PX,
  SOURCE_LENS_DOCUMENT_MARGIN_PX
} from '../source-lens/layout'
import type { SourceLensDraft } from '../source-lens/model'
import {
  DocumentSelectionToolbar,
  type DocumentSelectionToolbarProps
} from './selection-toolbar'
import type {
  DocumentFunctionArgumentEditor
} from './use-document-function-argument-editor'

interface DocumentSelectionBubbleProps
  extends Omit<DocumentSelectionToolbarProps, 'selectionKey'> {
  anchorBox: EditorState['selectedRenderedSelectionBoxes'][number]
  selectionBoxes: EditorState['selectedRenderedSelectionBoxes']
  pageSize: { width: number; height: number }
  actionsAvailable: boolean
  showSummary: boolean
  inlineArgumentDraft: SourceLensDraft | null
  functionArgumentEditor?: DocumentFunctionArgumentEditor
  onInteractionChange?: (active: boolean) => void
  onChangeSourceLensDraft?: (value: string) => void
  onRequestSourceLensFinish?: () => void
  onCancelSourceLens?: () => void
}

export function DocumentSelectionBubble({
  anchorBox,
  selectionBoxes,
  pageSize,
  actionsAvailable,
  showSummary,
  inlineArgumentDraft,
  functionArgumentEditor,
  onInteractionChange,
  onChangeSourceLensDraft,
  onRequestSourceLensFinish,
  onCancelSourceLens,
  ...toolbarProps
}: DocumentSelectionBubbleProps): JSX.Element {
  const { t } = useI18n()
  const bubbleRef = useRef<HTMLDivElement>(null)
  const [pointerWithin, setPointerWithin] = useState(false)
  const [focusWithin, setFocusWithin] = useState(false)
  const [addingArgument, setAddingArgument] = useState(false)
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null)
  const selectionKey = selectionBoxes
    .map((box) => `${box.pageIndex}:${box.x}:${box.y}:${box.width}:${box.height}`)
    .join('|')
  const hasInlineArgumentDraft = isInlineFunctionArgumentDraft(inlineArgumentDraft)
  const expanded =
    actionsAvailable || pointerWithin || focusWithin || hasInlineArgumentDraft
  const anchor = createSourceLensOverlayAnchor({ box: anchorBox, pageSize })

  useEffect(() => {
    setPointerWithin(false)
    setFocusWithin(false)
    setAddingArgument(false)
    onInteractionChange?.(false)
  }, [onInteractionChange, selectionKey])

  useLayoutEffect(() => {
    const bubble = bubbleRef.current
    const pageElement = bubble?.parentElement
    if (!bubble || !pageElement) return

    const measure = (): void => {
      const pageRect = pageElement.getBoundingClientRect()
      const bubbleRect = bubble.getBoundingClientRect()
      const documentSurfaceRect =
        pageElement.closest('.documentSurface')?.getBoundingClientRect() ?? pageRect
      const layout = createSourceLensEditorLayout({
        pageRect: { width: pageRect.width, height: pageRect.height },
        documentViewportRect: {
          x: documentSurfaceRect.left - pageRect.left,
          y: documentSurfaceRect.top - pageRect.top,
          width: documentSurfaceRect.width,
          height: documentSurfaceRect.height
        },
        pageSize,
        anchorBox,
        avoidanceBoxes: selectionBoxes,
        lensSize: { width: bubbleRect.width, height: bubbleRect.height },
        marginPx: SOURCE_LENS_DOCUMENT_MARGIN_PX,
        gapPx: SOURCE_LENS_DOCUMENT_GAP_PX
      })
      setPosition((current) =>
        current?.left === layout.leftPx && current.top === layout.topPx
          ? current
          : { left: layout.leftPx, top: layout.topPx }
      )
    }

    measure()
    const observer = typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(measure)
    observer?.observe(bubble)
    observer?.observe(pageElement)
    const documentSurface = pageElement.closest('.documentSurface')
    if (documentSurface instanceof Element) observer?.observe(documentSurface)
    window.addEventListener('resize', measure)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [
    anchorBox.height,
    anchorBox.width,
    anchorBox.x,
    anchorBox.y,
    expanded,
    pageSize.height,
    pageSize.width,
    selectionKey,
    showSummary
  ])

  const style: CSSProperties = position
    ? { left: `${position.left}px`, top: `${position.top}px` }
    : { left: 0, top: 0, opacity: 0, pointerEvents: 'none' }
  const summary = createSelectionSummary(
    toolbarProps.context,
    toolbarProps.selectedVisualStructure,
    t
  )

  return (
    <div
      className="documentSelectionBubble"
      data-document-interactive="true"
      data-expanded={expanded ? 'true' : 'false'}
      data-has-summary={showSummary ? 'true' : 'false'}
      data-source-lens-horizontal={anchor.horizontalPlacement}
      data-source-lens-vertical={anchor.verticalPlacement}
      data-testid="document-selection-bubble"
      ref={bubbleRef}
      style={style}
      onPointerEnter={() => {
        setPointerWithin(true)
        onInteractionChange?.(true)
      }}
      onPointerLeave={() => {
        setPointerWithin(false)
        onInteractionChange?.(focusWithin)
      }}
      onFocusCapture={() => {
        setFocusWithin(true)
        onInteractionChange?.(true)
      }}
      onBlurCapture={(event: FocusEvent<HTMLDivElement>) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setFocusWithin(false)
          onInteractionChange?.(pointerWithin)
        }
      }}
      onPointerDown={(event: PointerEvent<HTMLDivElement>) => {
        if (!(event.target instanceof HTMLInputElement)) event.preventDefault()
        event.stopPropagation()
      }}
      onClick={(event) => event.stopPropagation()}
    >
      {showSummary ? (
        <div
          className="documentSelectionSummary"
          data-context-kind={summary.contextKind}
          data-testid="document-selection-summary"
          role="status"
          aria-label={t('selection.summary', { label: summary.ariaLabel })}
        >
          <span className="documentSelectionSummaryIcon" aria-hidden="true">
            {summary.icon}
          </span>
          <strong>{summary.label}</strong>
          {!addingArgument ? summary.details.map((detail, index) => (
            <span
              className="documentSelectionSummaryDetail"
              key={`${detail.text}-${index}`}
            >
              <span aria-hidden="true">·</span>
              {detail.argument &&
              canEditFunctionArgument(
                detail.argument,
                functionArgumentEditor
              ) ? (
                <FunctionArgumentControl
                  argument={detail.argument}
                  inlineArgumentDraft={inlineArgumentDraft}
                  onStartEdit={functionArgumentEditor?.start}
                  onRemove={expanded ? functionArgumentEditor?.remove : undefined}
                  onChange={onChangeSourceLensDraft}
                  onFinish={onRequestSourceLensFinish}
                  onCancel={onCancelSourceLens}
                  editLabel={t('selection.editFunctionArgument', {
                    name: detail.argument.name ?? ''
                  })}
                />
              ) : (
                <span>{detail.text}</span>
              )}
            </span>
          )) : null}
          {expanded &&
          functionArgumentEditor &&
          toolbarProps.context?.semanticSelection?.kind === 'functionCall' &&
          toolbarProps.selectedVisualStructure?.kind !== 'table' &&
          !hasInlineArgumentDraft ? (
            <FunctionArgumentAddControl
              adding={addingArgument}
              onAddingChange={setAddingArgument}
              onInsert={functionArgumentEditor.insertNamed}
            />
          ) : null}
        </div>
      ) : null}
      {expanded ? (
        <DocumentSelectionToolbar {...toolbarProps} selectionKey={selectionKey} />
      ) : null}
    </div>
  )
}

export function shouldShowPassiveDocumentSelectionSummary(
  context: DocumentContext | null,
  visualStructure: DocumentSelectionToolbarProps['selectedVisualStructure']
): boolean {
  if (visualStructure?.wholeSelection) return true
  if (context?.semanticSelection?.kind === 'functionCall') return true
  return (
    context?.kind === 'heading' ||
    context?.kind === 'bulletList' ||
    context?.kind === 'numberedList' ||
    context?.kind === 'termList' ||
    context?.kind === 'raw'
  )
}

function FunctionArgumentControl({
  argument,
  inlineArgumentDraft,
  onStartEdit,
  onRemove,
  onChange,
  onFinish,
  onCancel,
  editLabel
}: {
  argument: DocumentFunctionArgument
  inlineArgumentDraft: SourceLensDraft | null
  onStartEdit?: (argument: DocumentFunctionArgument) => boolean
  onRemove?: (argument: DocumentFunctionArgument) => Promise<boolean>
  onChange?: (value: string) => void
  onFinish?: () => void
  onCancel?: () => void
  editLabel: string
}): JSX.Element {
  const { t } = useI18n()
  const [removing, setRemoving] = useState(false)
  const [removeFailed, setRemoveFailed] = useState(false)
  const activeDraft =
    isInlineFunctionArgumentDraft(inlineArgumentDraft) &&
    isSameArgumentRange(inlineArgumentDraft.range, argument.valueRange)
      ? inlineArgumentDraft
      : null
  if (!activeDraft || !onChange || !onFinish || !onCancel) {
    return (
      <span
        className="documentSelectionArgumentControl"
        data-invalid={removeFailed ? 'true' : undefined}
      >
        <button
          className="documentSelectionArgumentButton"
          data-testid={`function-argument-${argument.name}`}
          type="button"
          title={editLabel}
          onClick={() => onStartEdit?.(argument)}
        >
          {argument.preview}
        </button>
        {onRemove && argument.kind === 'named' ? (
          <button
            aria-label={t('selection.removeFunctionArgument', {
              name: argument.name ?? ''
            })}
            className="documentSelectionArgumentRemove"
            disabled={removing}
            type="button"
            onClick={() => {
              setRemoving(true)
              setRemoveFailed(false)
              void onRemove(argument).then((removed) => {
                if (!removed) {
                  setRemoving(false)
                  setRemoveFailed(true)
                }
              })
            }}
          >
            <IconX aria-hidden="true" size={11} stroke={1.8} />
          </button>
        ) : null}
      </span>
    )
  }

  const value = activeDraft.value
  const planningFailed = activeDraft.planningFailure === true
  return (
    <label
      className="documentSelectionArgumentEditor"
      data-invalid={planningFailed ? 'true' : undefined}
      title={planningFailed ? t('sourceLens.planFailed') : editLabel}
    >
      <span>{argument.name}:</span>
      <input
        autoFocus
        aria-invalid={planningFailed || undefined}
        aria-label={
          planningFailed
            ? `${editLabel}. ${t('sourceLens.planFailed')}`
            : editLabel
        }
        data-testid={`function-argument-${argument.name}`}
        value={value}
        style={{
          width: `calc(${Math.min(Math.max(value.length, 1), 32)}ch + 10px)`
        }}
        onChange={(event) => onChange(event.currentTarget.value)}
        onBlur={onFinish}
        onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
          event.stopPropagation()
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Enter') {
            event.preventDefault()
            event.currentTarget.blur()
          } else if (event.key === 'Escape') {
            event.preventDefault()
            onCancel()
          }
        }}
      />
    </label>
  )
}

function FunctionArgumentAddControl({
  adding,
  onAddingChange,
  onInsert
}: {
  adding: boolean
  onAddingChange: (adding: boolean) => void
  onInsert: (name: string, value: string) => Promise<boolean>
}): JSX.Element {
  const { t } = useI18n()
  const formRef = useRef<HTMLFormElement>(null)
  const [name, setName] = useState('')
  const [value, setValue] = useState('')
  const [pending, setPending] = useState(false)
  const [invalid, setInvalid] = useState(false)

  useEffect(() => {
    if (adding) return
    setName('')
    setValue('')
    setPending(false)
    setInvalid(false)
  }, [adding])

  const submit = (): void => {
    if (pending) return
    const candidateName = name.trim()
    const candidateValue = value.trim()
    if (!candidateName || !candidateValue) {
      setInvalid(true)
      return
    }
    setPending(true)
    setInvalid(false)
    void onInsert(candidateName, candidateValue).then((inserted) => {
      if (inserted) {
        onAddingChange(false)
        return
      }
      setPending(false)
      setInvalid(true)
    })
  }

  if (!adding) {
    return (
      <button
        aria-label={t('selection.addFunctionArgument')}
        className="documentSelectionArgumentAdd"
        type="button"
        onClick={() => onAddingChange(true)}
      >
        <IconPlus aria-hidden="true" size={12} stroke={1.8} />
      </button>
    )
  }

  return (
    <form
      className="documentSelectionArgumentAddForm"
      data-invalid={invalid ? 'true' : undefined}
      ref={formRef}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          onAddingChange(false)
        }
      }}
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      <input
        autoFocus
        aria-label={t('selection.functionArgumentName')}
        disabled={pending}
        placeholder={t('selection.functionArgumentName')}
        value={name}
        style={{ width: `calc(${Math.min(Math.max(name.length, 4), 16)}ch + 10px)` }}
        onChange={(event) => setName(event.currentTarget.value)}
        onKeyDown={(event) => {
          event.stopPropagation()
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Enter') {
            event.preventDefault()
            submit()
          } else if (event.key === 'Escape') {
            event.preventDefault()
            onAddingChange(false)
          }
        }}
      />
      <span aria-hidden="true">:</span>
      <input
        aria-label={t('selection.functionArgumentValue')}
        disabled={pending}
        placeholder={t('selection.functionArgumentValue')}
        value={value}
        style={{ width: `calc(${Math.min(Math.max(value.length, 4), 24)}ch + 10px)` }}
        onChange={(event) => setValue(event.currentTarget.value)}
        onKeyDown={(event) => {
          event.stopPropagation()
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Enter') {
            event.preventDefault()
            submit()
          } else if (event.key === 'Escape') {
            event.preventDefault()
            onAddingChange(false)
          }
        }}
      />
    </form>
  )
}

interface SelectionSummary {
  contextKind: string
  icon: JSX.Element | string
  label: string
  details: SelectionSummaryDetail[]
  ariaLabel: string
}

interface SelectionSummaryDetail {
  text: string
  argument?: DocumentFunctionArgument
}

function createSelectionSummary(
  context: DocumentContext | null,
  visualStructure: DocumentSelectionToolbarProps['selectedVisualStructure'],
  t: ReturnType<typeof useI18n>['t']
): SelectionSummary {
  if (visualStructure?.wholeSelection && visualStructure.kind === 'table') {
    const summary = functionSelectionSummary({
      contextKind: 'table',
      icon: <IconTable size={14} stroke={1.7} />,
      fallbackLabel: t('menu.table'),
      context,
      t
    })
    const tableDetails = [
      Number.isInteger(visualStructure.tableColumns)
        ? {
            text: t('selection.tableColumns', {
              count: visualStructure.tableColumns ?? 0
            })
          }
        : null,
      Number.isInteger(visualStructure.tableRows)
        ? {
            text: t('selection.tableRows', {
              count: visualStructure.tableRows ?? 0
            })
          }
        : null
    ].filter((detail): detail is SelectionSummaryDetail => Boolean(detail))
    return tableDetails.length > 0
      ? {
          ...summary,
          details: tableDetails,
          ariaLabel: [summary.ariaLabel, ...tableDetails.map(({ text }) => text)].join(', ')
        }
      : summary
  }
  if (visualStructure?.wholeSelection && visualStructure.kind === 'mermaid') {
    return selectionSummary(
      'mermaid',
      <IconSitemap size={14} stroke={1.7} />,
      t('selection.mermaid')
    )
  }
  if (context?.semanticSelection?.kind === 'functionCall') {
    return functionSelectionSummary({
      contextKind: 'functionCall',
      icon: <IconFunction size={14} stroke={1.8} />,
      fallbackLabel: context.semanticSelection.callee,
      context,
      t
    })
  }

  const kind = context?.kind ?? 'structure'
  const label = contextLabel(context, t)
  return selectionSummary(kind, contextStatus(context), label)
}

function functionSelectionSummary({
  contextKind,
  icon,
  fallbackLabel,
  context,
  t
}: {
  contextKind: string
  icon: JSX.Element
  fallbackLabel: string
  context: DocumentContext | null
  t: ReturnType<typeof useI18n>['t']
}): SelectionSummary {
  const semanticSelection = context?.semanticSelection
  const label = semanticSelection?.kind === 'functionCall'
    ? semanticSelection.callee
    : fallbackLabel
  const details = semanticSelection?.kind === 'functionCall'
    ? summarizeFunctionArguments(semanticSelection.arguments, t)
    : []
  return {
    contextKind,
    icon,
    label,
    details,
    ariaLabel: [
      t('selection.functionCall'),
      label,
      ...details.map((detail) => detail.text)
    ].join(', ')
  }
}

function selectionSummary(
  contextKind: string,
  icon: JSX.Element | string,
  label: string
): SelectionSummary {
  return { contextKind, icon, label, details: [], ariaLabel: label }
}

function summarizeFunctionArguments(
  arguments_: DocumentFunctionArgument[],
  t: ReturnType<typeof useI18n>['t']
): SelectionSummaryDetail[] {
  const compact = arguments_.filter(
    (argument) => argument.kind !== 'content' && !argument.truncated
  )
  const visible = compact.slice(0, 2)
  const contentCount = arguments_.filter((argument) => argument.kind === 'content').length
  const hiddenCount = arguments_.length - visible.length - contentCount
  const details: SelectionSummaryDetail[] = visible.map((argument) => ({
    text: argument.preview,
    argument
  }))
  if (contentCount > 0) {
    details.push({ text: t('selection.contentArguments', { count: contentCount }) })
  }
  if (hiddenCount > 0) {
    details.push({ text: t('selection.moreArguments', { count: hiddenCount }) })
  }
  if (details.length === 0 && arguments_.length > 0) {
    details.push({ text: t('selection.arguments', { count: arguments_.length }) })
  }
  return details
}

function canEditFunctionArgument(
  argument: DocumentFunctionArgument,
  editor: DocumentFunctionArgumentEditor | undefined
): boolean {
  return Boolean(
    editor &&
    argument.kind === 'named' &&
    argument.name &&
    !argument.valueTruncated &&
    argument.valuePreview &&
    argument.valuePreview.length <= 32 &&
    !argument.valuePreview.includes('\n')
  )
}

function isSameArgumentRange(
  left: DocumentFunctionArgument['valueRange'],
  right: DocumentFunctionArgument['valueRange']
): boolean {
  return (
    left.filePath === right.filePath &&
    left.start.offset === right.start.offset &&
    left.end.offset === right.end.offset
  )
}

function contextLabel(
  context: DocumentContext | null,
  t: ReturnType<typeof useI18n>['t']
): string {
  if (!context) return t('selection.structure')
  if (context.kind === 'heading') {
    return t('menu.headingLevel', { level: context.headingLevel ?? 1 })
  }
  if (context.kind === 'bulletList') return t('menu.bulletList')
  if (context.kind === 'numberedList') return t('menu.numberedList')
  if (context.kind === 'termList') return t('menu.termList')
  if (context.kind === 'raw') return t('menu.rawText')
  if (context.kind === 'math') return t('menu.math')
  if (context.kind === 'mixed') return t('selection.mixedContent')
  return t('documentContext.paragraph')
}

function contextStatus(context: DocumentContext | null): string {
  if (context?.kind === 'heading') return `H${context.headingLevel ?? 1}`
  if (context?.kind === 'bulletList') return '•'
  if (context?.kind === 'numberedList') return '1.'
  if (context?.kind === 'termList') return '/'
  if (context?.kind === 'raw') return '</>'
  if (context?.kind === 'math') return '∑'
  if (context?.kind === 'mixed') return '≡'
  if (context?.kind === 'paragraph') return '¶'
  return '◇'
}
