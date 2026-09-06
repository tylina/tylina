import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type JSX
} from 'react'

import IconHash from '@tabler/icons-react/dist/esm/icons/IconHash.mjs'
import { createUsagePresentation } from './usage-presentation'
import type {
  WorkspaceAgentUsage
} from '@tylina/editor-host/workspace-agent'
import { useI18n } from '../app/locale'

export function WorkspaceAgentUsageIndicator({
  usage,
  open,
  onOpenChange,
  onOpen
}: {
  usage: WorkspaceAgentUsage | null
  open?: boolean
  onOpenChange?(open: boolean): void
  onOpen?(): void
}): JSX.Element | null {
  const { locale, t } = useI18n()
  const [internalOpen, setInternalOpen] = useState(false)
  const isOpen = open ?? internalOpen
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const presentation = useMemo(
    () => usage ? createUsagePresentation(usage, locale, t) : null,
    [locale, t, usage]
  )
  const setIsOpen = (nextOpen: boolean): void => {
    if (open === undefined) setInternalOpen(nextOpen)
    onOpenChange?.(nextOpen)
  }

  useEffect(() => {
    if (!isOpen) return
    const handlePointerDown = (event: PointerEvent): void => {
      if (!rootRef.current?.contains(event.target as Node)) setIsOpen(false)
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setIsOpen(false)
      triggerRef.current?.focus()
    }
    document.addEventListener('pointerdown', handlePointerDown, true)
    document.addEventListener('keydown', handleKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true)
      document.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [isOpen])

  if (!usage || !presentation) return null
  return (
    <div
      ref={rootRef}
      className="workspaceAgentUsage"
      data-level={presentation.level}
      data-open={isOpen ? 'true' : undefined}
    >
      <button
        ref={triggerRef}
        type="button"
        className="workspaceAgentUsageSummary"
        data-agent-usage-trigger
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-label={presentation.accessibleSummary}
        title={presentation.accessibleSummary}
        onClick={() => {
          const nextOpen = !isOpen
          if (nextOpen) onOpen?.()
          setIsOpen(nextOpen)
        }}
      >
        {usage.kind === 'requests' ? <IconHash size={16} stroke={1.7} aria-hidden="true" /> : <UsageRing percentage={presentation.percentage} />}
        <span>{presentation.compactSummary}</span>
      </button>
      {isOpen ? (
        <section
          className="workspaceAgentUsagePopover"
          role="dialog"
          aria-label={presentation.title}
        >
          <header>
            <strong>{presentation.title}</strong>
            <button
              type="button"
              aria-label={t('common.close')}
              onClick={() => {
                setIsOpen(false)
                triggerRef.current?.focus()
              }}
            >
              <IconX size={14} stroke={1.7} aria-hidden="true" />
            </button>
          </header>
          <div className="workspaceAgentUsageContext">
            <span>
              <strong>{presentation.contextTitle}</strong>
              <small>{presentation.contextSummary}</small>
            </span>
            {presentation.percentage !== null ? (
              <span
                className="workspaceAgentUsageTrack"
                role="progressbar"
                aria-label={presentation.contextTitle}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={presentation.percentage}
              >
                <span style={{ width: `${presentation.percentage}%` }} />
              </span>
            ) : null}
          </div>
          <dl>
            {presentation.details.map((detail) => <UsageDetail key={detail.label} {...detail} />)}
          </dl>
          {presentation.note && <p className="workspaceAgentUsageNote">{presentation.note}</p>}
        </section>
      ) : null}
    </div>
  )
}

function UsageRing({
  percentage
}: {
  percentage: number | null
}): JSX.Element {
  const value = percentage ?? 0
  return (
    <svg className="workspaceAgentUsageRing" viewBox="0 0 18 18" aria-hidden="true">
      <circle cx="9" cy="9" r="6.5" pathLength="100" />
      <circle
        cx="9"
        cy="9"
        r="6.5"
        pathLength="100"
        strokeDasharray="100"
        strokeDashoffset={100 - value}
      />
    </svg>
  )
}

function UsageDetail({
  label,
  value
}: {
  label: string
  value: string
}): JSX.Element {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  )
}
