import {
  IconFilePencil,
  IconListCheck,
  IconPaperclip,
  IconPresentation,
  IconSparkles,
  IconWriting
} from '@tabler/icons-react'
import type { JSX } from 'react'

import type { TranslationKey } from '../../../shared/locale'
import { useI18n } from '../app/locale'
import type {
  WorkspaceAgentDocumentState
} from './document-context-model'

interface PromptStarter {
  id: string
  labelKey: TranslationKey
  promptKey: TranslationKey
  icon: JSX.Element
}

export function WorkspaceAgentWelcome({
  selectionLocation,
  attachmentCount,
  documentState,
  disabled,
  onUsePrompt
}: {
  selectionLocation: string | null
  attachmentCount: number
  documentState: WorkspaceAgentDocumentState
  disabled: boolean
  onUsePrompt(prompt: string): void
}): JSX.Element {
  const { t } = useI18n()
  const hasSelection = selectionLocation !== null
  const hasAttachments = attachmentCount > 0
  const starters = createPromptStarters({
    hasSelection,
    documentState
  })

  return (
    <div
      className="workspaceAgentWelcome"
      data-context={
        hasSelection ? 'selection' : hasAttachments ? 'attachment' : undefined
      }
    >
      <span className="workspaceAgentWelcomeIcon" aria-hidden="true">
        {hasSelection
          ? <IconFilePencil size={22} stroke={1.5} />
          : hasAttachments
            ? <IconPaperclip size={22} stroke={1.5} />
            : <IconSparkles size={22} stroke={1.5} />}
      </span>
      <strong>
        {hasSelection
          ? t('agent.selectionReadyTitle')
          : hasAttachments
            ? t('agent.attachmentsReadyTitle')
            : t('agent.emptyTitle')}
      </strong>
      <p>
        {hasSelection
          ? t('agent.selectionReadyDescription', {
              location: selectionLocation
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
          <button
            key={starter.id}
            type="button"
            data-agent-prompt-starter={starter.id}
            disabled={disabled}
            onClick={() => onUsePrompt(t(starter.promptKey))}
          >
            <span aria-hidden="true">{starter.icon}</span>
            <span>{t(starter.labelKey)}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

function createPromptStarters({
  hasSelection,
  documentState
}: {
  hasSelection: boolean
  documentState: WorkspaceAgentDocumentState
}): PromptStarter[] {
  if (hasSelection) {
    return [{
      id: 'improve-selection',
      labelKey: 'agent.starter.improveSelection',
      promptKey: 'agent.starter.improveSelectionPrompt',
      icon: <IconWriting size={14} stroke={1.7} />
    }, {
      id: 'summarize-selection',
      labelKey: 'agent.starter.summarizeSelection',
      promptKey: 'agent.starter.summarizeSelectionPrompt',
      icon: <IconSparkles size={14} stroke={1.7} />
    }, {
      id: 'structure-selection',
      labelKey: 'agent.starter.structureSelection',
      promptKey: 'agent.starter.structureSelectionPrompt',
      icon: <IconListCheck size={14} stroke={1.7} />
    }]
  }

  if (documentState === 'blank') {
    return [{
      id: 'draft-notes',
      labelKey: 'agent.starter.draftNotes',
      promptKey: 'agent.starter.draftNotesPrompt',
      icon: <IconWriting size={14} stroke={1.7} />
    }, {
      id: 'create-report',
      labelKey: 'agent.starter.createReport',
      promptKey: 'agent.starter.createReportPrompt',
      icon: <IconListCheck size={14} stroke={1.7} />
    }, {
      id: 'create-slides',
      labelKey: 'agent.starter.createSlides',
      promptKey: 'agent.starter.createSlidesPrompt',
      icon: <IconPresentation size={14} stroke={1.7} />
    }]
  }

  return [{
    id: 'summarize-document',
    labelKey: 'agent.starter.summarizeDocument',
    promptKey: 'agent.starter.summarizeDocumentPrompt',
    icon: <IconSparkles size={14} stroke={1.7} />
  }, {
    id: 'review-document',
    labelKey: 'agent.starter.reviewDocument',
    promptKey: 'agent.starter.reviewDocumentPrompt',
    icon: <IconWriting size={14} stroke={1.7} />
  }, {
    id: 'check-typst',
    labelKey: 'agent.starter.checkTypst',
    promptKey: 'agent.starter.checkTypstPrompt',
    icon: <IconListCheck size={14} stroke={1.7} />
  }]
}
