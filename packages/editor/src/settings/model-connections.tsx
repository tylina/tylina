import { useEffect, useRef, useState } from 'react'
import { IconPlus, IconPencil, IconTrash, IconKey, IconRestore } from '@tabler/icons-react'
import type { AgentModelConnection, AgentModelConnectionInput, AgentModelConnectionsApi } from '@tylina/editor-host/agent-models'
import { useI18n } from '../app/locale'
import './model-connections.css'

export function ModelConnectionSettings({ api, defaultId, onSelect, native = false }: {
  api: AgentModelConnectionsApi; defaultId: string | null; onSelect(id: string): void; native?: boolean
}) {
  const { t } = useI18n()
  const [entries, setEntries] = useState<AgentModelConnection[]>([]), [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<AgentModelConnection | 'new' | null>(null)
  const [removing, setRemoving] = useState<string | null>(null), [pending, setPending] = useState(false)
  const alive = useRef(true)
  const addRef = useRef<HTMLButtonElement>(null), returnFocus = useRef<HTMLButtonElement | null>(null)
  const archiveRef = useRef<HTMLElement>(null)
  const closeForm = () => {
    setEditing(null)
    requestAnimationFrame(() => {
      if (!alive.current) return
      const target = returnFocus.current?.isConnected ? returnFocus.current : addRef.current
      target?.focus({ preventScroll: true })
    })
  }
  useEffect(() => {
    alive.current = true
    let revision = 0
    const refresh = () => {
      const current = ++revision
      void api.list().then((value) => { if (alive.current && current === revision) setEntries(value) },
        (error: Error) => { if (alive.current && current === revision) setError(error.message) })
    }
    refresh(); const stop = api.onChanged(refresh)
    return () => { alive.current = false; stop() }
  }, [api])
  const action = async (run: () => Promise<void>) => {
    if (pending) return
    setPending(true); setError(null)
    try { await run(); if (alive.current) setRemoving(null) }
    catch (error) { if (alive.current) setError(error instanceof Error ? error.message : String(error)) }
    finally { if (alive.current) setPending(false) }
  }
  return <article className="modelConnections" data-settings-item={native ? 'agent-model-connections' : 'agent-summary'}>
    <header><div><strong>{t('settings.modelsTitle')}</strong><p>{t(native ? 'settings.modelsDesktopDescription' : 'settings.modelsDescription')}</p></div>
      <button ref={addRef} type="button" onClick={(event) => { returnFocus.current = event.currentTarget; setEditing('new') }} disabled={editing !== null || pending}>
        <IconPlus size={14} aria-hidden />{t('settings.modelsAdd')}</button></header>
    {entries.filter((entry) => !entry.archived).map((entry) => <div className="modelConnectionRow" key={entry.id}>
      <label><input type="radio" name="model-connection-default" aria-label={`${t('settings.modelsDefault')}: ${entry.name}`}
        checked={defaultId === entry.id} disabled={!entry.hasKey || pending} onChange={() => onSelect(entry.id)} />
        <span><strong>{entry.name}</strong><small>{entry.hasKey ? entry.model : t('settings.modelsNeedsKey')}</small></span></label>
      <button type="button" aria-label={`${t('settings.modelsEdit')}: ${entry.name}`} disabled={pending || editing !== null} onClick={(event) => { returnFocus.current = event.currentTarget; setEditing(entry) }}><IconPencil size={14} aria-hidden /></button>
      <button type="button" aria-label={`${t('settings.modelsForget')}: ${entry.name}`} disabled={pending || editing !== null || !entry.hasKey} onClick={() => { void action(() => api.forgetKey(entry.id)) }}><IconKey size={14} aria-hidden /></button>
      <button type="button" aria-label={`${t('settings.modelsRemove')}: ${entry.name}`} disabled={pending || editing !== null} onClick={() => setRemoving(entry.id)}><IconTrash size={14} aria-hidden /></button>
    </div>)}
    {removing && <div className="modelConnectionRemove"><p>{t('settings.modelsRemoveConfirm')}</p>
      <button type="button" disabled={pending} onClick={() => { void action(async () => {
        await api.remove(removing)
        requestAnimationFrame(() => { if (alive.current) archiveRef.current?.focus({ preventScroll: true }) })
      }) }}>{t('settings.modelsConfirm')}</button>
      <button type="button" disabled={pending} onClick={() => setRemoving(null)}>{t('settings.modelsCancel')}</button></div>}
    {entries.some((entry) => entry.archived) && <details className="modelConnectionArchive">
      <summary ref={archiveRef}>{t('settings.modelsArchived')}</summary>
      <p>{t(native ? 'settings.modelsDesktopArchivedDescription' : 'settings.modelsArchivedDescription')}</p>
      {entries.filter((entry) => entry.archived).map((entry) => <div className="modelConnectionRow" key={entry.id}>
        <span className="modelConnectionArchivedName"><strong>{entry.name}</strong><small>{entry.model}</small></span>
        <button type="button" disabled={pending || editing !== null} aria-label={`${t('settings.modelsRestore')}: ${entry.name}`}
          onClick={(event) => { returnFocus.current = event.currentTarget; setEditing(entry) }}><IconRestore size={14} aria-hidden />{t('settings.modelsRestore')}</button>
      </div>)}
    </details>}
    {error && <p role="alert">{error}</p>}
    {editing && <ModelConnectionForm key={editing === 'new' ? 'new' : editing.id} api={api}
      entry={editing === 'new' ? null : editing} onClose={closeForm} native={native} />}
  </article>
}

function ModelConnectionForm({ api, entry, onClose, native }: { api: AgentModelConnectionsApi; entry: AgentModelConnection | null; onClose(): void; native: boolean }) {
  const { t } = useI18n()
  const [value, setValue] = useState<AgentModelConnectionInput>(entry ? { ...entry, apiKey: '' } : {
    id: null, name: 'DeepSeek', baseUrl: 'https://api.deepseek.com', model: '', images: true,
    apiProtocol: 'chat-completions', thinking: 'default', keyStorage: native ? 'session' : 'tab', apiKey: ''
  })
  const [reasoningLevels, setReasoningLevels] = useState(entry?.reasoningLevels?.join(', ') ?? '')
  const [models, setModels] = useState(entry ? [entry.model] : []), [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const operation = useRef<AbortController | null>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  useEffect(() => { nameRef.current?.focus(); return () => operation.current?.abort() }, [])
  const update = <K extends keyof AgentModelConnectionInput>(key: K, next: AgentModelConnectionInput[K]) => setValue((value) => ({ ...value, [key]: next }))
  const run = async (save: boolean) => {
    if (pending) return
    operation.current?.abort(); const controller = new AbortController(); operation.current = controller
    setPending(true); setError(null)
    const input = { ...value, reasoningLevels: reasoningLevels.split(',').map((item) => item.trim()).filter(Boolean), apiKey: value.apiKey?.trim() || undefined }
    try {
      const models = await api.models({ id: entry?.id, baseUrl: input.baseUrl, apiKey: input.apiKey }, controller.signal)
      controller.signal.throwIfAborted()
      setModels(models)
      if (!save) { if (!models.includes(value.model)) update('model', models[0] ?? ''); return }
      if (!models.includes(input.model)) throw new Error(t('settings.modelsUnavailable'))
      await api.save(input)
      controller.signal.throwIfAborted(); onClose()
    } catch (error) { if (!controller.signal.aborted) setError(error instanceof Error ? error.message : String(error)) }
    finally { if (!controller.signal.aborted) setPending(false) }
  }
  return <form className="modelConnectionForm" onSubmit={(event) => { event.preventDefault(); void run(true) }}>
    <fieldset disabled={pending}>
      <label>{t('settings.modelsName')}<input ref={nameRef} value={value.name} maxLength={80} required onChange={(event) => update('name', event.target.value)} /></label>
      <label>{t('settings.modelsBaseUrl')}<input type="url" value={value.baseUrl} required spellCheck={false} onChange={(event) => update('baseUrl', event.target.value)} /></label>
      <label>{t('settings.modelsApiProtocol')}<select aria-label={t('settings.modelsApiProtocol')} value={value.apiProtocol ?? 'chat-completions'}
        onChange={(event) => update('apiProtocol', event.target.value as AgentModelConnectionInput['apiProtocol'])}>
        <option value="chat-completions">Chat Completions</option>
        <option value="responses">Responses</option>
      </select></label>
      <p>{t('settings.modelsApiProtocolHint')}</p>
      <label>{t('settings.modelsKey')}<input type="password" value={value.apiKey} autoComplete="off" spellCheck={false}
        placeholder={entry?.hasKey ? t('settings.modelsKeyStored') : ''} onChange={(event) => update('apiKey', event.target.value)} /></label>
      <div className="modelConnectionModel"><label>{t('settings.modelsModel')}<select value={value.model} required onChange={(event) => update('model', event.target.value)}>
        <option value="" disabled>{t('settings.modelsChoose')}</option>{models.map((model) => <option key={model} value={model}>{model}</option>)}
      </select></label><button type="button" onClick={() => { void run(false) }}>{t('settings.modelsDiscover')}</button></div>
      <details><summary>{t('settings.modelsCapabilities')}</summary>
      <p>{t('settings.modelsCapabilitiesHint')}</p>
      <label>{t('settings.modelsReasoningApi')}<select value={value.reasoningApi ?? 'auto'}
        onChange={(event) => update('reasoningApi', event.target.value as AgentModelConnectionInput['reasoningApi'])}>
        <option value="auto">{t('settings.modelsCapabilitiesAuto')}</option>
        <option value="none">{t('settings.modelsThinkingOff')}</option>
        <option value="effort">reasoning_effort</option><option value="thinking-effort">thinking + reasoning_effort</option>
        <option value="nested">reasoning.effort</option>
      </select></label>
      <label>{t('settings.modelsReasoningLevels')}<input value={reasoningLevels} maxLength={2048}
        placeholder="low, medium, high" onChange={(event) => setReasoningLevels(event.target.value)} /></label>
      </details>
      <label>{t('settings.modelsThinking')}<select value={value.thinking} onChange={(event) => update('thinking', event.target.value as AgentModelConnectionInput['thinking'])}>
        <option value="default">{t('settings.modelsThinkingDefault')}</option><option value="enabled">{t('settings.modelsThinkingOn')}</option><option value="disabled">{t('settings.modelsThinkingOff')}</option>
      </select></label>
      <label className="modelConnectionCheckbox"><input type="checkbox" checked={value.images} onChange={(event) => update('images', event.target.checked)} />{t('settings.modelsImages')}</label>
      <p>{t('settings.modelsImagesHint')}</p>
      <label>{t('settings.modelsStorage')}<select value={value.keyStorage} onChange={(event) => update('keyStorage', event.target.value as AgentModelConnectionInput['keyStorage'])}>
        {native ? <><option value="session">{t('settings.modelsStorageSession')}</option><option value="device">{t('settings.modelsStorageDevice')}</option></>
          : <><option value="tab">{t('settings.modelsStorageTab')}</option><option value="browser">{t('settings.modelsStorageBrowser')}</option></>}
      </select></label><p>{t(native ? 'settings.modelsDesktopPrivacy' : 'settings.modelsPrivacy')}</p>
    </fieldset>
    {error && <p role="alert">{error}</p>}
    <footer><button type="button" onClick={onClose}>{t('settings.modelsCancel')}</button>
      <button type="submit" disabled={pending || !value.model}>{t(pending ? 'settings.modelsBusy' : 'settings.modelsSave')}</button></footer>
  </form>
}
