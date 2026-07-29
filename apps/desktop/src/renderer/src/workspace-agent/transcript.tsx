import {
  IconArrowsMove,
  IconBrain,
  IconCheck,
  IconChevronDown,
  IconFilePencil,
  IconFileSearch,
  IconHistory,
  IconSearch,
  IconShieldCheck,
  IconSwitchHorizontal,
  IconTerminal2,
  IconTool,
  IconTrash,
  IconWorld
} from '@tabler/icons-react'
import type { JSX } from 'react'

import { createWorkspacePathBasename } from '../../../shared/workspace-path'
import type {
  WorkspaceAgentToolKind
} from '../../../shared/workspace-agent'
import { useI18n } from '../app/locale'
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
import type {
  WorkspaceAgentTranscriptItem,
  WorkspaceAgentViewState
} from './model'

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
  onRespondPermission,
  onShowWorkspaceHistory
}: {
  item: WorkspaceAgentTranscriptItem
  onRespondPermission(requestId: string, optionId: string | null): void
  onShowWorkspaceHistory?: () => void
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
          <p>{item.text}</p>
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
                        : attachment.path}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        ) : <p>{item.text}</p>}
      </div>
    )
  }
  if (item.type === 'tool') {
    const canReviewChanges =
      item.status === 'completed' &&
      item.locations.length > 0 &&
      (item.kind === 'edit' || item.kind === 'delete' || item.kind === 'move') &&
      onShowWorkspaceHistory
    return (
      <div className="workspaceAgentToolCall" data-status={item.status ?? 'pending'}>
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
            onClick={onShowWorkspaceHistory}
          >
            <IconHistory size={12} stroke={1.8} aria-hidden="true" />
            {t('agent.reviewChanges')}
          </button>
        ) : null}
        <span className="workspaceAgentToolStatus" aria-hidden="true" />
      </div>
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
