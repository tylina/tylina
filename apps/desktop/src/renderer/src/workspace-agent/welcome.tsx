import IconFilePlus from '@tabler/icons-react/dist/esm/icons/IconFilePlus.mjs'
import IconFilePencil from '@tabler/icons-react/dist/esm/icons/IconFilePencil.mjs'
import IconPaperclip from '@tabler/icons-react/dist/esm/icons/IconPaperclip.mjs'
import IconSparkles from '@tabler/icons-react/dist/esm/icons/IconSparkles.mjs'
import type { JSX } from 'react'

import type { TranslationKey } from '../../../shared/locale'
import type {
  WorkspaceAgentSkillId
} from '../../../shared/workspace-agent-skills'
import { useI18n } from '../app/locale'
import type {
  WorkspaceAgentDocumentState
} from './document-context-model'
import {
  getWorkspaceAgentSkill,
  WorkspaceAgentSkillIcon
} from './skill-catalog'

interface PromptStarter {
  id: string
  labelKey: TranslationKey
  promptKey: TranslationKey
  skillId: WorkspaceAgentSkillId
}

export function WorkspaceAgentWelcome({
  selectionLocation,
  insertionLocation,
  attachmentCount,
  documentState,
  disabled,
  onUsePrompt
}: {
  selectionLocation: string | null
  insertionLocation: string | null
  attachmentCount: number
  documentState: WorkspaceAgentDocumentState
  disabled: boolean
  onUsePrompt(prompt: string, skillId: WorkspaceAgentSkillId): void
}): JSX.Element {
  const { t } = useI18n()
  const hasSelection = selectionLocation !== null
  const hasInsertion = insertionLocation !== null
  const hasAttachments = attachmentCount > 0
  const starters = createPromptStarters({
    hasSelection,
    hasInsertion,
    documentState
  })

  return (
    <div
      className="workspaceAgentWelcome"
      data-context={
        hasSelection
          ? 'selection'
          : hasInsertion
            ? 'insertion'
            : hasAttachments
              ? 'attachment'
              : undefined
      }
    >
      <span className="workspaceAgentWelcomeIcon" aria-hidden="true">
        {hasSelection
          ? <IconFilePencil size={22} stroke={1.5} />
          : hasInsertion
            ? <IconFilePlus size={22} stroke={1.5} />
          : hasAttachments
            ? <IconPaperclip size={22} stroke={1.5} />
            : <IconSparkles size={22} stroke={1.5} />}
      </span>
      <strong>
        {hasSelection
          ? t('agent.selectionReadyTitle')
          : hasInsertion
            ? t('agent.insertionReadyTitle')
          : hasAttachments
            ? t('agent.attachmentsReadyTitle')
            : t('agent.emptyTitle')}
      </strong>
      <p>
        {hasSelection
          ? t('agent.selectionReadyDescription', {
              location: selectionLocation
            })
          : hasInsertion
            ? t('agent.insertionReadyDescription', {
                location: insertionLocation
              })
          : hasAttachments
            ? t('agent.attachmentsReadyDescription', {
                count: attachmentCount
              })
            : t('agent.emptyDescription')}
      </p>
      <div
        className="workspaceAgentPromptStarters"
        aria-label={t('agent.promptStarters')}
      >
        {starters.map((starter) => (
          <PromptStarterButton
            key={starter.id}
            starter={starter}
            disabled={disabled}
            onUsePrompt={onUsePrompt}
          />
        ))}
      </div>
    </div>
  )
}

function createPromptStarters({
  hasSelection,
  hasInsertion,
  documentState
}: {
  hasSelection: boolean
  hasInsertion: boolean
  documentState: WorkspaceAgentDocumentState
}): PromptStarter[] {
  if (hasSelection) {
    return [{
      id: 'improve-selection',
      labelKey: 'agent.starter.improveSelection',
      promptKey: 'agent.starter.improveSelectionPrompt',
      skillId: 'improve-writing'
    }, {
      id: 'summarize-selection',
      labelKey: 'agent.starter.summarizeSelection',
      promptKey: 'agent.starter.summarizeSelectionPrompt',
      skillId: 'summarize-content'
    }, {
      id: 'structure-selection',
      labelKey: 'agent.starter.structureSelection',
      promptKey: 'agent.starter.structureSelectionPrompt',
      skillId: 'organize-notes'
    }]
  }

  if (hasInsertion) {
    return [{
      id: 'continue-writing',
      labelKey: 'agent.starter.continueHere',
      promptKey: 'agent.skill.continue-writing.prompt',
      skillId: 'continue-writing'
    }, {
      id: 'organize-notes-here',
      labelKey: 'agent.starter.organizeHere',
      promptKey: 'agent.skill.organize-notes.prompt',
      skillId: 'organize-notes'
    }, {
      id: 'write-report-here',
      labelKey: 'agent.starter.reportHere',
      promptKey: 'agent.skill.write-report.prompt',
      skillId: 'write-report'
    }]
  }

  if (documentState === 'blank') {
    return [{
      id: 'draft-notes',
      labelKey: 'agent.starter.draftNotes',
      promptKey: 'agent.starter.draftNotesPrompt',
      skillId: 'organize-notes'
    }, {
      id: 'create-report',
      labelKey: 'agent.starter.createReport',
      promptKey: 'agent.starter.createReportPrompt',
      skillId: 'write-report'
    }, {
      id: 'create-complex-slides',
      labelKey: 'agent.starter.createSlides',
      promptKey: 'agent.starter.createSlidesPrompt',
      skillId: 'complex-slides'
    }]
  }

  return [{
    id: 'summarize-document',
    labelKey: 'agent.starter.summarizeDocument',
    promptKey: 'agent.starter.summarizeDocumentPrompt',
    skillId: 'summarize-content'
  }, {
    id: 'review-document',
    labelKey: 'agent.starter.reviewDocument',
    promptKey: 'agent.starter.reviewDocumentPrompt',
    skillId: 'improve-writing'
  }, {
    id: 'check-typst',
    labelKey: 'agent.starter.checkTypst',
    promptKey: 'agent.starter.checkTypstPrompt',
    skillId: 'typst-diagnostics'
  }]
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
      onClick={() => onUsePrompt(t(starter.promptKey), starter.skillId)}
    >
      <span aria-hidden="true">
        <WorkspaceAgentSkillIcon name={skill.icon} size={14} />
      </span>
      <span>
        <strong>{t(starter.labelKey)}</strong>
        <small>{t(skill.titleKey)}</small>
      </span>
    </button>
  )
}
