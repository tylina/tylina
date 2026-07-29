import { IconSlash } from '@tabler/icons-react'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import type {
  JSX,
  KeyboardEvent as ReactKeyboardEvent,
  RefObject
} from 'react'

import type {
  WorkspaceAgentCommand
} from '../../../shared/workspace-agent'
import { useI18n } from '../app/locale'

const COMMAND_PICKER_ID = 'workspace-agent-command-picker'

export function useWorkspaceAgentCommandPicker({
  sessionId,
  commands,
  prompt,
  disabled,
  inputRef,
  setPrompt,
  onOpen
}: {
  sessionId: string | null
  commands: WorkspaceAgentCommand[]
  prompt: string
  disabled: boolean
  inputRef: RefObject<HTMLTextAreaElement | null>
  setPrompt(prompt: string): void
  onOpen(): void
}) {
  const [dismissedPrompt, setDismissedPrompt] = useState<string | null>(null)
  const [activeIndex, setActiveIndex] = useState(0)
  const query = getWorkspaceAgentCommandQuery(prompt)
  const filteredCommands = useMemo(
    () => filterWorkspaceAgentCommands(commands, query ?? ''),
    [commands, query]
  )
  const isOpen =
    !disabled &&
    commands.length > 0 &&
    query !== null &&
    dismissedPrompt !== prompt
  const canOpen =
    !disabled &&
    commands.length > 0 &&
    (prompt.trim().length === 0 || query !== null)

  useEffect(() => {
    setDismissedPrompt(null)
    setActiveIndex(0)
  }, [sessionId])

  useEffect(() => {
    setActiveIndex(0)
  }, [query, commands])

  const dismiss = useCallback(() => {
    setDismissedPrompt(prompt)
  }, [prompt])

  useEffect(() => {
    if (!isOpen) return
    const handlePointerDown = (event: PointerEvent): void => {
      const target = event.target
      if (!(target instanceof Element)) return
      if (
        target.closest('[data-agent-command-picker]') ||
        target.closest('[data-agent-command-trigger]') ||
        target === inputRef.current
      ) {
        return
      }
      dismiss()
    }
    document.addEventListener('pointerdown', handlePointerDown)
    return () => document.removeEventListener('pointerdown', handlePointerDown)
  }, [dismiss, inputRef, isOpen])

  const selectCommand = useCallback((command: WorkspaceAgentCommand) => {
    setPrompt(`/${command.name} `)
    setDismissedPrompt(`/${command.name} `)
    window.requestAnimationFrame(() => inputRef.current?.focus())
  }, [inputRef, setPrompt])

  const open = useCallback(() => {
    if (!canOpen) return
    onOpen()
    setDismissedPrompt(null)
    if (prompt.trim().length === 0) setPrompt('/')
    window.requestAnimationFrame(() => inputRef.current?.focus())
  }, [canOpen, inputRef, onOpen, prompt, setPrompt])

  const updatePrompt = useCallback((value: string) => {
    if (value !== dismissedPrompt) setDismissedPrompt(null)
    setPrompt(value)
  }, [dismissedPrompt, setPrompt])

  const handlePromptKeyDown = useCallback((
    event: ReactKeyboardEvent<HTMLTextAreaElement>
  ): boolean => {
    if (!isOpen) return false
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      dismiss()
      return true
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const offset = event.key === 'ArrowDown' ? 1 : -1
      setActiveIndex((current) => {
        if (filteredCommands.length === 0) return 0
        return (
          current +
          offset +
          filteredCommands.length
        ) % filteredCommands.length
      })
      return true
    }
    if (
      event.key === 'Enter' &&
      !event.shiftKey &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey &&
      !event.nativeEvent.isComposing
    ) {
      const command = filteredCommands[activeIndex]
      if (!command) return false
      event.preventDefault()
      event.stopPropagation()
      selectCommand(command)
      return true
    }
    return false
  }, [
    activeIndex,
    dismiss,
    filteredCommands,
    isOpen,
    selectCommand
  ])

  return {
    activeIndex,
    activeOptionId: filteredCommands[activeIndex]
      ? `${COMMAND_PICKER_ID}-option-${activeIndex}`
      : undefined,
    canOpen,
    filteredCommands,
    handlePromptKeyDown,
    isOpen,
    open,
    pickerId: COMMAND_PICKER_ID,
    selectCommand,
    setActiveIndex,
    updatePrompt
  }
}

export function WorkspaceAgentCommandPicker({
  commands,
  activeIndex,
  agentName,
  onActiveIndexChange,
  onSelect
}: {
  commands: WorkspaceAgentCommand[]
  activeIndex: number
  agentName: string
  onActiveIndexChange(index: number): void
  onSelect(command: WorkspaceAgentCommand): void
}): JSX.Element {
  const { t } = useI18n()
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([])

  useLayoutEffect(() => {
    itemRefs.current[activeIndex]?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex])

  return (
    <section
      id={COMMAND_PICKER_ID}
      className="workspaceAgentCommandPicker"
      data-agent-command-picker
      role="listbox"
      aria-label={t('agent.commands')}
    >
      <header className="workspaceAgentCommandPickerHeader">
        <span aria-hidden="true">
          <IconSlash size={14} stroke={1.8} />
        </span>
        <span>
          <strong>{t('agent.commands')}</strong>
          <small>{t('agent.commandsProvidedBy', { agent: agentName })}</small>
        </span>
      </header>
      <div className="workspaceAgentCommandResults">
        {commands.length === 0 ? (
          <p>{t('agent.commandNoResults')}</p>
        ) : commands.map((command, index) => (
          <button
            id={`${COMMAND_PICKER_ID}-option-${index}`}
            key={command.name}
            ref={(element) => {
              itemRefs.current[index] = element
            }}
            type="button"
            role="option"
            aria-selected={index === activeIndex}
            data-active={index === activeIndex ? 'true' : undefined}
            data-agent-command-name={command.name}
            onPointerMove={() => onActiveIndexChange(index)}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onSelect(command)}
          >
            <span className="workspaceAgentCommandMark" aria-hidden="true">
              /
            </span>
            <span className="workspaceAgentCommandText">
              <strong>{command.name}</strong>
              {command.description ? <small>{command.description}</small> : null}
              {command.inputHint ? (
                <em>{t('agent.commandArguments', {
                  hint: command.inputHint
                })}</em>
              ) : null}
            </span>
          </button>
        ))}
      </div>
    </section>
  )
}

export function getWorkspaceAgentCommandQuery(prompt: string): string | null {
  if (!prompt.startsWith('/')) return null
  const query = prompt.slice(1)
  for (const character of query) {
    if (character.trim().length === 0) return null
  }
  return query
}

export function filterWorkspaceAgentCommands(
  commands: WorkspaceAgentCommand[],
  query: string
): WorkspaceAgentCommand[] {
  const normalizedQuery = query.toLocaleLowerCase()
  if (!normalizedQuery) return commands
  return commands.filter((command) =>
    command.name.toLocaleLowerCase().includes(normalizedQuery) ||
    command.description.toLocaleLowerCase().includes(normalizedQuery) ||
    command.inputHint?.toLocaleLowerCase().includes(normalizedQuery)
  )
}
