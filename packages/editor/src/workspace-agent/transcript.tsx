import IconArrowsMove from '@tabler/icons-react/dist/esm/icons/IconArrowsMove.mjs'
import IconBrain from '@tabler/icons-react/dist/esm/icons/IconBrain.mjs'
import IconCheck from '@tabler/icons-react/dist/esm/icons/IconCheck.mjs'
import IconChevronDown from '@tabler/icons-react/dist/esm/icons/IconChevronDown.mjs'
import IconCopy from '@tabler/icons-react/dist/esm/icons/IconCopy.mjs'
import IconFilePencil from '@tabler/icons-react/dist/esm/icons/IconFilePencil.mjs'
import IconFileSearch from '@tabler/icons-react/dist/esm/icons/IconFileSearch.mjs'
import IconHistory from '@tabler/icons-react/dist/esm/icons/IconHistory.mjs'
import IconSearch from '@tabler/icons-react/dist/esm/icons/IconSearch.mjs'
import IconShieldCheck from '@tabler/icons-react/dist/esm/icons/IconShieldCheck.mjs'
import IconSwitchHorizontal from '@tabler/icons-react/dist/esm/icons/IconSwitchHorizontal.mjs'
import IconTerminal2 from '@tabler/icons-react/dist/esm/icons/IconTerminal2.mjs'
import IconTool from '@tabler/icons-react/dist/esm/icons/IconTool.mjs'
import IconTrash from '@tabler/icons-react/dist/esm/icons/IconTrash.mjs'
import IconWorld from '@tabler/icons-react/dist/esm/icons/IconWorld.mjs'
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
  type SyntheticEvent
} from 'react'

import { createWorkspacePathBasename } from '@tylina/editor-host/workspace-path'
import type {
  WorkspaceAgentSessionStatus,
  WorkspaceAgentToolKind
} from '@tylina/editor-host/workspace-agent'
import { useI18n } from '../app/locale'
import type {
  WorkspaceHistoryReviewTarget
} from '../history/open-request'
import {
  AgentAttachmentIcon,
  createAttachmentKey,
  formatInsertionLocation,
  formatSelectionLocation
} from './attachment-ui'
import {
  getWorkspaceAgentSkill,
  WorkspaceAgentSkillIcon
} from './skill-catalog'
import {
  createWorkspaceAgentToolHistoryKey,
  isWorkspaceAgentMutatingToolKind
} from './edit-history'
import { WorkspaceAgentMarkdown } from './markdown'
import type {
  WorkspaceAgentLinkNavigation
} from './link-navigation'
import type {
  WorkspaceAgentTranscriptItem,
  WorkspaceAgentViewState
} from './model'

type WorkspaceAgentTranscriptBlock =
  | {
      id: string
      type: 'item'
      item: WorkspaceAgentTranscriptItem
    }
  | {
      id: string
      type: 'activity'
      items: WorkspaceAgentTranscriptItem[]
    }

export function AgentTranscript({
  agentId = '',
  sessionId = '',
  items,
  status,
  renderingActive = true,
  historyReviewTargets = EMPTY_HISTORY_REVIEW_TARGETS,
  linkNavigation,
  onRespondPermission,
  onShowWorkspaceHistory
}: {
  agentId?: string
  sessionId?: string
  items: WorkspaceAgentTranscriptItem[]
  status: WorkspaceAgentSessionStatus | null
  renderingActive?: boolean
  historyReviewTargets?: ReadonlyMap<string, WorkspaceHistoryReviewTarget>
  linkNavigation?: WorkspaceAgentLinkNavigation
  onRespondPermission(requestId: string, optionId: string | null): void
  onShowWorkspaceHistory?(target?: WorkspaceHistoryReviewTarget): void
}): JSX.Element {
  const [pointerSelectionActive, setPointerSelectionActive] = useState(false)
  const snapshotRef = useRef({ items, status })
  if (!pointerSelectionActive) snapshotRef.current = { items, status }
  const visibleSnapshot = pointerSelectionActive
    ? snapshotRef.current
    : { items, status }
  const blocks = useMemo(
    () => createWorkspaceAgentTranscriptBlocks(visibleSnapshot.items),
    [visibleSnapshot.items]
  )
  const lastItemId = visibleSnapshot.items.at(-1)?.id ?? null
  const lastBlockId = blocks.at(-1)?.id ?? null
  const turnIsRunning =
    visibleSnapshot.status === 'running' ||
    visibleSnapshot.status === 'cancelling'

  useEffect(() => {
    const finishPointerSelection = (): void => {
      setPointerSelectionActive(false)
    }
    window.addEventListener('pointerup', finishPointerSelection, true)
    window.addEventListener('pointercancel', finishPointerSelection, true)
    window.addEventListener('blur', finishPointerSelection)
    return () => {
      window.removeEventListener('pointerup', finishPointerSelection, true)
      window.removeEventListener('pointercancel', finishPointerSelection, true)
      window.removeEventListener('blur', finishPointerSelection)
    }
  }, [])

  return (
    <div
      className="workspaceAgentTranscriptItems"
      data-agent-transcript-interaction-locked={
        pointerSelectionActive ? 'true' : undefined
      }
      onPointerDownCapture={(event) => {
        if (
          event.button !== 0 ||
          (status !== 'running' && status !== 'cancelling')
        ) return
        setPointerSelectionActive(true)
      }}
    >
      {blocks.map((block) =>
        block.type === 'activity' ? (
          <AgentActivity
            key={block.id}
            items={block.items}
            active={block.id === lastBlockId && turnIsRunning}
            streamingItemId={
              block.id === lastBlockId && turnIsRunning
                ? lastItemId
                : null
            }
            sessionId={sessionId}
            agentId={agentId}
            renderingActive={renderingActive && !pointerSelectionActive}
            historyReviewTargets={historyReviewTargets}
            linkNavigation={linkNavigation}
            onRespondPermission={onRespondPermission}
            onShowWorkspaceHistory={onShowWorkspaceHistory}
          />
        ) : (
          <AgentTranscriptItem
            key={block.id}
            item={block.item}
            streaming={
              block.item.id === lastItemId &&
              block.item.type === 'message' &&
              (block.item.role === 'agent' ||
                block.item.role === 'thought') &&
              turnIsRunning
            }
            renderingActive={renderingActive && !pointerSelectionActive}
            historyReviewTarget={
              block.item.type === 'tool'
                ? historyReviewTargets.get(createWorkspaceAgentToolHistoryKey(
                    agentId,
                    sessionId,
                    block.item.toolCallId
                  ))
                : undefined
            }
            linkNavigation={linkNavigation}
            onRespondPermission={onRespondPermission}
            onShowWorkspaceHistory={onShowWorkspaceHistory}
          />
        )
      )}
    </div>
  )
}

export function AgentPlan({
  entries
}: {
  entries: WorkspaceAgentViewState['plan']
}): JSX.Element {
  const { t } = useI18n()
  return (
    <details className="workspaceAgentPlan" open>
      <summary>
        <IconBrain size={14} stroke={1.7} aria-hidden="true" />
        <span>{t('agent.plan')}</span>
        <IconChevronDown
          className="workspaceAgentDisclosure"
          size={13}
          stroke={1.8}
          aria-hidden="true"
        />
      </summary>
      <ol>
        {entries.map((entry, index) => (
          <li key={`${index}:${entry.content}`} data-status={entry.status}>
            <span aria-hidden="true">
              {entry.status === 'completed'
                ? <IconCheck size={12} stroke={2} />
                : index + 1}
            </span>
            <p>{entry.content}</p>
          </li>
        ))}
      </ol>
    </details>
  )
}

export function AgentTranscriptItem({
  item,
  compact = false,
  streaming = false,
  renderingActive = true,
  historyReviewTarget,
  linkNavigation,
  onRespondPermission,
  onShowWorkspaceHistory
}: {
  item: WorkspaceAgentTranscriptItem
  compact?: boolean
  streaming?: boolean
  renderingActive?: boolean
  historyReviewTarget?: WorkspaceHistoryReviewTarget
  linkNavigation?: WorkspaceAgentLinkNavigation
  onRespondPermission(requestId: string, optionId: string | null): void
  onShowWorkspaceHistory?(target?: WorkspaceHistoryReviewTarget): void
}): JSX.Element {
  const { t } = useI18n()
  if (item.type === 'message') {
    if (item.role === 'thought') {
      return (
        <details className="workspaceAgentThought">
          <summary>
            <IconBrain size={13} stroke={1.7} aria-hidden="true" />
            <span>{t('agent.thinking')}</span>
            <IconChevronDown
              className="workspaceAgentDisclosure"
              size={12}
              stroke={1.8}
              aria-hidden="true"
            />
          </summary>
          <p className="workspaceAgentThoughtBody">{item.text}</p>
        </details>
      )
    }
    return (
      <div className="workspaceAgentMessage" data-role={item.role}>
        {item.role === 'user' ? (
          <div className="workspaceAgentMessageBody">
            <p>{item.text}</p>
            {item.skill || item.attachments.length > 0 ? (
              <div className="workspaceAgentMessageContext">
                {item.skill ? (
                  <span data-agent-message-skill={item.skill.id}>
                    <WorkspaceAgentSkillIcon
                      name={getWorkspaceAgentSkill(item.skill.id).icon}
                      size={12}
                    />
                    {t(getWorkspaceAgentSkill(item.skill.id).titleKey)}
                    {' · '}
                    {t(`agent.skillTarget.${item.skill.target}`)}
                  </span>
                ) : null}
                {item.attachments.map((attachment) => (
                  <span key={createAttachmentKey(attachment)}>
                    <AgentAttachmentIcon attachment={attachment} size={12} />
                    {attachment.kind === 'selection'
                      ? formatSelectionLocation(attachment, t)
                      : attachment.kind === 'insertion-point'
                        ? formatInsertionLocation(attachment, t)
                        : attachment.kind === 'semantic-node'
                          ? formatSelectionLocation(attachment, t)
                        : attachment.path}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        ) : (
          <div className="workspaceAgentMessageResponse">
            <WorkspaceAgentMarkdown
              text={item.text}
              streaming={streaming}
              renderingActive={renderingActive}
              linkNavigation={linkNavigation}
            />
            {!streaming ? <AgentMessageActions text={item.text} /> : null}
          </div>
        )}
      </div>
    )
  }
  if (item.type === 'tool') {
    return (
      <AgentToolCall
        item={item}
        compact={compact}
        historyReviewTarget={historyReviewTarget}
        onShowWorkspaceHistory={onShowWorkspaceHistory}
      />
    )
  }
  return (
    <section className="workspaceAgentPermission">
      <div className="workspaceAgentPermissionTitle">
        <IconShieldCheck size={16} stroke={1.7} aria-hidden="true" />
        <span>
          <small>{t('agent.permissionRequired')}</small>
          <strong>{item.title}</strong>
        </span>
      </div>
      {item.selectedOptionId === undefined ? (
        <div className="workspaceAgentPermissionActions">
          {item.options.map((option) => (
            <button
              key={option.id}
              type="button"
              data-kind={option.kind}
              onClick={() => onRespondPermission(item.requestId, option.id)}
            >
              {option.name}
            </button>
          ))}
          <button
            type="button"
            data-kind="cancel"
            onClick={() => onRespondPermission(item.requestId, null)}
          >
            {t('agent.permissionCancel')}
          </button>
        </div>
      ) : (
        <small className="workspaceAgentPermissionResolved">
          <IconCheck size={12} stroke={2} aria-hidden="true" />
          {t('agent.permissionResolved')}
        </small>
      )}
    </section>
  )
}

function AgentMessageActions({ text }: { text: string }): JSX.Element {
  const { t } = useI18n()
  const [copied, setCopied] = useState(false)
  const resetTimeoutRef = useRef<number | null>(null)
  useEffect(() => () => {
    if (resetTimeoutRef.current !== null) {
      window.clearTimeout(resetTimeoutRef.current)
    }
  }, [])
  const label = t(copied ? 'agent.responseCopied' : 'agent.copyResponse')
  return (
    <div className="workspaceAgentMessageActions" data-agent-message-actions>
      <button
        type="button"
        aria-label={label}
        title={label}
        onClick={() => {
          void writeAgentResponseToClipboard(text).then((didCopy) => {
            if (!didCopy) return
            setCopied(true)
            if (resetTimeoutRef.current !== null) {
              window.clearTimeout(resetTimeoutRef.current)
            }
            resetTimeoutRef.current = window.setTimeout(() => {
              resetTimeoutRef.current = null
              setCopied(false)
            }, 1600)
          })
        }}
      >
        {copied
          ? <IconCheck size={13} stroke={2} aria-hidden="true" />
          : <IconCopy size={13} stroke={1.8} aria-hidden="true" />}
      </button>
    </div>
  )
}

async function writeAgentResponseToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

function AgentToolCall({
  item,
  compact,
  historyReviewTarget,
  onShowWorkspaceHistory
}: {
  item: Extract<WorkspaceAgentTranscriptItem, { type: 'tool' }>
  compact: boolean
  historyReviewTarget?: WorkspaceHistoryReviewTarget
  onShowWorkspaceHistory?(target?: WorkspaceHistoryReviewTarget): void
}): JSX.Element {
  const { t } = useI18n()
  const hasDetails = Boolean(
    item.details?.input || item.details?.content || item.details?.output
  )
  const canReviewChanges = Boolean(
    item.status === 'completed' &&
    isWorkspaceAgentMutatingToolKind(item.kind) &&
    historyReviewTarget &&
    onShowWorkspaceHistory
  )
  const attributes = {
    className: 'workspaceAgentToolCall',
    'data-compact': compact ? 'true' : undefined,
    'data-impact': isWorkspaceAgentMutatingToolKind(item.kind)
      ? 'mutation'
      : undefined,
    'data-status': item.status ?? 'pending'
  }
  const header = (
    <>
      <span className="workspaceAgentToolIcon" aria-hidden="true">
        <AgentToolIcon kind={item.kind} />
      </span>
      <span className="workspaceAgentToolText">
        <strong>{item.title}</strong>
        {item.locations.length ? (
          <small>
            {item.locations.map((location) =>
              `${createWorkspacePathBasename(location.path) || location.path}${
                location.line === null ? '' : `:${location.line}`
              }`
            ).join(', ')}
          </small>
        ) : null}
      </span>
      {canReviewChanges ? (
        <button
          type="button"
          className="workspaceAgentToolReview"
          onClick={(event) => {
            event.stopPropagation()
            onShowWorkspaceHistory?.(historyReviewTarget)
          }}
        >
          <IconHistory size={12} stroke={1.8} aria-hidden="true" />
          {t('agent.reviewChanges')}
        </button>
      ) : null}
      <span className="workspaceAgentToolStatus" aria-hidden="true" />
      {hasDetails ? (
        <IconChevronDown
          className="workspaceAgentDisclosure"
          size={12}
          stroke={1.8}
          aria-hidden="true"
        />
      ) : null}
    </>
  )

  if (!hasDetails) return <div {...attributes}>{header}</div>
  return (
    <details {...attributes} data-agent-tool-details>
      <summary>{header}</summary>
      <div className="workspaceAgentToolDetails">
        {item.details?.input ? (
          <AgentToolDetail label={t('agent.toolInput')} text={item.details.input} />
        ) : null}
        {item.details?.content ? (
          <AgentToolDetail
            label={t('agent.toolContent')}
            text={item.details.content}
          />
        ) : null}
        {item.details?.output ? (
          <AgentToolDetail label={t('agent.toolOutput')} text={item.details.output} />
        ) : null}
      </div>
    </details>
  )
}

function AgentToolDetail({
  label,
  text
}: {
  label: string
  text: string
}): JSX.Element {
  return (
    <section className="workspaceAgentToolDetail">
      <strong>{label}</strong>
      <pre>{text}</pre>
    </section>
  )
}

function AgentActivity({
  items,
  active,
  streamingItemId,
  agentId,
  sessionId,
  renderingActive,
  historyReviewTargets,
  linkNavigation,
  onRespondPermission,
  onShowWorkspaceHistory
}: {
  items: WorkspaceAgentTranscriptItem[]
  active: boolean
  streamingItemId: string | null
  agentId: string
  sessionId: string
  renderingActive: boolean
  historyReviewTargets: ReadonlyMap<string, WorkspaceHistoryReviewTarget>
  linkNavigation?: WorkspaceAgentLinkNavigation
  onRespondPermission(requestId: string, optionId: string | null): void
  onShowWorkspaceHistory?(target?: WorkspaceHistoryReviewTarget): void
}): JSX.Element {
  const { t } = useI18n()
  const isRunning = items.some(
    (item) =>
      item.type === 'tool' &&
      (item.status === null ||
        item.status === 'pending' ||
        item.status === 'in_progress')
  ) || active
  const disclosure = useStableAgentDisclosure(isRunning)
  return (
    <details
      className="workspaceAgentActivity"
      data-status={isRunning ? 'running' : 'completed'}
      open={disclosure.open}
      onToggle={disclosure.onToggle}
    >
      <summary>
        <span className="workspaceAgentActivityIcon" aria-hidden="true">
          <IconBrain size={13} stroke={1.7} />
        </span>
        <span className="workspaceAgentActivitySummary">
          <strong>{t('agent.activity')}</strong>
          {items.some((item) => item.type === 'tool') && (
            <small>{t('agent.activityToolCalls', { count: items.filter((item) => item.type === 'tool').length })}</small>
          )}
        </span>
        <span className="workspaceAgentActivityStatus" aria-hidden="true" />
        <IconChevronDown
          className="workspaceAgentDisclosure"
          size={12}
          stroke={1.8}
          aria-hidden="true"
        />
      </summary>
      <div className="workspaceAgentActivityBody">
        {items.map((item) =>
          item.type === 'message' && item.role === 'thought' ? (
            <AgentActivityThought
              key={item.id}
              item={item}
              streaming={item.id === streamingItemId}
            />
          ) : (
            <AgentTranscriptItem
              key={item.id}
              item={item}
              compact
              renderingActive={renderingActive}
              historyReviewTarget={
                item.type === 'tool'
                  ? historyReviewTargets.get(createWorkspaceAgentToolHistoryKey(
                      agentId,
                      sessionId,
                      item.toolCallId
                    ))
                  : undefined
              }
              linkNavigation={linkNavigation}
              onRespondPermission={onRespondPermission}
              onShowWorkspaceHistory={onShowWorkspaceHistory}
            />
          )
        )}
      </div>
    </details>
  )
}

function AgentActivityThought({
  item,
  streaming
}: {
  item: Extract<WorkspaceAgentTranscriptItem, { type: 'message' }>
  streaming: boolean
}): JSX.Element {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  return (
    <details
      className="workspaceAgentActivityThought"
      data-status={streaming ? 'running' : 'completed'}
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        <span className="workspaceAgentActivityRowIcon" aria-hidden="true">
          <IconBrain size={14} stroke={1.7} />
        </span>
        <span className="workspaceAgentActivityThoughtSummary">
          {createAgentThoughtSummary(item.text, t('agent.thinking'), streaming)}
        </span>
        <IconChevronDown
          className="workspaceAgentDisclosure"
          size={11}
          stroke={1.8}
          aria-hidden="true"
        />
      </summary>
      {open ? (
        <p className="workspaceAgentActivityThoughtBody">{item.text}</p>
      ) : null}
    </details>
  )
}

function useStableAgentDisclosure(forcedOpen: boolean): {
  open: boolean
  onToggle(event: SyntheticEvent<HTMLDetailsElement>): void
} {
  const [open, setOpen] = useState(forcedOpen)
  const previousForcedOpenRef = useRef(forcedOpen)
  useLayoutEffect(() => {
    if (previousForcedOpenRef.current === forcedOpen) return
    previousForcedOpenRef.current = forcedOpen
    setOpen(forcedOpen)
  }, [forcedOpen])
  return {
    open,
    onToggle(event) {
      if (forcedOpen && !event.currentTarget.open) {
        setOpen(true)
        return
      }
      setOpen(event.currentTarget.open)
    }
  }
}

function createAgentThoughtSummary(
  text: string,
  fallback: string,
  streaming = false
): string {
  const visible = text.trim()
  if (!visible) return fallback
  const newline = streaming ? visible.lastIndexOf('\n') : visible.indexOf('\n')
  const line = newline < 0
    ? visible
    : streaming
      ? visible.slice(newline + 1)
      : visible.slice(0, newline)
  return line.trim().replace(/\s+/g, ' ') || fallback
}

export function createWorkspaceAgentTranscriptBlocks(
  items: WorkspaceAgentTranscriptItem[]
): WorkspaceAgentTranscriptBlock[] {
  const blocks: WorkspaceAgentTranscriptBlock[] = []
  let activityItems: WorkspaceAgentTranscriptItem[] = []
  const flushActivity = (): void => {
    if (activityItems.length === 0) return
    blocks.push({
      id: `activity:${activityItems[0].id}`,
      type: 'activity',
      items: activityItems
    })
    activityItems = []
  }

  for (const item of items) {
    if (item.type === 'tool' && isWorkspaceAgentMutatingToolKind(item.kind)) {
      flushActivity()
      blocks.push({ id: item.id, type: 'item', item })
      continue
    }
    if (
      item.type === 'tool' ||
      (item.type === 'message' && item.role === 'thought')
    ) {
      activityItems.push(item)
      continue
    }
    flushActivity()
    blocks.push({ id: item.id, type: 'item', item })
  }
  flushActivity()
  return blocks
}

const EMPTY_HISTORY_REVIEW_TARGETS =
  new Map<string, WorkspaceHistoryReviewTarget>()

function AgentToolIcon({
  kind
}: {
  kind: WorkspaceAgentToolKind | null
}): JSX.Element {
  const iconProps = { size: 14, stroke: 1.8 }
  switch (kind) {
    case 'read':
      return <IconFileSearch {...iconProps} />
    case 'edit':
      return <IconFilePencil {...iconProps} />
    case 'delete':
      return <IconTrash {...iconProps} />
    case 'move':
      return <IconArrowsMove {...iconProps} />
    case 'search':
      return <IconSearch {...iconProps} />
    case 'execute':
      return <IconTerminal2 {...iconProps} />
    case 'think':
      return <IconBrain {...iconProps} />
    case 'fetch':
      return <IconWorld {...iconProps} />
    case 'switch_mode':
      return <IconSwitchHorizontal {...iconProps} />
    default:
      return <IconTool {...iconProps} />
  }
}
