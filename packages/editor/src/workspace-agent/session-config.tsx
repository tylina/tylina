import IconAdjustmentsHorizontal from '@tabler/icons-react/dist/esm/icons/IconAdjustmentsHorizontal.mjs'
import IconBrain from '@tabler/icons-react/dist/esm/icons/IconBrain.mjs'
import IconChevronDown from '@tabler/icons-react/dist/esm/icons/IconChevronDown.mjs'
import IconCpu from '@tabler/icons-react/dist/esm/icons/IconCpu.mjs'
import IconGauge from '@tabler/icons-react/dist/esm/icons/IconGauge.mjs'
import IconLoader2 from '@tabler/icons-react/dist/esm/icons/IconLoader2.mjs'
import IconShieldLock from '@tabler/icons-react/dist/esm/icons/IconShieldLock.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type JSX
} from 'react'

import type {
  WorkspaceAgentSessionConfigOption,
  WorkspaceAgentSessionConfigSelectItem
} from '@tylina/editor-host/workspace-agent'
import { useI18n } from '../app/locale'
import { createPortal } from 'react-dom'
import { useCompactViewport } from '../app/compact-viewport'
import { useDialogFocus } from '../app/use-dialog-focus'

export function WorkspaceAgentSessionConfig({
  agentName,
  options,
  disabled,
  pendingOptionId,
  onChange,
  open,
  onOpenChange,
  onOpen
}: {
  agentName: string
  options: WorkspaceAgentSessionConfigOption[]
  disabled: boolean
  pendingOptionId: string | null
  onChange(configId: string, value: string | boolean): void
  open?: boolean
  onOpenChange?(open: boolean): void
  onOpen?(): void
}): JSX.Element | null {
  const { t } = useI18n()
  const compact = useCompactViewport()
  const [internalOpen, setInternalOpen] = useState(false)
  const isOpen = open ?? internalOpen
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popoverRef = useRef<HTMLElement>(null)
  const summary = useMemo(() => createConfigSummary(options), [options])
  const setIsOpen = (nextOpen: boolean): void => {
    if (open === undefined) setInternalOpen(nextOpen)
    onOpenChange?.(nextOpen)
  }
  useDialogFocus(compact && isOpen, popoverRef, () => setIsOpen(false), triggerRef.current)

  useEffect(() => {
    if (!isOpen) return
    const handlePointerDown = (event: PointerEvent): void => {
      if (!rootRef.current?.contains(event.target as Node) && !popoverRef.current?.contains(event.target as Node)) setIsOpen(false)
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (compact || event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return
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
  }, [isOpen, compact])

  if (options.length === 0) return null
  const isUpdating = pendingOptionId !== null
  const popover = isOpen ? (
    <section
      ref={popoverRef}
      className="workspaceAgentSessionConfigPopover"
      data-compact={compact ? 'true' : undefined}
      role="dialog"
      aria-modal={compact || undefined}
      aria-label={t('agent.sessionConfigTitle')}
    >
      <header>
        <span>
          <strong>{t('agent.sessionConfigTitle')}</strong>
          <small>{t('agent.sessionConfigProvidedBy', { agent: agentName })}</small>
        </span>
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
      <div className="workspaceAgentSessionConfigList">
        {options.map((option) => (
          <SessionConfigControl
            key={option.id}
            option={option}
            disabled={disabled || isUpdating}
            pending={pendingOptionId === option.id}
            onChange={(value) => onChange(option.id, value)}
          />
        ))}
      </div>
    </section>
  ) : null
  return (
    <div
      ref={rootRef}
      className="workspaceAgentSessionConfig"
      data-open={isOpen ? 'true' : undefined}
    >
      <button
        ref={triggerRef}
        type="button"
        className="workspaceAgentSessionConfigSummary"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-label={t('agent.sessionConfigSummary', { summary })}
        title={t('agent.sessionConfigSummary', { summary })}
        aria-busy={isUpdating}
        disabled={disabled}
        onClick={() => {
          const nextOpen = !isOpen
          if (nextOpen) onOpen?.()
          setIsOpen(nextOpen)
        }}
      >
        {isUpdating ? (
          <IconLoader2
            className="workspaceAgentSessionConfigSpinner"
            size={13}
            stroke={1.8}
            aria-hidden="true"
          />
        ) : (
          <IconAdjustmentsHorizontal size={13} stroke={1.7} aria-hidden="true" />
        )}
        <span>{summary}</span>
        <IconChevronDown
          className="workspaceAgentSessionConfigChevron"
          size={12}
          stroke={1.7}
          aria-hidden="true"
        />
      </button>
      {compact && popover ? createPortal(<>
        <div className="workspaceAgentSessionConfigBackdrop" aria-hidden="true" />
        {popover}
      </>, document.body) : popover}
    </div>
  )
}

function SessionConfigControl({
  option,
  disabled,
  pending,
  onChange
}: {
  option: WorkspaceAgentSessionConfigOption
  disabled: boolean
  pending: boolean
  onChange(value: string | boolean): void
}): JSX.Element {
  return (
    <div
      className="workspaceAgentSessionConfigItem"
      data-pending={pending ? 'true' : undefined}
      aria-busy={pending}
    >
      <span className="workspaceAgentSessionConfigIcon" aria-hidden="true">
        <SessionConfigIcon category={option.category} />
      </span>
      <span className="workspaceAgentSessionConfigText">
        <strong>{option.name}</strong>
        {option.description ? <small>{option.description}</small> : null}
      </span>
      {option.type === 'select' ? (
        <select
          value={option.currentValue}
          disabled={disabled}
          aria-label={option.name}
          title={currentSelectDescription(option)}
          onChange={(event: ChangeEvent<HTMLSelectElement>) =>
            onChange(event.target.value)}
        >
          {!hasSelectValue(option.options, option.currentValue) ? (
            <option value={option.currentValue}>{option.currentValue}</option>
          ) : null}
          {option.options.map((item) => (
            item.type === 'option'
              ? (
                  <option key={item.value} value={item.value}>
                    {item.name}
                  </option>
                )
              : (
                  <optgroup key={item.id} label={item.name}>
                    {item.options.map((value) => (
                      <option key={value.value} value={value.value}>
                        {value.name}
                      </option>
                    ))}
                  </optgroup>
                )
          ))}
        </select>
      ) : (
        <button
          type="button"
          role="switch"
          aria-checked={option.currentValue}
          aria-label={option.name}
          disabled={disabled}
          onClick={() => onChange(!option.currentValue)}
        >
          <span aria-hidden="true">
            <span />
          </span>
        </button>
      )}
      {pending ? (
        <IconLoader2
          className="workspaceAgentSessionConfigItemSpinner"
          size={12}
          stroke={1.8}
          aria-hidden="true"
        />
      ) : null}
    </div>
  )
}

function SessionConfigIcon({
  category
}: {
  category: string | null
}): JSX.Element {
  const props = { size: 15, stroke: 1.65 }
  switch (category) {
    case 'model':
      return <IconCpu {...props} />
    case 'mode':
      return <IconShieldLock {...props} />
    case 'thought_level':
      return <IconBrain {...props} />
    case 'model_config':
      return <IconGauge {...props} />
    default:
      return <IconAdjustmentsHorizontal {...props} />
  }
}

export function createConfigSummary(
  options: WorkspaceAgentSessionConfigOption[]
): string {
  const ordered = [...options].sort((left, right) =>
    configSummaryPriority(left.category) - configSummaryPriority(right.category)
  )
  const values = ordered.flatMap((option) => {
    if (option.type === 'boolean') {
      return option.currentValue ? [option.name] : []
    }
    return [findSelectValueName(option.options, option.currentValue)]
  })
  return values.slice(0, 3).join(' · ') || options[0]?.name || ''
}

function configSummaryPriority(category: string | null): number {
  if (category === 'model') return 0
  if (category === 'mode') return 1
  if (category === 'thought_level') return 2
  if (category === 'model_config') return 3
  return 4
}

function findSelectValueName(
  items: WorkspaceAgentSessionConfigSelectItem[],
  currentValue: string
): string {
  for (const item of items) {
    if (item.type === 'option' && item.value === currentValue) return item.name
    if (item.type === 'group') {
      const value = item.options.find((candidate) =>
        candidate.value === currentValue)
      if (value) return value.name
    }
  }
  return currentValue
}

function hasSelectValue(
  items: WorkspaceAgentSessionConfigSelectItem[],
  currentValue: string
): boolean {
  return findSelectValueName(items, currentValue) !== currentValue ||
    items.some((item) =>
      item.type === 'option'
        ? item.value === currentValue
        : item.options.some((candidate) => candidate.value === currentValue)
    )
}

function currentSelectDescription(
  option: Extract<WorkspaceAgentSessionConfigOption, { type: 'select' }>
): string | undefined {
  for (const item of option.options) {
    if (item.type === 'option' && item.value === option.currentValue) {
      return item.description ?? undefined
    }
    if (item.type === 'group') {
      const value = item.options.find((candidate) =>
        candidate.value === option.currentValue)
      if (value) return value.description ?? undefined
    }
  }
  return undefined
}
