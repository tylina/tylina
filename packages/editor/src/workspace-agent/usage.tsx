import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type JSX
} from 'react'

import type {
  AppLocale,
  TranslationKey
} from '@tylina/editor-host/locale'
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
        <UsageRing percentage={presentation.percentage} />
        <span>{presentation.compactSummary}</span>
      </button>
      {isOpen ? (
        <section
          className="workspaceAgentUsagePopover"
          role="dialog"
          aria-label={t('agent.usageTitle')}
        >
          <header>
            <strong>{t('agent.usageTitle')}</strong>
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
              <strong>{t('agent.contextWindow')}</strong>
              <small>{presentation.contextSummary}</small>
            </span>
            {presentation.percentage !== null ? (
              <span
                className="workspaceAgentUsageTrack"
                role="progressbar"
                aria-label={t('agent.contextWindow')}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={presentation.percentage}
              >
                <span style={{ width: `${presentation.percentage}%` }} />
              </span>
            ) : null}
          </div>
          <dl>
            <UsageDetail
              label={t('agent.tokensUsed')}
              value={presentation.used}
            />
            {presentation.remaining ? (
              <UsageDetail
                label={t('agent.tokensRemaining')}
                value={presentation.remaining}
              />
            ) : null}
            {presentation.cost ? (
              <UsageDetail
                label={t('agent.sessionCost')}
                value={presentation.cost}
              />
            ) : null}
          </dl>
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
    <svg viewBox="0 0 18 18" aria-hidden="true">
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

function createUsagePresentation(
  usage: WorkspaceAgentUsage,
  locale: AppLocale,
  t: (
    key: TranslationKey,
    values?: Record<string, string | number>
  ) => string
) {
  const localeName = locale === 'zh-CN' ? 'zh-CN' : 'en-US'
  const exact = new Intl.NumberFormat(localeName)
  const compact = new Intl.NumberFormat(localeName, {
    notation: 'compact',
    maximumFractionDigits: 1
  })
  const percentage = usage.size > 0
    ? Math.min(100, Math.max(0, Math.round(usage.used / usage.size * 100)))
    : null
  const remaining = usage.size > 0
    ? Math.max(0, usage.size - usage.used)
    : null
  const cost = usage.cost
    ? `${usage.cost.currency} ${new Intl.NumberFormat(localeName, {
        maximumFractionDigits: 4,
        minimumFractionDigits: 2
      }).format(usage.cost.amount)}`
    : null
  const accessibleSummary = usage.size > 0
    ? t('agent.usageAccessible', {
        used: exact.format(usage.used),
        size: exact.format(usage.size),
        remaining: exact.format(remaining ?? 0)
      })
    : t('agent.usageAccessibleUnknown', {
        used: exact.format(usage.used)
      })
  return {
    accessibleSummary: cost
      ? `${accessibleSummary} · ${cost}`
      : accessibleSummary,
    compactSummary: percentage === null
      ? compact.format(usage.used)
      : `${percentage}%`,
    contextSummary: usage.size > 0
      ? `${compact.format(usage.used)} / ${compact.format(usage.size)}`
      : t('agent.contextWindowUnavailable'),
    cost,
    level: percentage !== null && percentage >= 90
      ? 'critical'
      : percentage !== null && percentage >= 75
        ? 'warning'
        : 'normal',
    percentage,
    remaining: remaining === null ? null : exact.format(remaining),
    used: exact.format(usage.used)
  } as const
}
