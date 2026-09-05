import IconCheck from '@tabler/icons-react/dist/esm/icons/IconCheck.mjs'
import IconSearch from '@tabler/icons-react/dist/esm/icons/IconSearch.mjs'
import IconSparkles from '@tabler/icons-react/dist/esm/icons/IconSparkles.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'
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

import {
  type WorkspaceAgentSkillId,
  type WorkspaceAgentSkillTarget
} from '@tylina/editor-host/workspace-agent-skills'
import { useI18n } from '../app/locale'
import {
  filterWorkspaceAgentSkills,
  getWorkspaceAgentSkill,
  WorkspaceAgentSkillIcon
} from './skill-catalog'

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
  const activeIndexRef = useRef(0)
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
    activeIndexRef.current = 0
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
    const skill = skills[Math.min(activeIndexRef.current, skills.length - 1)]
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
      const nextIndex =
        (activeIndexRef.current + direction + skills.length) % skills.length
      activeIndexRef.current = nextIndex
      setActiveIndex(nextIndex)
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
            onPointerMove={() => {
              activeIndexRef.current = index
              setActiveIndex(index)
            }}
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
