import {
  createMonacoCommand,
  createMonacoWorkspaceEdit,
  isRecord,
  type MonacoCodeActionCommand,
  type MonacoWorkspaceEdit
} from './monaco-source-editor-language-features'

const SOURCE_EDITOR_LSP_CODE_ACTION: unique symbol = Symbol('sourceEditorLspCodeAction')

export interface MonacoCodeActionList<Resource = string> {
  actions: MonacoCodeAction<Resource>[]
  dispose(): void
}

export interface MonacoCodeAction<Resource = string> {
  title: string
  command?: MonacoCodeActionCommand
  edit?: MonacoWorkspaceEdit<Resource>
  kind?: string
  isPreferred?: boolean
  disabled?: string
  [SOURCE_EDITOR_LSP_CODE_ACTION]?: unknown
}

export function createMonacoCodeActionList<Resource = string>({
  response,
  createResource
}: {
  response: unknown
  createResource: (uri: string) => Resource
}): MonacoCodeActionList<Resource> {
  const actions = parseLspCodeActions(response).flatMap((action) => {
    const monacoAction = createMonacoCodeAction({ action, createResource })
    return monacoAction ? [monacoAction] : []
  })

  return {
    actions,
    dispose() {}
  }
}

export function getMonacoCodeActionLspAction(item: unknown): unknown | null {
  if (!isRecord(item) || !(SOURCE_EDITOR_LSP_CODE_ACTION in item)) {
    return null
  }

  return item[SOURCE_EDITOR_LSP_CODE_ACTION]
}

export function resolveMonacoCodeAction<Resource = string>({
  action,
  response,
  createResource
}: {
  action: MonacoCodeAction<Resource>
  response: unknown
  createResource: (uri: string) => Resource
}): MonacoCodeAction<Resource> {
  if (!isRecord(response)) {
    return action
  }

  const resolved = createMonacoCodeAction({
    action: response,
    createResource
  })
  if (!resolved) {
    return action
  }

  action.title = resolved.title
  if (resolved.command !== undefined) {
    action.command = resolved.command
  }
  if (resolved.edit !== undefined) {
    action.edit = resolved.edit
  }
  if (resolved.kind !== undefined) {
    action.kind = resolved.kind
  }
  if (resolved.isPreferred !== undefined) {
    action.isPreferred = resolved.isPreferred
  }
  if (resolved.disabled !== undefined) {
    action.disabled = resolved.disabled
  }

  return action
}

function parseLspCodeActions(response: unknown): Record<string, unknown>[] {
  return Array.isArray(response) ? response.filter(isRecord) : []
}

function createMonacoCodeAction<Resource>({
  action,
  createResource
}: {
  action: Record<string, unknown>
  createResource: (uri: string) => Resource
}): MonacoCodeAction<Resource> | null {
  if (typeof action.title !== 'string') {
    return null
  }

  const command = createMonacoCodeActionCommand(action)
  const edit = createMonacoWorkspaceEdit({ edit: action.edit, createResource })
  if (action.edit !== undefined && !edit) {
    return null
  }

  const monacoAction: MonacoCodeAction<Resource> = {
    title: action.title,
    ...(command ? { command } : {}),
    ...(edit ? { edit } : {}),
    ...(typeof action.kind === 'string' ? { kind: action.kind } : {}),
    ...(action.isPreferred === true ? { isPreferred: true } : {}),
    ...createOptionalDisabledReason(action.disabled)
  }
  Object.defineProperty(monacoAction, SOURCE_EDITOR_LSP_CODE_ACTION, {
    value: action
  })

  return monacoAction
}

function createMonacoCodeActionCommand(
  action: Record<string, unknown>
): MonacoCodeActionCommand | null {
  const command = action.command
  if (typeof command === 'string') {
    return {
      id: command,
      title: typeof action.title === 'string' ? action.title : command,
      ...(Array.isArray(action.arguments) ? { arguments: action.arguments } : {})
    }
  }

  return createMonacoCommand(command)
}

function createOptionalDisabledReason(
  disabled: unknown
): { disabled: string } | Record<string, never> {
  if (!isRecord(disabled) || typeof disabled.reason !== 'string') {
    return {}
  }

  return { disabled: disabled.reason }
}
