import IconCheck from '@tabler/icons-react/dist/esm/icons/IconCheck.mjs'
import IconExternalLink from '@tabler/icons-react/dist/esm/icons/IconExternalLink.mjs'
import IconLink from '@tabler/icons-react/dist/esm/icons/IconLink.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type JSX,
  type KeyboardEvent,
  type PointerEvent
} from 'react'
import type { LinkEditorModel } from '@tylina/document-intelligence'

import { useI18n } from '../app/locale'
import { createPageOverlaySelectionBox } from '../editor/state'
import type { DocumentLinkEditorTarget } from './use-document-link-editor'
import { openDocumentExternalUrl } from './use-document-link-navigation'

type LinkEditorIssue = 'stale' | 'invalid'

export function DocumentLinkEditorControl({
  target,
  visible,
  pageSize,
  onCommit,
  onExpandedChange
}: {
  target: DocumentLinkEditorTarget
  visible: boolean
  pageSize: { width: number; height: number }
  onCommit: (model: LinkEditorModel) => Promise<boolean>
  onExpandedChange: (expanded: boolean) => void
}): JSX.Element {
  const { t } = useI18n()
  const [expanded, setExpanded] = useState(false)
  const [model, setModel] = useState(target.inspection.model)
  const [saving, setSaving] = useState(false)
  const [issue, setIssue] = useState<LinkEditorIssue | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const titleInputRef = useRef<HTMLInputElement>(null)
  const placement = createLinkEditorPlacement(target, pageSize)

  const close = (): void => {
    setExpanded(false)
    setSaving(false)
    setIssue(null)
    onExpandedChange(false)
  }

  useEffect(() => {
    setModel(target.inspection.model)
    setExpanded(false)
    setSaving(false)
    setIssue(null)
    onExpandedChange(false)
  }, [onExpandedChange, target.inspection.model, target.inspectionKey])

  useEffect(() => {
    if (!expanded) return
    titleInputRef.current?.focus({ preventScroll: true })
    titleInputRef.current?.select()
    const handlePointerDown = (event: globalThis.PointerEvent): void => {
      if (!rootRef.current?.contains(event.target as Node)) close()
    }
    const handleBlur = (): void => close()
    document.addEventListener('pointerdown', handlePointerDown)
    window.addEventListener('blur', handleBlur)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      window.removeEventListener('blur', handleBlur)
    }
  }, [expanded])

  const retainDocumentTarget = (event: PointerEvent<HTMLElement>): void => {
    event.preventDefault()
    event.stopPropagation()
  }
  const open = (): void => {
    setModel(target.inspection.model)
    setIssue(null)
    setExpanded(true)
    onExpandedChange(true)
  }
  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    event.stopPropagation()
    if (saving) return
    setSaving(true)
    setIssue(null)
    try {
      if (await onCommit(model)) {
        close()
      } else {
        setIssue('stale')
        setSaving(false)
      }
    } catch {
      setIssue('invalid')
      setSaving(false)
    }
  }
  const handleKeyDown = (event: KeyboardEvent<HTMLFormElement>): void => {
    event.stopPropagation()
    if (event.key !== 'Escape') return
    event.preventDefault()
    close()
  }

  return (
    <div
      className="documentLinkEditorLayer"
      data-document-interactive="true"
      ref={rootRef}
    >
      <button
        aria-expanded={expanded}
        aria-hidden={!(visible || expanded)}
        aria-label={t('linkEditor.edit')}
        className="documentLinkEditButton"
        data-testid="document-link-edit-button"
        data-visible={visible || expanded}
        onClick={open}
        onPointerDown={retainDocumentTarget}
        style={placement.buttonStyle}
        tabIndex={visible || expanded ? 0 : -1}
        title={t('linkEditor.edit')}
        type="button"
      >
        <IconLink aria-hidden="true" size={13} stroke={1.9} />
      </button>
      {expanded ? (
        <form
          className="documentLinkEditor"
          data-placement={placement.panelPlacement}
          data-testid="document-link-editor"
          onKeyDown={handleKeyDown}
          onPointerDown={(event) => event.stopPropagation()}
          onSubmit={(event) => void submit(event)}
          style={placement.panelStyle}
        >
          <label>
            <span>{t('linkEditor.text')}</span>
            <input
              data-testid="document-link-title"
              disabled={saving}
              onChange={(event) => {
                setModel((current) => ({ ...current, title: event.target.value }))
                setIssue(null)
              }}
              ref={titleInputRef}
              value={model.title}
            />
          </label>
          <label>
            <span>{model.destinationKind === 'url' ? t('linkEditor.url') : t('linkEditor.label')}</span>
            <input
              data-testid="document-link-destination"
              disabled={saving}
              onChange={(event) => {
                setModel((current) => ({ ...current, destination: event.target.value }))
                setIssue(null)
              }}
              value={model.destination}
            />
          </label>
          <span aria-live="polite" className="documentLinkEditorIssue">
            {issue ? t(`linkEditor.${issue}`) : ''}
          </span>
          <span className="documentLinkEditorActions">
            {model.destinationKind === 'url' ? (
              <button
                aria-label={t('linkEditor.open')}
                data-testid="document-link-open"
                disabled={saving || model.destination.length === 0}
                onClick={() => openDocumentExternalUrl(model.destination)}
                title={t('linkEditor.open')}
                type="button"
              >
                <IconExternalLink aria-hidden="true" size={14} stroke={1.8} />
              </button>
            ) : null}
            <button
              aria-label={t('linkEditor.cancel')}
              disabled={saving}
              onClick={close}
              title={t('linkEditor.cancel')}
              type="button"
            >
              <IconX aria-hidden="true" size={14} stroke={1.8} />
            </button>
            <button
              aria-label={t('linkEditor.apply')}
              data-testid="document-link-apply"
              disabled={saving}
              title={t('linkEditor.apply')}
              type="submit"
            >
              <IconCheck aria-hidden="true" size={14} stroke={2} />
            </button>
          </span>
        </form>
      ) : null}
    </div>
  )
}

function createLinkEditorPlacement(
  target: DocumentLinkEditorTarget,
  pageSize: { width: number; height: number }
): {
  buttonStyle: CSSProperties
  panelStyle: CSSProperties
  panelPlacement: 'above' | 'below'
} {
  const anchor = createPageOverlaySelectionBox({ box: target.boxes[0], pageSize })
  const horizontalCenter = anchor.leftPercent + anchor.widthPercent / 2
  const panelPlacement = anchor.topPercent + anchor.heightPercent / 2 > 55
    ? 'above'
    : 'below'
  return {
    buttonStyle: {
      left: `clamp(8px, calc(${anchor.leftPercent + anchor.widthPercent}% + 5px), calc(100% - 30px))`,
      top: `${anchor.topPercent + anchor.heightPercent / 2}%`
    },
    panelStyle: {
      left: `max(6px, min(calc(${horizontalCenter}% - 110px), calc(100% - 226px)))`,
      ...(panelPlacement === 'above'
        ? { bottom: `calc(${100 - anchor.topPercent}% + 7px)` }
        : { top: `calc(${anchor.topPercent + anchor.heightPercent}% + 7px)` })
    },
    panelPlacement
  }
}
