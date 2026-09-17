import IconSparkles from '@tabler/icons-react/dist/esm/icons/IconSparkles.mjs'
import type { JSX } from 'react'

import type {
  WorkspaceAgentSkillId
} from '@tylina/editor-host/workspace-agent-skills'
import { useI18n } from '../app/locale'
import {
  getWorkspaceAgentSkill,
  WorkspaceAgentSkillIcon
} from './skill-catalog'

interface PromptStarter {
  id: string
  skillId: WorkspaceAgentSkillId
}

const PROMPT_STARTERS: PromptStarter[] = [{
  id: 'summarize-content',
  skillId: 'summarize-content'
}, {
  id: 'improve-writing',
  skillId: 'improve-writing'
}, {
  id: 'quick-slides',
  skillId: 'quick-slides'
}, {
  id: 'write-cv',
  skillId: 'write-cv'
}, {
  id: 'create-poster',
  skillId: 'create-poster'
}, {
  id: 'engrave-music',
  skillId: 'engrave-music'
}]

export function WorkspaceAgentWelcome({
  disabled,
  onOpenSkills,
  onUsePrompt
}: {
  disabled: boolean
  onOpenSkills(): void
  onUsePrompt(prompt: string, skillId: WorkspaceAgentSkillId): void
}): JSX.Element {
  const { t } = useI18n()

  return (
    <div className="workspaceAgentWelcome">
      <span className="workspaceAgentWelcomeIcon" aria-hidden="true">
        <IconSparkles size={22} stroke={1.5} />
      </span>
      <strong>{t('agent.emptyTitle')}</strong>
      <div
        className="workspaceAgentPromptStarters"
        aria-label={t('agent.promptStarters')}
      >
        {PROMPT_STARTERS.map((starter) => (
          <PromptStarterButton
            key={starter.id}
            starter={starter}
            disabled={disabled}
            onUsePrompt={onUsePrompt}
          />
        ))}
        <button
          type="button"
          data-agent-more-skills
          disabled={disabled}
          onClick={onOpenSkills}
        >
          <span aria-hidden="true">
            <IconSparkles size={14} stroke={1.7} />
          </span>
          <span>
            <strong>{t('agent.moreSkills')}</strong>
            <small>{t('agent.moreSkillsDescription')}</small>
          </span>
        </button>
      </div>
    </div>
  )
}

function PromptStarterButton({
  starter,
  disabled,
  onUsePrompt
}: {
  starter: PromptStarter
  disabled: boolean
  onUsePrompt(prompt: string, skillId: WorkspaceAgentSkillId): void
}): JSX.Element {
  const { t } = useI18n()
  const skill = getWorkspaceAgentSkill(starter.skillId)
  return (
    <button
      type="button"
      data-agent-prompt-starter={starter.id}
      data-agent-prompt-skill={starter.skillId}
      disabled={disabled}
      onClick={() => onUsePrompt(t(skill.promptKey), starter.skillId)}
    >
      <span aria-hidden="true">
        <WorkspaceAgentSkillIcon name={skill.icon} size={14} />
      </span>
      <span>
        <strong>{t(skill.titleKey)}</strong>
        <small>{t(skill.descriptionKey)}</small>
      </span>
    </button>
  )
}
