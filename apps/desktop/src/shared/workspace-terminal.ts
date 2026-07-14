export const WORKSPACE_TERMINAL_CHANNELS = {
  create: 'tylina:workspace-terminal:create',
  attach: 'tylina:workspace-terminal:attach',
  write: 'tylina:workspace-terminal:write',
  resize: 'tylina:workspace-terminal:resize',
  close: 'tylina:workspace-terminal:close',
  closeAll: 'tylina:workspace-terminal:close-all',
  data: 'tylina:workspace-terminal:data',
  exit: 'tylina:workspace-terminal:exit',
  setPanelOpen: 'tylina:workspace-terminal:set-panel-open',
  toggleMaximized: 'tylina:workspace-terminal:toggle-maximized',
  newSession: 'tylina:workspace-terminal:new-session',
  closeActiveSession: 'tylina:workspace-terminal:close-active-session',
  nextSession: 'tylina:workspace-terminal:next-session',
  previousSession: 'tylina:workspace-terminal:previous-session'
} as const

export interface CreateWorkspaceTerminalRequest {
  workspaceRootPath: string
  cols: number
  rows: number
}

export interface WorkspaceTerminalSessionDescriptor {
  id: string
  title: string
  cwd: string
  shell: string
}

export interface WorkspaceTerminalWriteRequest {
  sessionId: string
  data: string
}

export interface WorkspaceTerminalResizeRequest {
  sessionId: string
  cols: number
  rows: number
}

export interface WorkspaceTerminalDataEvent {
  sessionId: string
  data: string
}

export interface WorkspaceTerminalExitEvent {
  sessionId: string
  exitCode: number
  signal: number
}

export interface WorkspaceTerminalApi {
  create(request: CreateWorkspaceTerminalRequest): Promise<WorkspaceTerminalSessionDescriptor>
  attach(sessionId: string): Promise<void>
  write(request: WorkspaceTerminalWriteRequest): void
  resize(request: WorkspaceTerminalResizeRequest): void
  close(sessionId: string): Promise<void>
  closeAll(): Promise<void>
  onData(handler: (event: WorkspaceTerminalDataEvent) => void): () => void
  onExit(handler: (event: WorkspaceTerminalExitEvent) => void): () => void
  onSetPanelOpen(handler: (isOpen: boolean) => void): () => void
  onToggleMaximized(handler: () => void): () => void
  onNewSession(handler: () => void): () => void
  onCloseActiveSession(handler: () => void): () => void
  onNextSession(handler: () => void): () => void
  onPreviousSession(handler: () => void): () => void
}

const MAX_TERMINAL_INPUT_LENGTH = 64 * 1024

export function normalizeTerminalDimensions(
  cols: unknown,
  rows: unknown
): { cols: number; rows: number } | null {
  if (!Number.isFinite(cols) || !Number.isFinite(rows)) return null
  return {
    cols: Math.min(500, Math.max(2, Math.floor(cols as number))),
    rows: Math.min(300, Math.max(1, Math.floor(rows as number)))
  }
}

export function normalizeTerminalSessionId(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 && value.length <= 128
    ? value
    : null
}

export function normalizeTerminalInput(value: unknown): string | null {
  return typeof value === 'string' && value.length <= MAX_TERMINAL_INPUT_LENGTH
    ? value
    : null
}

export function chunkTerminalInput(data: string): string[] {
  return chunkTerminalData(data, MAX_TERMINAL_INPUT_LENGTH)
}

export function chunkTerminalData(data: string, maxLength: number): string[] {
  if (!Number.isSafeInteger(maxLength) || maxLength < 2) {
    throw new Error('Terminal chunk length must be an integer of at least two')
  }
  if (data.length <= maxLength) return [data]
  const chunks: string[] = []
  let offset = 0
  while (offset < data.length) {
    let end = Math.min(data.length, offset + maxLength)
    if (
      end < data.length &&
      isHighSurrogate(data.charCodeAt(end - 1)) &&
      isLowSurrogate(data.charCodeAt(end))
    ) {
      end -= 1
    }
    chunks.push(data.slice(offset, end))
    offset = end
  }
  return chunks
}

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff
}
