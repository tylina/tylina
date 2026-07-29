import {
  IconBook2,
  IconBug,
  IconCheck,
  IconFileText,
  IconMathFunction,
  IconNotes,
  IconPresentation,
  IconSearch,
  IconSparkles,
  IconTable,
  IconX
} from '@tabler/icons-react'
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import type {
  JSX,
  KeyboardEvent as ReactKeyboardEvent
} from 'react'

import type { TranslationKey } from '../../../shared/locale'
import {
  type WorkspaceAgentSkillId,
  type WorkspaceAgentSkillTarget
} from '../../../shared/workspace-agent-skills'
import { useI18n } from '../app/locale'

export type WorkspaceAgentSkillIconName =
  | 'notes'
  | 'report'
  | 'slides'
  | 'diagnostics'
  | 'academic'
  | 'math'
  | 'table'

export interface WorkspaceAgentSkillPresentation {
  id: WorkspaceAgentSkillId
  icon: WorkspaceAgentSkillIconName
  titleKey: TranslationKey
  descriptionKey: TranslationKey
  promptKey: TranslationKey
  rank: Record<WorkspaceAgentSkillTarget, number>
}

export const WORKSPACE_AGENT_SKILLS: WorkspaceAgentSkillPresentation[] = [{
  id: 'organize-notes',
  icon: 'notes',
  titleKey: 'agent.skill.organize-notes.title',
  descriptionKey: 'agent.skill.organize-notes.description',
  promptKey: 'agent.skill.organize-notes.prompt',
  rank: { blank: 0, selection: 3, document: 2 }
}, {
  id: 'write-report',
  icon: 'report',
  titleKey: 'agent.skill.write-report.title',
  descriptionKey: 'agent.skill.write-report.description',
  promptKey: 'agent.skill.write-report.prompt',
  rank: { blank: 1, selection: 5, document: 3 }
}, {
  id: 'touying-slides',
  icon: 'slides',
  titleKey: 'agent.skill.touying-slides.title',
  descriptionKey: 'agent.skill.touying-slides.description',
  promptKey: 'agent.skill.touying-slides.prompt',
  rank: { blank: 2, selection: 6, document: 4 }
}, {
  id: 'typst-diagnostics',
  icon: 'diagnostics',
  titleKey: 'agent.skill.typst-diagnostics.title',
  descriptionKey: 'agent.skill.typst-diagnostics.description',
  promptKey: 'agent.skill.typst-diagnostics.prompt',
  rank: { blank: 6, selection: 4, document: 0 }
}, {
  id: 'review-academic',
  icon: 'academic',
  titleKey: 'agent.skill.review-academic.title',
  descriptionKey: 'agent.skill.review-academic.description',
  promptKey: 'agent.skill.review-academic.prompt',
  rank: { blank: 4, selection: 0, document: 1 }
}, {
  id: 'review-math-proof',
  icon: 'math',
  titleKey: 'agent.skill.review-math-proof.title',
  descriptionKey: 'agent.skill.review-math-proof.description',
  promptKey: 'agent.skill.review-math-proof.prompt',
  rank: { blank: 5, selection: 1, document: 6 }
}, {
  id: 'clarify-table',
  icon: 'table',
  titleKey: 'agent.skill.clarify-table.title',
  descriptionKey: 'agent.skill.clarify-table.description',
  promptKey: 'agent.skill.clarify-table.prompt',
  rank: { blank: 3, selection: 2, document: 5 }
}]

export function getWorkspaceAgentSkill(
  id: WorkspaceAgentSkillId
): WorkspaceAgentSkillPresentation {
  return WORKSPACE_AGENT_SKILLS.find((skill) => skill.id === id) ??
    WORKSPACE_AGENT_SKILLS[0]
}

export function filterWorkspaceAgentSkills({
  query,
  target,
  translate
}: {
  query: string
  target: WorkspaceAgentSkillTarget
  translate(key: TranslationKey): string
}): WorkspaceAgentSkillPresentation[] {
  const terms = normalizeSkillSearchText(query).split(' ').filter(Boolean)
  return WORKSPACE_AGENT_SKILLS
    .filter((skill) => {
      if (terms.length === 0) return true
      const text = normalizeSkillSearchText([
        translate(skill.titleKey),
        translate(skill.descriptionKey)
      ].join(' '))
      return terms.every((term) => text.includes(term))
    })
    .sort((left, right) => left.rank[target] - right.rank[target])
}

export function WorkspaceAgentSkillPicker({
  target,
  selectedSkillId,
  onSelect,
  onRequestClose
}: {
  target: WorkspaceAgentSkillTarget
  selectedSkillId: WorkspaceAgentSkillId | null
  onSelect(id: WorkspaceAgentSkillId): void
  onRequestClose(restorePromptFocus: boolean): void
}): JSX.Element {
  const { t } = useI18n()
  const rootRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([])
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const skills = useMemo(
    () => filterWorkspaceAgentSkills({
      query,
      target,
      translate: (key) => t(key)
    }),
    [query, t, target]
  )

  useEffect(() => {
    searchRef.current?.focus()
  }, [])

  useEffect(() => {
    setActiveIndex(0)
  }, [query, target])

  useLayoutEffect(() => {
    itemRefs.current[activeIndex]?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex])

  useEffect(() => {
    const handleOutsidePointer = (event: PointerEvent): void => {
      if (
        event.target instanceof Node &&
        !(event.target instanceof Element &&
          event.target.closest('[data-agent-skill-trigger]')) &&
        !rootRef.current?.contains(event.target)
      ) {
        onRequestClose(false)
      }
    }
    document.addEventListener('pointerdown', handleOutsidePointer)
    return () => document.removeEventListener('pointerdown', handleOutsidePointer)
  }, [onRequestClose])

  const selectActiveSkill = (): void => {
    const skill = skills[Math.min(activeIndex, skills.length - 1)]
    if (skill) onSelect(skill.id)
  }

  const handleSearchKeyDown = (
    event: ReactKeyboardEvent<HTMLInputElement>
  ): void => {
    if (event.key === 'Escape') {
      event.preventDefault()
      onRequestClose(true)
      return
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (skills.length === 0) return
      const direction = event.key === 'ArrowDown' ? 1 : -1
      setActiveIndex((current) =>
        (current + direction + skills.length) % skills.length
      )
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      selectActiveSkill()
    }
  }

  return (
    <div
      ref={rootRef}
      className="workspaceAgentSkillPicker"
      data-agent-skill-picker
      role="dialog"
      aria-label={t('agent.builtInSkills')}
    >
      <label className="workspaceAgentSkillSearch">
        <IconSearch size={15} stroke={1.7} aria-hidden="true" />
        <input
          ref={searchRef}
          value={query}
          aria-label={t('agent.skillSearch')}
          aria-controls="workspace-agent-skill-results"
          aria-activedescendant={
            skills[activeIndex]
              ? `workspace-agent-skill-${skills[activeIndex].id}`
              : undefined
          }
          placeholder={t('agent.skillSearch')}
          onChange={(event) => setQuery(event.currentTarget.value)}
          onKeyDown={handleSearchKeyDown}
        />
        <kbd>Esc</kbd>
      </label>
      <div className="workspaceAgentSkillPickerHeading">
        <span>
          <IconSparkles size={13} stroke={1.7} aria-hidden="true" />
          <strong>{t('agent.builtInSkills')}</strong>
        </span>
        <small>{t(`agent.skillTarget.${target}`)}</small>
      </div>
      <div
        id="workspace-agent-skill-results"
        className="workspaceAgentSkillResults"
        role="listbox"
      >
        {skills.length > 0 ? skills.map((skill, index) => (
          <button
            id={`workspace-agent-skill-${skill.id}`}
            key={skill.id}
            ref={(element) => {
              itemRefs.current[index] = element
            }}
            type="button"
            role="option"
            aria-selected={selectedSkillId === skill.id}
            data-active={activeIndex === index ? 'true' : undefined}
            data-agent-skill-id={skill.id}
            onPointerMove={() => setActiveIndex(index)}
            onClick={() => onSelect(skill.id)}
          >
            <span className="workspaceAgentSkillResultIcon" aria-hidden="true">
              <WorkspaceAgentSkillIcon name={skill.icon} size={15} />
            </span>
            <span className="workspaceAgentSkillResultText">
              <strong>{t(skill.titleKey)}</strong>
              <small>{t(skill.descriptionKey)}</small>
            </span>
            {selectedSkillId === skill.id ? (
              <IconCheck
                className="workspaceAgentSkillResultCheck"
                size={14}
                stroke={2}
                aria-hidden="true"
              />
            ) : null}
          </button>
        )) : (
          <p>{t('agent.skillNoResults')}</p>
        )}
      </div>
      <footer>
        <span>{t('agent.skillPickerDescription')}</span>
        <kbd>↑↓</kbd>
        <kbd>↵</kbd>
      </footer>
    </div>
  )
}

export function SelectedWorkspaceAgentSkill({
  id,
  target,
  onRemove
}: {
  id: WorkspaceAgentSkillId
  target: WorkspaceAgentSkillTarget
  onRemove(): void
}): JSX.Element {
  const { t } = useI18n()
  const skill = getWorkspaceAgentSkill(id)
  const title = t(skill.titleKey)
  return (
    <div
      className="workspaceAgentComposerSkill"
      data-agent-selected-skill={id}
    >
      <span aria-hidden="true">
        <WorkspaceAgentSkillIcon name={skill.icon} size={14} />
      </span>
      <span>
        <strong>{title}</strong>
        <small>{t(`agent.skillTarget.${target}`)}</small>
      </span>
      <button
        type="button"
        aria-label={t('agent.removeSkill', { skill: title })}
        title={t('agent.removeSkill', { skill: title })}
        onClick={onRemove}
      >
        <IconX size={13} stroke={1.8} aria-hidden="true" />
      </button>
    </div>
  )
}

export function WorkspaceAgentSkillIcon({
  name,
  size
}: {
  name: WorkspaceAgentSkillIconName
  size: number
}): JSX.Element {
  const props = { size, stroke: 1.7, 'aria-hidden': true }
  switch (name) {
    case 'notes':
      return <IconNotes {...props} />
    case 'report':
      return <IconFileText {...props} />
    case 'slides':
      return <IconPresentation {...props} />
    case 'diagnostics':
      return <IconBug {...props} />
    case 'academic':
      return <IconBook2 {...props} />
    case 'math':
      return <IconMathFunction {...props} />
    case 'table':
      return <IconTable {...props} />
  }
}

function normalizeSkillSearchText(value: string): string {
  return value.normalize('NFKC').trim().toLocaleLowerCase().replace(/\s+/g, ' ')
}
