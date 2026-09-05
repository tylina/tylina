import IconCheck from '@tabler/icons-react/dist/esm/icons/IconCheck.mjs'
import IconLoader2 from '@tabler/icons-react/dist/esm/icons/IconLoader2.mjs'
import IconTerminal2 from '@tabler/icons-react/dist/esm/icons/IconTerminal2.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'
import {
  useEffect,
  useRef,
  useState
} from 'react'
import type {
  FormEvent,
  JSX
} from 'react'

import type {
  WorkspaceAgentConfiguredAgent,
  WorkspaceAgentConfiguredAgentInput
} from '@tylina/editor-host/workspace-agent'
import { useI18n } from '../app/locale'

export function AgentConnectionEditor({
  agent,
  isSaving,
  error,
  onSave,
  onCancel
}: {
  agent: WorkspaceAgentConfiguredAgent | null
  isSaving: boolean
  error: string | null
  onSave(input: WorkspaceAgentConfiguredAgentInput): void
  onCancel(): void
}): JSX.Element {
  const { t } = useI18n()
  const nameRef = useRef<HTMLInputElement>(null)
  const [name, setName] = useState(agent?.name ?? '')
  const [command, setCommand] = useState(agent?.command ?? '')
  const [argumentsText, setArgumentsText] = useState(
    agent?.args.join('\n') ?? ''
  )

  useEffect(() => {
    nameRef.current?.focus()
    nameRef.current?.select()
  }, [])

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    const nextName = name.trim()
    const nextCommand = command.trim()
    if (!nextName || !nextCommand || isSaving) return
    onSave({
      id: agent?.id ?? null,
      name: nextName,
      command: nextCommand,
      args: argumentsText
        .split(/\r?\n/u)
        .filter((argument) => argument.length > 0)
    })
  }

  return (
    <form
      className="appSettingsAgentEditor"
      data-configured-agent-editor={agent?.id ?? 'new'}
      onSubmit={handleSubmit}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        if (!isSaving) onCancel()
      }}
    >
      <header>
        <span aria-hidden="true">
          <IconTerminal2 size={16} stroke={1.7} />
        </span>
        <span>
          <strong>
            {t(agent
              ? 'settings.agentEditConnection'
              : 'settings.agentAddConnection')}
          </strong>
          <small>{t('settings.agentConnectionDescription')}</small>
        </span>
        <button
          type="button"
          aria-label={t('common.close')}
          disabled={isSaving}
          onClick={onCancel}
        >
          <IconX size={14} stroke={1.8} aria-hidden="true" />
        </button>
      </header>

      <div className="appSettingsAgentEditorFields">
        <label>
          <span>{t('settings.agentConnectionName')}</span>
          <input
            ref={nameRef}
            name="agent-name"
            value={name}
            maxLength={80}
            autoComplete="off"
            placeholder={t('settings.agentConnectionNamePlaceholder')}
            disabled={isSaving}
            onChange={(event) => setName(event.currentTarget.value)}
          />
        </label>
        <label>
          <span>{t('settings.agentConnectionCommand')}</span>
          <input
            name="agent-command"
            value={command}
            autoCapitalize="off"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            placeholder={t('settings.agentConnectionCommandPlaceholder')}
            disabled={isSaving}
            onChange={(event) => setCommand(event.currentTarget.value)}
          />
        </label>
        <label className="appSettingsAgentEditorArguments">
          <span>{t('settings.agentConnectionArguments')}</span>
          <textarea
            name="agent-arguments"
            value={argumentsText}
            rows={Math.min(4, Math.max(2, argumentsText.split('\n').length))}
            autoCapitalize="off"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            placeholder={t('settings.agentConnectionArgumentsPlaceholder')}
            disabled={isSaving}
            onChange={(event) => setArgumentsText(event.currentTarget.value)}
          />
          <small>{t('settings.agentConnectionArgumentsHint')}</small>
        </label>
      </div>

      {error ? (
        <p className="appSettingsAgentEditorError" role="alert">{error}</p>
      ) : null}

      <footer>
        <span>{t('settings.agentConnectionDirectHint')}</span>
        <button type="button" disabled={isSaving} onClick={onCancel}>
          {t('common.cancel')}
        </button>
        <button
          type="submit"
          className="appSettingsAgentEditorSave"
          data-save-configured-agent
          disabled={!name.trim() || !command.trim() || isSaving}
        >
          {isSaving ? (
            <IconLoader2 size={13} stroke={1.8} aria-hidden="true" />
          ) : (
            <IconCheck size={13} stroke={1.8} aria-hidden="true" />
          )}
          {t('common.save')}
        </button>
      </footer>
    </form>
  )
}
