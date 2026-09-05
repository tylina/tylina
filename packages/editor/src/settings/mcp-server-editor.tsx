import IconCheck from '@tabler/icons-react/dist/esm/icons/IconCheck.mjs'
import IconLoader2 from '@tabler/icons-react/dist/esm/icons/IconLoader2.mjs'
import IconServerCog from '@tabler/icons-react/dist/esm/icons/IconServerCog.mjs'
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
  WorkspaceAgentConfiguredMcpServer,
  WorkspaceAgentConfiguredMcpServerInput
} from '@tylina/editor-host/workspace-agent'
import { useI18n } from '../app/locale'

export function McpServerEditor({
  server,
  isSaving,
  error,
  onSave,
  onCancel
}: {
  server: WorkspaceAgentConfiguredMcpServer | null
  isSaving: boolean
  error: string | null
  onSave(input: WorkspaceAgentConfiguredMcpServerInput): void
  onCancel(): void
}): JSX.Element {
  const { t } = useI18n()
  const nameRef = useRef<HTMLInputElement>(null)
  const [name, setName] = useState(server?.name ?? '')
  const [command, setCommand] = useState(server?.command ?? '')
  const [argumentsText, setArgumentsText] = useState(
    server?.args.join('\n') ?? ''
  )
  const [enabled, setEnabled] = useState(server?.enabled ?? true)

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
      id: server?.id ?? null,
      name: nextName,
      command: nextCommand,
      args: argumentsText
        .split(/\r?\n/u)
        .filter((argument) => argument.length > 0),
      enabled
    })
  }

  return (
    <form
      className="appSettingsMcpEditor"
      data-configured-mcp-editor={server?.id ?? 'new'}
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
          <IconServerCog size={16} stroke={1.7} />
        </span>
        <span>
          <strong>
            {t(server
              ? 'settings.mcpEditServer'
              : 'settings.mcpAddServer')}
          </strong>
          <small>{t('settings.mcpServerEditorDescription')}</small>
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

      <div className="appSettingsMcpEditorFields">
        <label>
          <span>{t('settings.mcpServerName')}</span>
          <input
            ref={nameRef}
            name="mcp-name"
            value={name}
            maxLength={80}
            autoComplete="off"
            placeholder={t('settings.mcpServerNamePlaceholder')}
            disabled={isSaving}
            onChange={(event) => setName(event.currentTarget.value)}
          />
        </label>
        <label>
          <span>{t('settings.mcpServerCommand')}</span>
          <input
            name="mcp-command"
            value={command}
            autoCapitalize="off"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            placeholder={t('settings.mcpServerCommandPlaceholder')}
            disabled={isSaving}
            onChange={(event) => setCommand(event.currentTarget.value)}
          />
        </label>
        <label className="appSettingsMcpEditorArguments">
          <span>{t('settings.mcpServerArguments')}</span>
          <textarea
            name="mcp-arguments"
            value={argumentsText}
            rows={Math.min(4, Math.max(2, argumentsText.split('\n').length))}
            autoCapitalize="off"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            placeholder={t('settings.mcpServerArgumentsPlaceholder')}
            disabled={isSaving}
            onChange={(event) => setArgumentsText(event.currentTarget.value)}
          />
          <small>{t('settings.mcpServerArgumentsHint')}</small>
        </label>
      </div>

      {error ? (
        <p className="appSettingsMcpEditorError" role="alert">{error}</p>
      ) : null}

      <footer>
        <label className="appSettingsMcpEditorEnabled">
          <input
            type="checkbox"
            checked={enabled}
            disabled={isSaving}
            onChange={(event) => setEnabled(event.currentTarget.checked)}
          />
          <span>{t('settings.mcpEnableForNewSessions')}</span>
        </label>
        <button type="button" disabled={isSaving} onClick={onCancel}>
          {t('common.cancel')}
        </button>
        <button
          type="submit"
          className="appSettingsMcpEditorSave"
          data-save-configured-mcp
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
