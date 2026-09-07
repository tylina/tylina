import type { AppLocale } from './locale'

export const PRESENTER_CHANNELS = {
  show: 'tylina:presenter:show',
  start: 'tylina:presenter:start',
  getSession: 'tylina:presenter:get-session',
  command: 'tylina:presenter:command',
  stop: 'tylina:presenter:stop',
  state: 'tylina:presenter:state'
} as const

export interface PresenterPage {
  pageIndex: number
  pageSize: {
    width: number
    height: number
  }
  svg: string
}

export interface PresenterDeck {
  title: string
  locale: AppLocale
  pages: PresenterPage[]
  notesByPageIndex: Record<string, string>
}

export interface PresenterState {
  sessionId: string
  currentPage: number
  pageCount: number
  audienceFullscreen: boolean
  startedAt: number
}

export interface PresenterSession {
  deck: PresenterDeck
  state: PresenterState
}

export type PresenterCommand =
  | { kind: 'next' }
  | { kind: 'previous' }
  | { kind: 'first' }
  | { kind: 'last' }
  | { kind: 'jump'; page: number }
  | { kind: 'toggle-fullscreen' }

export interface PresenterCommandRequest {
  sessionId: string
  command: PresenterCommand
}

export interface PresenterApi {
  /** Programmatic starts need an explicit in-editor user gesture on this host. */
  requiresUserActivation?: true
  /** Reserve browser popup access during the initiating user gesture. */
  prepare?(): { cancel(): void }
  start(deck: PresenterDeck): Promise<PresenterState>
  command(request: PresenterCommandRequest): Promise<PresenterState | null>
  stop(sessionId: string): Promise<void>
  onShow(handler: () => void): () => void
  onState(handler: (state: PresenterState | null) => void): () => void
  onError?(handler: (message: string) => void): () => void
}

export interface PresenterAudienceApi {
  getSession(): Promise<PresenterSession | null>
  command(request: PresenterCommandRequest): Promise<PresenterState | null>
  stop(sessionId: string): Promise<void>
  onState(handler: (state: PresenterState | null) => void): () => void
}

const MAX_PRESENTER_PAGES = 1000
const MAX_PRESENTER_PAGE_SVG_LENGTH = 12 * 1024 * 1024
const MAX_PRESENTER_DECK_SVG_LENGTH = 128 * 1024 * 1024

export function normalizePresenterDeck(value: unknown): PresenterDeck | null {
  if (!isRecord(value) || !Array.isArray(value.pages)) return null
  if (value.pages.length === 0 || value.pages.length > MAX_PRESENTER_PAGES) return null
  const pages: PresenterPage[] = []
  let totalSvgLength = 0
  for (const item of value.pages) {
    if (!isRecord(item) || !isRecord(item.pageSize)) return null
    if (
      !isNonNegativeInteger(item.pageIndex) ||
      !isPositiveFiniteNumber(item.pageSize.width) ||
      !isPositiveFiniteNumber(item.pageSize.height) ||
      typeof item.svg !== 'string' ||
      item.svg.length === 0 ||
      item.svg.length > MAX_PRESENTER_PAGE_SVG_LENGTH
    ) return null
    totalSvgLength += item.svg.length
    if (totalSvgLength > MAX_PRESENTER_DECK_SVG_LENGTH) return null
    pages.push({
      pageIndex: item.pageIndex,
      pageSize: { width: item.pageSize.width, height: item.pageSize.height },
      svg: item.svg
    })
  }
  const notesByPageIndex = normalizePresenterNotes(value.notesByPageIndex)
  if (!notesByPageIndex) return null
  return {
    title: typeof value.title === 'string' ? value.title.slice(0, 512) : '',
    locale: value.locale === 'zh-CN' ? 'zh-CN' : 'en',
    pages,
    notesByPageIndex
  }
}

export function normalizePresenterCommandRequest(
  value: unknown
): PresenterCommandRequest | null {
  if (!isRecord(value) || typeof value.sessionId !== 'string') return null
  const command = normalizePresenterCommand(value.command)
  if (!command || value.sessionId.length === 0 || value.sessionId.length > 128) return null
  return { sessionId: value.sessionId, command }
}

export function normalizePresenterSessionId(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 && value.length <= 128
    ? value
    : null
}

export function normalizePresenterState(value: unknown): PresenterState | null {
  if (!isRecord(value)) return null
  if (
    typeof value.sessionId !== 'string' ||
    !isNonNegativeInteger(value.currentPage) ||
    !isPositiveInteger(value.pageCount) ||
    typeof value.audienceFullscreen !== 'boolean' ||
    !isNonNegativeFiniteNumber(value.startedAt)
  ) return null
  return {
    sessionId: value.sessionId,
    currentPage: Math.min(value.currentPage, value.pageCount - 1),
    pageCount: value.pageCount,
    audienceFullscreen: value.audienceFullscreen,
    startedAt: value.startedAt
  }
}

function normalizePresenterCommand(value: unknown): PresenterCommand | null {
  if (!isRecord(value) || typeof value.kind !== 'string') return null
  if (
    value.kind === 'next' ||
    value.kind === 'previous' ||
    value.kind === 'first' ||
    value.kind === 'last' ||
    value.kind === 'toggle-fullscreen'
  ) return { kind: value.kind }
  if (value.kind === 'jump' && isNonNegativeInteger(value.page)) {
    return { kind: 'jump', page: value.page }
  }
  return null
}

function normalizePresenterNotes(value: unknown): Record<string, string> | null {
  if (!isRecord(value)) return null
  const notes: Record<string, string> = {}
  for (const [page, note] of Object.entries(value)) {
    if (!/^\d+$/.test(page) || typeof note !== 'string') return null
    notes[page] = note.slice(0, 1_000_000)
  }
  return notes
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0
}

function isPositiveFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

function isNonNegativeFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}
